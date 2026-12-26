// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// What repo:scan says of a scanner's report: which advisories fail the tool audit, an audit that
// didn't run, and the lines for a failed scan's SARIF results.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { main } from "../../../../tasks/repo/lib/scan-report";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir } from "@markurtz/testing/fs";

const advisory = (fields: Record<string, unknown>): string =>
  JSON.stringify({
    vulnerabilities: [{ tool: "act", version: "1", id: "CVE-1", summary: "s", ...fields }],
  });

/** What `audit` prints for a report's text and the audit's exit code, and whether it fails. */
const auditLines = (text: string, code: string): { lines: string[]; failed: boolean } => {
  const printed = captureConsole();
  const failed = main(["audit", join(tempDir({ "report.json": text }), "report.json"), code]) === 1;
  return { lines: printed.error, failed };
};

/** What `sarif` prints for a report's text. */
const sarifLines = (text: string): string[] => {
  const printed = captureConsole();
  expect(main(["sarif", join(tempDir({ "report.sarif": text }), "report.sarif")])).toBe(0);
  return printed.error;
};

describe("the audit's lines", { tags: ["sanity"] }, () => {
  test("an advisory with a fix, or a high or critical one, is an error and fails", () => {
    expect(auditLines(advisory({ severity: "low", fixed: ["2", "3"] }), "1")).toEqual({
      lines: ["error: act 1 CVE-1 (severity: low, fixed: 2, 3) - s"],
      failed: true,
    });
    expect(auditLines(advisory({ severity: "HIGH", fixed: [] }), "1").failed).toBe(true);
    expect(auditLines(advisory({ severity: "Critical" }), "1").failed).toBe(true);
  });

  test("any other advisory is a warning, and passes", () => {
    expect(auditLines(advisory({ severity: null, fixed: null }), "1")).toEqual({
      lines: ["warning: act 1 CVE-1 (severity: -, fixed: none) - s"],
      failed: false,
    });
    expect(auditLines(advisory({ severity: "medium" }), "1").failed).toBe(false);
  });

  test("an audit that wrote nothing passes only when it exited 0", () => {
    expect(auditLines("", "0")).toEqual({ lines: [], failed: false });
    expect(auditLines("{}", "0")).toEqual({ lines: [], failed: false });
    const broke = {
      lines: ["error: mise audit didn't run (exit 2); see its output above"],
      failed: true,
    };
    expect(auditLines(" \n", "2")).toEqual(broke);
    expect(auditLines("not json", "2")).toEqual(broke);
  });
});

describe("the SARIF lines", { tags: ["sanity"] }, () => {
  test("names each result's level, place, rule and message", () => {
    const sarif = JSON.stringify({
      runs: [
        {
          results: [
            {
              level: "warning",
              ruleId: "r1",
              message: { text: "a finding" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: ".github/workflows/ci.yml" },
                    region: { startLine: 7 },
                  },
                },
              ],
            },
            { ruleId: "r2" },
          ],
        },
        {},
      ],
    });
    expect(sarifLines(sarif)).toEqual([
      "warning: .github/workflows/ci.yml:7: r1: a finding",
      "error: : r2: ",
    ]);
    expect(sarifLines("{}")).toEqual([]);
  });
});

describe("the command", { tags: ["sanity"] }, () => {
  test("audit prints the lines and exits by the advisories", () => {
    const printed = captureConsole();
    const dir = tempDir({ "fatal.json": advisory({ fixed: ["2"] }), "none.json": "" });
    expect(main(["audit", join(dir, "fatal.json"), "1"])).toBe(1);
    expect(printed.error).toEqual(["error: act 1 CVE-1 (severity: -, fixed: 2) - s"]);
    expect(main(["audit", join(dir, "none.json")])).toBe(0);
  });

  test("sarif prints the results, or says when there is no report to show", () => {
    const printed = captureConsole();
    const dir = tempDir({ "a.sarif": '{"runs":[{"results":[{"ruleId":"r"}]}]}', "bad.sarif": "<" });
    expect(main(["sarif", join(dir, "a.sarif")])).toBe(0);
    expect(main(["sarif", join(dir, "bad.sarif")])).toBe(1);
    expect(main(["sarif", join(dir, "none.sarif")])).toBe(1);
    expect(printed.error).toEqual([
      "error: : r: ",
      `${join(dir, "bad.sarif")}: the scanner wrote no SARIF to show`,
      `${join(dir, "none.sarif")}: the scanner wrote no SARIF to show`,
    ]);
  });

  test("anything else prints the usage", () => {
    const printed = captureConsole();
    expect(main([])).toBe(2);
    expect(printed.error).toEqual([
      "usage: scan-report.ts audit <report> <exit code> | sarif <file>",
    ]);
  });
});
