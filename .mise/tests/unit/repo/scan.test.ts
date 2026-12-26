// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The security scan with fake scanners: the SARIF format flag comes before the scanned folder and
// the report file is SARIF, a failed scan prints its results, and a tool audit that can't run
// fails the scan instead of passing. An advisory with a fix, or a high or critical one, fails
// it; SECURITY_OFFLINE=1 leaves out the scanners that need the network; --settings only compares
// GitHub's settings; and the files not yet committed are scanned as a copy.
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn, writeIn } from "@markurtz/testing/fs";
import { taskRepo } from "../../helpers/task-repo";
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

/** The helper the task reads a report with, as the repo holds it. */
const REPORT = ".mise/tasks/repo/lib/scan-report.ts";
const HELPER = { [REPORT]: readFileSync(REPORT, "utf8") };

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
    { env: { usage_sarif_dir: "sarif", GH_TOKEN: "token-value", ...env }, files: HELPER },
  );

/** An audit that reports one advisory with these fields. */
const oneAdvisory = (fields: string): Fake => ({
  out: `{"vulnerabilities": [{"tool": "act", "version": "1", "id": "CVE-1", "summary": "s", ${fields}}]}`,
  code: 1,
});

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

  test.each([
    ['"severity": "low", "fixed": ["2"]', "fixed: 2"],
    ['"severity": "HIGH", "fixed": []', "severity: HIGH"],
    ['"severity": "critical"', "severity: critical"],
  ])("an advisory with a fix, or a high or critical one, fails the scan (%s)", (fields, said) => {
    const run = scan({ mise: oneAdvisory(fields) });
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("error: act 1 CVE-1");
    expect(run.stderr).toContain(said);
  });

  test("SECURITY_OFFLINE=1 leaves out the tool audit and the dependency scan, and keeps zizmor offline", () => {
    const run = scan({}, { SECURITY_OFFLINE: "1" });
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("tools and dependencies skipped (SECURITY_OFFLINE=1)");
    expect(existsSync(join(run.dir, "mise.log"))).toBe(false);
    expect(existsSync(join(run.dir, "osv-scanner.log"))).toBe(false);
    expect(readIn(run.dir, "zizmor.log")).toContain("--offline --format sarif .github");
    // With a token and the network, zizmor's online audits run.
    expect(readIn(scan().dir, "zizmor.log")).not.toContain("--offline");
    expect(readIn(scan({}, { GH_TOKEN: "" }).dir, "zizmor.log")).toContain("--offline");
  });

  test("--settings only compares GitHub's live settings, and its failure fails the scan", () => {
    const run = scan({ node: {} }, { usage_settings: "true" });
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "node.log")).toBe(".mise/tasks/repo/lib/settings.ts drift\n");
    expect(existsSync(join(run.dir, "gitleaks.log"))).toBe(false);
    expect(scan({ node: { code: 1 } }, { usage_settings: "true" }).code).toBe(1);
  });
});

describe("the security scan's uncommitted files", { tags: ["sanity"] }, () => {
  test("gitleaks reads a copy of the changed, new and staged files, and no ignored one", () => {
    const tools = { mise: 0, "osv-scanner": 0, zizmor: 0 };
    const { dir, run } = taskRepo(
      TASK,
      { ...HELPER, "kept.txt": "same\n", "edited.txt": "old\n" },
      tools,
    );
    // A gitleaks that lists the files of the folder it is asked to read.
    writeIn(
      dir,
      "bin/gitleaks",
      '#!/bin/bash\nif [ "$1" = dir ]; then (cd "${@: -1}" && find . -type f | sort) >> "$HOME/scanned.txt"; fi\n',
    );
    chmodSync(join(dir, "bin/gitleaks"), 0o755);
    writeIn(dir, "edited.txt", "new\n");
    writeIn(dir, "fresh.txt", "new\n");
    // A name that starts with a dash is a file to copy, not a flag to tar.
    writeIn(dir, "-C.txt", "new\n");
    writeIn(dir, "build.log", "ignored\n");
    expect(run({ SECURITY_OFFLINE: "1" }).code).toBe(0);
    expect(readIn(dir, "scanned.txt")).toBe("./-C.txt\n./edited.txt\n./fresh.txt\n");
  });
});
