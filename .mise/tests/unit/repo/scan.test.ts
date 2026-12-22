// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The security scan with fake scanners: the SARIF format flag comes before the scanned folder and
// the report file is SARIF, a failed scan prints its results, and a tool audit that can't run
// fails the scan instead of passing.
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { type Fake, runTask } from "@markurtz/testing/shell";

const TASK = ".mise/tasks/repo/scan";
const SARIF = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      results: [
        {
          ruleId: "GHSA-xxxx",
          level: "error",
          message: { text: "a known vulnerability" },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: "pnpm-lock.yaml" },
                region: { startLine: 3 },
              },
            },
          ],
        },
        { ruleId: "no-place", message: { text: "somewhere" } },
      ],
    },
  ],
});

/** The scanners, all passing, with overrides. */
const scan = (fakes: Record<string, Fake> = {}, env: Record<string, string> = {}) =>
  runTask(
    TASK,
    {
      gitleaks: {},
      git: {},
      tar: {},
      mise: { out: '{"vulnerabilities": []}' },
      "osv-scanner": { out: SARIF },
      zizmor: { out: SARIF },
      ...fakes,
    },
    { env: { usage_sarif_dir: "sarif", GH_TOKEN: "token-value", ...env } },
  );

describe("the security scan", { tags: ["sanity"] }, () => {
  test("puts the SARIF flag before the folder, and writes SARIF reports", () => {
    const run = scan();
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "osv-scanner.log").trim()).toMatch(/--format sarif \.$/);
    expect(readIn(run.dir, "zizmor.log").trim()).toMatch(/--format sarif \.github$/);
    expect(JSON.parse(readIn(run.dir, "sarif/osv-scanner.sarif")).version).toBe("2.1.0");
  });

  test("gitleaks reads the history HEAD reaches, every branch's only when asked, and the staged changes", () => {
    const run = scan();
    const log = readIn(run.dir, "gitleaks.log");
    expect(log).toContain(
      "git --config .config/gitleaks.toml --redact --no-banner --log-opts=HEAD --report-format sarif --report-path sarif/gitleaks.sarif .",
    );
    expect(log).toContain("git --pre-commit --staged --config .config/gitleaks.toml");
    expect(log).toMatch(/^dir --config/m);
    const daily = scan({}, { usage_sarif_dir: "", SECRETS_ALL_BRANCHES: "1" });
    expect(readIn(daily.dir, "gitleaks.log")).toContain("--no-banner --log-opts=--all .");
  });

  test("without --sarif-dir runs each scanner on its target", () => {
    const run = scan({}, { usage_sarif_dir: "", GH_TOKEN: "" });
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "osv-scanner.log").trim()).toMatch(/osv\.toml \.$|scanner\.toml \.$/);
    expect(readIn(run.dir, "zizmor.log").trim()).toBe(
      "--config .config/zizmor.yml --offline .github",
    );
  });

  test("a failed scan prints each result its report holds", () => {
    const run = scan({ "osv-scanner": { out: SARIF, code: 1 } });
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("error: pnpm-lock.yaml:3: GHSA-xxxx: a known vulnerability");
    expect(run.stderr).toContain("error: : no-place: somewhere");
  });

  test("a scanner that fails with no SARIF says so in a line, not a traceback", () => {
    const run = scan({ zizmor: { out: "crashed", code: 2 } });
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("sarif/zizmor.sarif: the scanner wrote no SARIF to show");
    expect(run.stderr).not.toContain("Traceback");
  });

  test("a tool audit that can't run fails the scan; one that finds nothing passes", () => {
    const broken = scan({ mise: { code: 1 } });
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain("error: mise audit didn't run (exit 1)");
    const garbled = scan({ mise: { out: "not json", code: 0 } });
    expect(garbled.code).toBe(1);
    const advisory = scan({
      mise: {
        out: '{"vulnerabilities": [{"tool": "act", "version": "1", "id": "CVE-1", "severity": "low", "fixed": [], "summary": "s"}]}',
        code: 1,
      },
    });
    expect(advisory.code).toBe(0);
    expect(advisory.stderr).toContain("warning: act 1 CVE-1");
  });
});
