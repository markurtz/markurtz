// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The coverage policy (test pass N-020, N-039): fixed thresholds hold as they are; a ratchet only
// ever raises them to what a passing run measured.
import { describe, expect, test } from "vitest";
import {
  main,
  measuredOf,
  parsePolicy,
  POLICY_FILE,
  ratchet,
  readPolicy,
  SUMMARY_FILE,
  withThresholds,
} from "../../../../.config/mise/tasks/lib/coverage";
import { captureConsole } from "../../../helpers/console";
import { readIn, tempDir } from "../../../helpers/fs";

const POLICY = (mode: string, lines = 80): string =>
  `# The bar.\nmode = "${mode}"\n\n[thresholds]\nlines = ${lines} # kept\nstatements = 80\nfunctions = 80\nbranches = 70\n`;
const SUMMARY = (pct: number): string =>
  JSON.stringify({
    total: Object.fromEntries(
      ["lines", "statements", "functions", "branches"].map((m) => [m, { pct }]),
    ),
  });

describe("parsePolicy", { tags: ["sanity"] }, () => {
  test("reads the mode and four thresholds", () => {
    expect(parsePolicy(POLICY("ratchet"))).toEqual({
      mode: "ratchet",
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
    });
  });

  test("the repo's policy is fixed at 100/100/100/95 (N-020)", () => {
    expect(readPolicy()).toEqual({
      mode: "fixed",
      thresholds: { lines: 100, statements: 100, functions: 100, branches: 95 },
    });
  });

  test.each([
    ['mode = "loose"\n', /mode must be "fixed" or "ratchet"/],
    ['mode = "fixed"\n', /thresholds\.lines must be a number/],
    [POLICY("fixed", 101), /thresholds\.lines must be a number from 0 to 100/],
    [POLICY("fixed").replace("branches = 70", "branches = -1"), /thresholds\.branches/],
  ])("refuses %j", (text, error) => {
    expect(() => parsePolicy(text)).toThrow(error);
  });
});

describe("ratchet", { tags: ["sanity"] }, () => {
  const measured = { lines: 91.7, statements: 79, functions: 80.2, branches: 75.9 };

  test("raises each threshold to the measured value rounded down, and never lowers one", () => {
    expect(ratchet(parsePolicy(POLICY("ratchet")), measured)).toEqual({
      lines: 91,
      statements: 80,
      functions: 80,
      branches: 75,
    });
  });

  test("leaves a fixed policy as it is", () => {
    const fixed = parsePolicy(POLICY("fixed"));
    expect(ratchet(fixed, measured)).toBe(fixed.thresholds);
  });
});

describe("withThresholds and measuredOf", { tags: ["sanity"] }, () => {
  test("writes new numbers and keeps the comments", () => {
    const out = withThresholds(POLICY("ratchet"), {
      lines: 91,
      statements: 80,
      functions: 80,
      branches: 75,
    });
    expect(out).toContain("lines = 91 # kept");
    expect(out).toContain("branches = 75");
    expect(out).toContain("# The bar.");
  });

  test("reads Vitest's totals", () => {
    expect(measuredOf(SUMMARY(88.5))).toEqual({
      lines: 88.5,
      statements: 88.5,
      functions: 88.5,
      branches: 88.5,
    });
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("ratchet raises a ratchet policy once, then has nothing to do", () => {
    const printed = captureConsole();
    const dir = tempDir({ [POLICY_FILE]: POLICY("ratchet"), [SUMMARY_FILE]: SUMMARY(90) });
    expect(main(["ratchet"], dir)).toBe(0);
    expect(readIn(dir, POLICY_FILE)).toContain("lines = 90 # kept");
    expect(printed.log).toEqual([`coverage: raised the thresholds in ${POLICY_FILE}`]);
    expect(main(["ratchet"], dir)).toBe(0);
    expect(printed.log).toHaveLength(1);
  });

  test("anything else prints the usage", () => {
    const printed = captureConsole();
    expect(main([])).toBe(1);
    expect(printed.error[0]).toMatch(/^usage: /);
  });
});
