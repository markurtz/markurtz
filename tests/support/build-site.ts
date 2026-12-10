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

/** Builds every target the integration tests read. */
export default function setup(): void {
  for (const target of Object.keys(TARGETS) as Target[]) {
    const dir = join(BUILD_ROOT, target);
    if (process.env["INT_REUSE"] === "1" && existsSync(join(dir, "index.html"))) continue;
    rmSync(dir, { recursive: true, force: true });
    execFileSync("pnpm", ["exec", "astro", "build", "--outDir", dir], {
      stdio: "ignore",
      env: { ...ownEnv(), WEB_BASE_PATH: TARGETS[target], PUBLIC_MEDIA_BASE: OFFLINE_MEDIA },
    });
  }
}
