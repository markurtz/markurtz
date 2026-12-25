// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The coverage bars: for each project, four thresholds, each a number from 0 to 100.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { projectsOf, readPolicy, REPO } from "../../../lib/coverage";
import { repoFile, tempDir } from "@markurtz/testing/fs";

const POLICY = (lines = 80): string =>
  [
    "# The bars.",
    "[projects.repo]",
    `lines = ${lines} # kept`,
    "statements = 80",
    "functions = 80",
    "branches = 70",
    "",
    '[projects."apps/web"]',
    "lines = 60",
    "statements = 61",
    "functions = 62",
    "branches = 63",
    "",
  ].join("\n");

/** A project's policy, read from a file with this text. */
const policyIn = (text: string, project: string): ReturnType<typeof readPolicy> =>
  readPolicy(project, join(tempDir({ "coverage.toml": text }), "coverage.toml"));

describe("readPolicy", { tags: ["sanity"] }, () => {
  test("reads the four thresholds of the project asked for", () => {
    expect(policyIn(POLICY(), REPO)).toEqual({
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
    });
    expect(policyIn(POLICY(), "apps/web")).toEqual({
      thresholds: { lines: 60, statements: 61, functions: 62, branches: 63 },
    });
    expect(projectsOf(POLICY())).toEqual(["repo", "apps/web"]);
    expect(projectsOf("")).toEqual([]);
  });

  test("a project with no section is refused, not given another's bar", () => {
    expect(() => policyIn(POLICY(), "apps/api")).toThrow(
      '.config/coverage.toml: no [projects."apps/api"] section',
    );
    expect(() => policyIn("", REPO)).toThrow('no [projects."repo"] section');
  });

  test("the repo's own file names every project with tests, and no other", () => {
    // A project's Vitest config reads its own section, so one with no section can't start, and
    // a section for a folder that is gone would be a bar nobody meets.
    const configs = execFileSync("git", ["ls-files", "vitest.config.ts", "*/vitest.config.ts"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
      .map((file) => (dirname(file) === "." ? REPO : dirname(file)));
    const named = projectsOf(repoFile(".config/coverage.toml"));
    expect(named.toSorted()).toEqual(configs.toSorted());
    for (const project of named)
      expect(Object.keys(readPolicy(project).thresholds).toSorted()).toEqual([
        "branches",
        "functions",
        "lines",
        "statements",
      ]);
  });

  test.each([
    [POLICY().replace("lines = 80 # kept\n", ""), /projects\."repo"\.lines must be a number/],
    [POLICY(101), /projects\."repo"\.lines must be a number from 0 to 100/],
    [POLICY().replace("branches = 70", "branches = -1"), /projects\."repo"\.branches/],
    // TOML's own not-a-number and infinity are numbers to JavaScript, and would switch a bar off.
    [POLICY().replace("branches = 70", "branches = nan"), /projects\."repo"\.branches/],
    [POLICY().replace("branches = 70", "branches = inf"), /projects\."repo"\.branches/],
    [POLICY().replace("branches = 70", 'branches = "70"'), /projects\."repo"\.branches/],
  ])("refuses %j", (text, error) => {
    expect(() => policyIn(text, REPO)).toThrow(error);
  });
});
