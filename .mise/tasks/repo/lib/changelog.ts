// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The CHANGELOG check `repo:lint` runs: the first section is `## [Unreleased]`, then each
 * release is `## [X.Y.Z] - YYYY-MM-DD` (or `X.Y.Z-pre`), a SemVer version and a real day, newest
 * first, its version lower and its date no later than the one above. A heading inside a code
 * block is an example and is not read. A pre-release sorts below its release (0.3.0-rc.1 < 0.3.0).
 * One date may be later: a patch on an older line (0.5.1 below 0.6.0), which ships from its
 * release branch after the newer release did. A list line under `[Unreleased]` is short enough to
 * read: over 240 characters it is a problem, unless it is a `**Breaking:**` line, which has its
 * step to say.
 *
 * Usage: node .mise/tasks/repo/lib/changelog.ts [file]
 *
 * @module
 */

import { readFileSync } from "node:fs";

const UNRELEASED = "## [Unreleased]";
/** A number as SemVer writes one: no leading zero. */
const NUMBER = String.raw`(0|[1-9]\d*)`;
/** A pre-release identifier: a number, or letters, digits and hyphens with a non-digit in them. */
const PART = String.raw`(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)`;
const RELEASE = new RegExp(
  String.raw`^## \[${NUMBER}\.${NUMBER}\.${NUMBER}(?:-(${PART}(?:\.${PART})*))?\] - (\d{4}-\d{2}-\d{2})$`,
);

/** Whether a YYYY-MM-DD names a day the calendar has: 2026-02-31 does not. */
const realDate = (date: string): boolean => {
  const at = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === date;
};

/** A text's lines outside its fenced code blocks, where a `## ` is an example, not a heading. */
const outsideCode = (text: string): string[] => {
  let fence = "";
  return text.split("\n").filter((line) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!fence && mark) fence = mark;
    else if (fence && mark?.startsWith(fence)) fence = "";
    else return !fence;
    return false;
  });
};

/** A heading's version, as SemVer orders it. */
interface Version {
  readonly core: readonly number[];
  readonly pre: readonly string[];
}

/** Compares two pre-release identifiers: numbers as numbers, below any word, words by text. */
const comparePart = (a: string, b: string): number => {
  const [x, y] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (x && y) return Number(a) - Number(b);
  if (x !== y) return x ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/**
 * Compares two versions as SemVer 2.0.0 does: by their numbers, then a release above any of its
 * pre-releases, which compare part by part (0.5.0-rc.9 < 0.5.0-rc.10 < 0.5.0).
 */
const compareVersions = (a: Version, b: Version): number => {
  for (let i = 0; i < 3; i++) {
    const d = (a.core[i] ?? 0) - (b.core[i] ?? 0);
    if (d) return d;
  }
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const d = comparePart(a.pre[i] as string, b.pre[i] as string);
    if (d) return d;
  }
  return a.pre.length - b.pre.length;
};

/** The version a release heading names. */
const versionOf = (m: RegExpExecArray): Version => ({
  core: [m[1], m[2], m[3]].map(Number),
  pre: m[4] ? m[4].split(".") : [],
});

/**
 * Whether a version is a patch on an older line than the one above it: 0.5.1 below 0.6.0, never
 * 0.5.0 (a line's first release comes before the next line's) or 0.6.1 below 0.6.2.
 */
const laterPatch = (here: Version, above: Version): boolean =>
  (here.core[2] ?? 0) > 0 && (here.core[0] !== above.core[0] || here.core[1] !== above.core[1]);

/** The most characters a list line under `[Unreleased]` may run to. */
const LINE_ROOM = 240;

/** The list lines under `[Unreleased]` that run too long to read as release notes. */
const longLines = (lines: readonly string[]): string[] => {
  const from = lines.indexOf(UNRELEASED) + 1;
  const end = lines.findIndex((line, i) => i >= from && line.startsWith("## "));
  return lines
    .slice(from, end < 0 ? lines.length : end)
    .filter(
      (line) =>
        line.startsWith("- ") && line.length > LINE_ROOM && !line.startsWith("- **Breaking:**"),
    )
    .map(
      (line) =>
        `a line under [Unreleased] is ${line.length} characters, over ${LINE_ROOM}: say the change once, as a reader would notice it ("${line.slice(0, 60)}…")`,
    );
};

/** Everything wrong with a CHANGELOG's section headings and its unreleased lines, one line each. */
export const changelogProblems = (text: string): string[] => {
  const lines = outsideCode(text);
  const headings = lines.filter((line) => line.startsWith("## "));
  if (headings[0] !== UNRELEASED) return [`the first section must be "${UNRELEASED}"`];
  const problems: string[] = longLines(lines);
  let above: { line: string; version: Version; date: string } | undefined;
  for (const line of headings.slice(1)) {
    const m = RELEASE.exec(line);
    if (!m) {
      problems.push(`"${line}" is not "## [X.Y.Z] - YYYY-MM-DD"`);
      continue;
    }
    if (!realDate(m[5] as string)) {
      problems.push(`"${line}" is dated a day the calendar doesn't have`);
      continue;
    }
    const here = { line, version: versionOf(m), date: m[5] as string };
    if (above && compareVersions(here.version, above.version) >= 0)
      problems.push(`"${line}" must come before "${above.line}": newest first`);
    else if (above && here.date > above.date && !laterPatch(here.version, above.version))
      problems.push(`"${line}" is dated after "${above.line}", the newer release above it`);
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
if (import.meta.main) process.exitCode = main(process.argv[2]);
