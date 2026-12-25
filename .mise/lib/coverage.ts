// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The coverage bar in `.config/coverage.toml`: the four thresholds every project's tests must
 * meet. `vitest.config.ts` and the shared package config read it.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { parse } from "smol-toml";

/** Where the policy lives, from the repo root. */
export const POLICY_FILE = ".config/coverage.toml";

/** The four numbers a policy holds. */
export const METRICS = ["lines", "statements", "functions", "branches"] as const;
export type Metric = (typeof METRICS)[number];

/** A coverage policy. */
export interface Policy {
  readonly thresholds: Readonly<Record<Metric, number>>;
}

/**
 * Reads a policy from its TOML text.
 *
 * @throws When a threshold is missing or out of 0 to 100.
 */
export const parsePolicy = (text: string): Policy => {
  const raw = parse(text) as { thresholds?: Record<string, unknown> };
  const thresholds = {} as Record<Metric, number>;
  for (const m of METRICS) {
    const v = raw.thresholds?.[m];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)
      throw new Error(`${POLICY_FILE}: thresholds.${m} must be a number from 0 to 100`);
    thresholds[m] = v;
  }
  return { thresholds };
};

/** Reads the repo's policy. */
export const readPolicy = (file: string = POLICY_FILE): Policy =>
  parsePolicy(readFileSync(file, "utf8"));
