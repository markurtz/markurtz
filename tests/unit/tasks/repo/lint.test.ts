// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// repo:lint's lockfile checks: mise.lock is always checked, so a missing or stale one fails, and an
// actions.lock fails outright, since the workflows pin actions by SHA and its tool rewrites pins.
import { describe, expect, test } from "vitest";
import { readIn } from "../../../helpers/fs";
import { runTask, type Fake } from "../../../helpers/shell";

/** Every tool the task runs, passing. git lists no files, so the per-file linters don't run. */
const TOOLS: Record<string, Fake> = Object.fromEntries(
  [
    "git",
    "rumdl",
    "yamllint",
    "tombi",
    "shellcheck",
    "typos",
    "jactionlint",
    "mise",
    "reuse",
    "node",
    "lychee",
  ].map((name) => [name, {}]),
);

describe("repo:lint lockfiles", { tags: ["sanity"] }, () => {
  test("checks mise.lock every time, and passes without an actions.lock", () => {
    const run = runTask(".config/mise/tasks/repo/lint", TOOLS);
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe("lock --check\n");
  });

  test("fails when mise lock --check does, as with no mise.lock", () => {
    const run = runTask(".config/mise/tasks/repo/lint", { ...TOOLS, mise: { code: 1 } });
    expect(run.code).toBe(1);
  });

  test("fails on a committed actions.lock", () => {
    const run = runTask(".config/mise/tasks/repo/lint", TOOLS, {
      files: { ".github/workflows/actions.lock": "version: v0.0.3\n" },
    });
    expect(run.code).toBe(1);
    expect(run.stdout).toContain("-- repo: no actions.lock");
    expect(run.stderr).toContain("remove it; the workflows pin actions by SHA");
  });
});
