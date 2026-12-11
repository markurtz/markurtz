// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The CHANGELOG check `repo:lint` runs: the first section is `## [Unreleased]`, then each
 * release is `## [X.Y.Z] - YYYY-MM-DD` (or `X.Y.Z-pre`), newest first, its version lower and its
 * date no later than the one above. A pre-release sorts below its release (0.3.0-rc.1 < 0.3.0).
 *
 * Usage: node .config/mise/tasks/repo/lib/changelog.ts [file]
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const UNRELEASED = "## [Unreleased]";
const RELEASE = /^## \[(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?\] - (\d{4}-\d{2}-\d{2})$/;

/** A version's place in order: its numbers, then a release above any of its pre-releases. */
const order = (m: RegExpExecArray): string =>
  [m[1], m[2], m[3]].map((n) => String(n).padStart(9, "0")).join(".") + (m[4] ? `-0${m[4]}` : "-1");

/** Everything wrong with a CHANGELOG's section headings, one line each. */
export const changelogProblems = (text: string): string[] => {
  const headings = text.split("\n").filter((line) => line.startsWith("## "));
  if (headings[0] !== UNRELEASED) return [`the first section must be "${UNRELEASED}"`];
  const problems: string[] = [];
  let above: { line: string; order: string; date: string } | undefined;
  for (const line of headings.slice(1)) {
    const m = RELEASE.exec(line);
    if (!m) {
      problems.push(`"${line}" is not "## [X.Y.Z] - YYYY-MM-DD"`);
      continue;
    }
    const here = { line, order: order(m), date: m[5] as string };
    if (above && (here.order >= above.order || here.date > above.date))
      problems.push(`"${line}" must come after "${above.line}"`);
    above = here;
  }
  return problems;
};

/** Checks one CHANGELOG, printing each problem. */
export const main = (file = "CHANGELOG.md"): number => {
  const problems = changelogProblems(readFileSync(file, "utf8"));
  for (const problem of problems) console.error(`${file}: ${problem}`);
  return problems.length ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; repo:lint runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv[2]);
