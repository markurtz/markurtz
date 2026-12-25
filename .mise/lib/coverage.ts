// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The coverage bars in `.config/coverage.toml`: for each project, the four thresholds its tests
 * must meet. `vitest.config.ts` and the shared package config read their own project's.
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

/** One project's coverage policy. */
export interface Policy {
  readonly thresholds: Readonly<Record<Metric, number>>;
}

/** The root's project: the workflow scripts and the mise helpers. */
export const REPO = "repo";

/** The projects a policy file names, in file order. */
export const projectsOf = (text: string): string[] =>
  Object.keys((parse(text) as { projects?: Record<string, unknown> }).projects ?? {});

/**
 * Reads one project's policy from the file's TOML text.
 *
 * @param project The project's folder from the repo root (`apps/web`), or `repo` for the root's.
 * @throws When the project has no section, or a threshold is missing or out of 0 to 100.
 */
export const parsePolicy = (text: string, project: string): Policy => {
  const raw = parse(text) as { projects?: Record<string, Record<string, unknown> | undefined> };
  const section = raw.projects?.[project];
  if (section === undefined)
    throw new Error(`${POLICY_FILE}: no [projects.${JSON.stringify(project)}] section`);
  const thresholds = {} as Record<Metric, number>;
  for (const m of METRICS) {
    const v = section[m];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)
      throw new Error(
        `${POLICY_FILE}: projects.${JSON.stringify(project)}.${m} must be a number from 0 to 100`,
      );
    thresholds[m] = v;
  }
  return { thresholds };
};

/** Reads one project's policy from the repo's file. */
export const readPolicy = (project: string, file: string = POLICY_FILE): Policy =>
  parsePolicy(readFileSync(file, "utf8"), project);
