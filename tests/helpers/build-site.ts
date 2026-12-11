// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The integration project's global setup: builds the launch and dev sites once per run, one after
// the other (they share Astro's cache), with the media host on a closed port (test pass N-028).
// INT_REUSE=1 reads the builds already in place, for a quicker rerun.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BUILD_ROOT, OFFLINE_MEDIA, TARGETS, type Target } from "./site";

/** The variables that change a build, which a test build never takes from the shell. */
const BUILD_VARS = new Set(["SITE_URL", "PUBLIC_CF_ANALYTICS_TOKEN", "FETCH_METRICS"]);

/** This shell's environment without the build's own variables. */
const ownEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !BUILD_VARS.has(k)));

/** The most build output kept in memory: a build that fails prints all of it. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** What runs a build: execFileSync, or a stand-in in this helper's own test. */
export type Runner = (
  file: string,
  args: readonly string[],
  options: { encoding: "utf8"; stdio: "pipe"; maxBuffer: number; env: NodeJS.ProcessEnv },
) => unknown;

/**
 * Builds one target into its folder. A failed build throws with Astro's own output, so the run
 * says why instead of only that the command failed.
 */
export const buildTarget = (
  target: Target,
  run: Runner = execFileSync,
  root: string = BUILD_ROOT,
): void => {
  const dir = join(root, target);
  rmSync(dir, { recursive: true, force: true });
  try {
    run("pnpm", ["exec", "astro", "build", "--outDir", dir], {
      encoding: "utf8",
      stdio: "pipe",
      maxBuffer: MAX_OUTPUT_BYTES,
      env: { ...ownEnv(), WEB_BASE_PATH: TARGETS[target], PUBLIC_MEDIA_BASE: OFFLINE_MEDIA },
    });
  } catch (error) {
    const { stdout = "", stderr = "" } = error as { stdout?: string; stderr?: string };
    throw new Error(`The ${target} build failed:\n${stdout}${stderr}`, { cause: error });
  }
};

/** Builds every target the integration tests read. */
export default function setup(): void {
  for (const target of Object.keys(TARGETS) as Target[]) {
    if (process.env["INT_REUSE"] === "1" && existsSync(join(BUILD_ROOT, target, "index.html")))
      continue;
    buildTarget(target);
  }
}
