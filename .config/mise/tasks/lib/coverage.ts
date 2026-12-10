// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The coverage policy in `.config/coverage.toml` (test pass N-039): its mode, fixed or ratchet,
 * and its thresholds. `vitest.config.ts` reads it. In ratchet mode, `web:test --cov` runs
 * `node .config/mise/tasks/lib/coverage.ts ratchet` after a passing run, which raises each
 * threshold to the measured value, rounded down; it never lowers one.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";

/** Where the policy lives, from the repo root. */
export const POLICY_FILE = ".config/coverage.toml";

/** Where Vitest writes its totals (`json-summary`). */
export const SUMMARY_FILE = "coverage/coverage-summary.json";

/** The four numbers a policy holds. */
export const METRICS = ["lines", "statements", "functions", "branches"] as const;
export type Metric = (typeof METRICS)[number];

/** A coverage policy. */
export interface Policy {
  readonly mode: "fixed" | "ratchet";
  readonly thresholds: Readonly<Record<Metric, number>>;
}

/**
 * Reads a policy from its TOML text.
 *
 * @throws When the mode is neither fixed nor ratchet, or a threshold is missing or out of 0 to 100.
 */
export const parsePolicy = (text: string): Policy => {
  const raw = parse(text) as { mode?: unknown; thresholds?: Record<string, unknown> };
  if (raw.mode !== "fixed" && raw.mode !== "ratchet")
    throw new Error(`${POLICY_FILE}: mode must be "fixed" or "ratchet"`);
  const thresholds = {} as Record<Metric, number>;
  for (const m of METRICS) {
    const v = raw.thresholds?.[m];
    if (typeof v !== "number" || v < 0 || v > 100)
      throw new Error(`${POLICY_FILE}: thresholds.${m} must be a number from 0 to 100`);
    thresholds[m] = v;
  }
  return { mode: raw.mode, thresholds };
};

/** Reads the repo's policy. */
export const readPolicy = (file: string = POLICY_FILE): Policy =>
  parsePolicy(readFileSync(file, "utf8"));

/**
 * The thresholds after a passing run in ratchet mode: each raised to the measured value, rounded
 * down, and never lowered. A fixed policy is returned as it is.
 */
export const ratchet = (
  policy: Policy,
  measured: Readonly<Record<Metric, number>>,
): Policy["thresholds"] => {
  if (policy.mode === "fixed") return policy.thresholds;
  const next = {} as Record<Metric, number>;
  for (const m of METRICS) next[m] = Math.max(policy.thresholds[m], Math.floor(measured[m]));
  return next;
};

/** The policy file with new thresholds written in, keeping its comments and layout. */
export const withThresholds = (text: string, thresholds: Policy["thresholds"]): string =>
  METRICS.reduce(
    (t, m) => t.replace(new RegExp(`^(${m}\\s*=\\s*)[\\d.]+`, "m"), `$1${thresholds[m]}`),
    text,
  );

/** The measured totals in Vitest's `json-summary`. */
export const measuredOf = (summary: string): Record<Metric, number> => {
  const total = (JSON.parse(summary) as { total: Record<Metric, { pct: number }> }).total;
  return Object.fromEntries(METRICS.map((m) => [m, total[m].pct])) as Record<Metric, number>;
};

/**
 * `coverage.ts ratchet`: raises the policy's thresholds after a passing run. Returns the exit code.
 *
 * @param root The repo, where the policy and Vitest's summary are.
 */
export const main = (args: readonly string[], root = "."): number => {
  if (args[0] !== "ratchet") {
    console.error("usage: node .config/mise/tasks/lib/coverage.ts ratchet");
    return 1;
  }
  const file = join(root, POLICY_FILE);
  const text = readFileSync(file, "utf8");
  const next = ratchet(
    parsePolicy(text),
    measuredOf(readFileSync(join(root, SUMMARY_FILE), "utf8")),
  );
  const out = withThresholds(text, next);
  if (out !== text) {
    writeFileSync(file, out);
    console.log(`coverage: raised the thresholds in ${POLICY_FILE}`);
  }
  return 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
