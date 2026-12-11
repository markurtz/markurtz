// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every path pattern in .github/filters.yml matches at least one tracked
// file. A pattern that matches nothing never marks its block changed, so that block's jobs
// silently stop running on pull requests.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

const FILTERS = ".github/filters.yml";

/** Each block's patterns, with the `!` of an exclusion kept. */
const patternsOf = (text: string): [string, string][] =>
  Object.entries((parse(text) ?? {}) as Record<string, unknown>).flatMap(([block, list]) =>
    (Array.isArray(list) ? list : []).map((p) => [block, String(p)] as [string, string]),
  );

/** The patterns that match none of the files. Exclusions are left out: they may match nothing. */
const unmatched = (patterns: [string, string][], files: readonly string[]): string[] =>
  patterns
    .filter(([, p]) => !p.startsWith("!") && !files.some((f) => matchesGlob(f, p)))
    .map(([block, p]) => `${block}: ${p} matches no file`);

describe("change filters match files", { tags: ["smoke"] }, () => {
  test("every pattern in filters.yml matches a tracked file", () => {
    const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    expect(unmatched(patternsOf(readFileSync(FILTERS, "utf8")), files)).toEqual([]);
  });
});

describe("unmatched", { tags: ["sanity"] }, () => {
  test("a pattern with a match passes; one with none fails; an exclusion is skipped", () => {
    const patterns = patternsOf("web:\n  - 'src/**'\n  - 'apps/**'\n  - '!src/x/**'\n");
    expect(unmatched(patterns, ["src/a.ts"])).toEqual(["web: apps/** matches no file"]);
  });
});
