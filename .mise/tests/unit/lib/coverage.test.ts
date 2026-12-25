// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The coverage bar: four thresholds, each a number from 0 to 100.
import { describe, expect, test } from "vitest";
import { parsePolicy, readPolicy } from "../../../lib/coverage";

const POLICY = (lines = 80): string =>
  `# The bar.\n[thresholds]\nlines = ${lines} # kept\nstatements = 80\nfunctions = 80\nbranches = 70\n`;

describe("parsePolicy", { tags: ["sanity"] }, () => {
  test("reads the four thresholds", () => {
    expect(parsePolicy(POLICY())).toEqual({
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
    });
  });

  test("the repo's own file is read", () => {
    expect(Object.keys(readPolicy().thresholds).toSorted()).toEqual([
      "branches",
      "functions",
      "lines",
      "statements",
    ]);
  });

  test.each([
    ["", /thresholds\.lines must be a number/],
    [POLICY(101), /thresholds\.lines must be a number from 0 to 100/],
    [POLICY().replace("branches = 70", "branches = -1"), /thresholds\.branches/],
    // TOML's own not-a-number and infinity are numbers to JavaScript, and would switch a bar off.
    [POLICY().replace("branches = 70", "branches = nan"), /thresholds\.branches/],
    [POLICY().replace("branches = 70", "branches = inf"), /thresholds\.branches/],
    [POLICY().replace("branches = 70", 'branches = "70"'), /thresholds\.branches/],
  ])("refuses %j", (text, error) => {
    expect(() => parsePolicy(text)).toThrow(error);
  });
});
