// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Checks CHANGELOG.md: it has an `## [Unreleased]` section first, and every released section
 * reads `## [X.Y.Z] - YYYY-MM-DD`, newest first. `repo:lint` runs it.
 *
 * Usage: node .config/mise/scripts/changelog.ts [file]
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** A released section's heading. */
const RELEASE = /^## \[(\d+)\.(\d+)\.(\d+)\] - (\d{4}-\d{2}-\d{2})$/;

/** The unreleased section's heading. */
const UNRELEASED = "## [Unreleased]";

/** Compares two versions as numbers: negative when `a` is older. */
const compare = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((found, n, i) => found || n - (b[i] ?? 0), 0);

/**
 * Lists what is wrong with a changelog's text.
 *
 * @param text The changelog's contents.
 * @returns One message per problem; empty when the changelog is in order.
 */
export const problems = (text: string): string[] => {
  const headings = text.split("\n").filter((line) => line.startsWith("## "));
  const found: string[] = [];
  if (headings[0] !== UNRELEASED) found.push(`the first section must be "${UNRELEASED}"`);
  let previous: { version: number[]; date: string; heading: string } | undefined;
  for (const heading of headings.slice(1)) {
    const match = RELEASE.exec(heading);
    if (!match) {
      found.push(`"${heading}" is not "## [X.Y.Z] - YYYY-MM-DD"`);
      continue;
    }
    const version = match.slice(1, 4).map(Number);
    const date = match[4] as string;
    if (previous && (compare(version, previous.version) >= 0 || date > previous.date))
      found.push(`"${heading}" must come after "${previous.heading}"`);
    previous = { version, date, heading };
  }
  return found;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? "CHANGELOG.md";
  const found = problems(readFileSync(file, "utf8"));
  for (const problem of found) console.error(`${file}: ${problem}`);
  if (found.length > 0) process.exit(1);
}
