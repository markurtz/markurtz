// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// repo:setup: installs the locked tools when there is a lockfile, then the workspace's packages,
// and sets git's blame ignore list; the commit hook only with --hooks. --lock writes the tool
// lockfile only (the workflows keep SHA pins that Renovate updates, so there is no actions.lock),
// and --settings only applies GitHub's settings.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const TASK = ".mise/tasks/repo/setup";
const TOOLS = { mise: {}, git: {}, prek: {}, node: {} };
const log = (dir: string, name: string): string =>
  existsSync(join(dir, `${name}.log`)) ? readIn(dir, `${name}.log`) : "";

describe("repo:setup", { tags: ["sanity"] }, () => {
  test("installs the locked tools and the packages, sets the blame list, and leaves the hook", () => {
    const run = runTask(TASK, TOOLS, { files: { "mise.lock": "" } });
    expect(run.code).toBe(0);
    expect(log(run.dir, "mise")).toBe("install --locked --quiet\nrun --quiet //:node:setup\n");
    expect(log(run.dir, "git")).toBe("config blame.ignoreRevsFile .git-blame-ignore-revs\n");
    expect(log(run.dir, "prek")).toBe("");
  });

  test("with no lockfile yet, installs the pinned versions", () => {
    const run = runTask(TASK, TOOLS);
    expect(log(run.dir, "mise").split("\n")[0]).toBe("install --quiet");
  });

  test("--hooks also installs the commit hook", () => {
    const run = runTask(TASK, TOOLS, { env: { usage_hooks: "true" } });
    expect(log(run.dir, "prek")).toBe("install --force -c .pre-commit-config.yaml\n");
  });

  test("a failed package install fails setup, after the rest has run", () => {
    const run = runTask(TASK, { ...TOOLS, mise: { code: 1 } }, { files: { "mise.lock": "" } });
    expect(run.code).not.toBe(0);
  });

  test("--lock only locks the tools", () => {
    const run = runTask(TASK, TOOLS, { env: { usage_lock: "true" } });
    expect(run.code).toBe(0);
    expect(log(run.dir, "mise")).toBe("lock\n");
    expect(log(run.dir, "git")).toBe("");
  });

  test("--settings only applies GitHub's settings", () => {
    const run = runTask(TASK, TOOLS, { env: { usage_settings: "true" } });
    expect(run.code).toBe(0);
    expect(log(run.dir, "node")).toBe(".mise/tasks/repo/lib/settings.ts apply\n");
    expect(log(run.dir, "mise")).toBe("");
  });
});
