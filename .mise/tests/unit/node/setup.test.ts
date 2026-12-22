// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// node:setup installs the shared workspace once per root setup: the first call leaves the root
// verb's mark, and every later one sees it and skips pnpm.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const TASK = ".mise/tasks/node/setup";

describe("node:setup", { tags: ["sanity"] }, () => {
  test("installs from the lockfile", () => {
    const run = runTask(TASK, { pnpm: {} });
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "pnpm.log")).toBe("install --frozen-lockfile --silent\n");
  });

  test("--lock rewrites the lockfile only", () => {
    const run = runTask(TASK, { pnpm: {} }, { env: { usage_lock: "true" } });
    expect(readIn(run.dir, "pnpm.log")).toBe("install --lockfile-only --silent\n");
  });

  test("--settings has nothing to install", () => {
    const run = runTask(TASK, { pnpm: {} }, { env: { usage_settings: "true" } });
    expect(run.code).toBe(0);
    expect(existsSync(join(run.dir, "pnpm.log"))).toBe(false);
  });

  test("leaves the root setup's mark, and skips once it is there", () => {
    const mark = "once.mark";
    const first = runTask(TASK, { pnpm: {} }, { env: { NODE_SETUP_ONCE: mark } });
    expect(existsSync(join(first.dir, mark))).toBe(true);
    const again = runTask(
      TASK,
      { pnpm: {} },
      { env: { NODE_SETUP_ONCE: mark }, files: { [mark]: "" } },
    );
    expect(again.code).toBe(0);
    expect(existsSync(join(again.dir, "pnpm.log"))).toBe(false);
  });

  test("a failed install leaves no mark, so the next project tries again", () => {
    const run = runTask(TASK, { pnpm: { code: 1 } }, { env: { NODE_SETUP_ONCE: "once.mark" } });
    expect(run.code).toBe(1);
    expect(existsSync(join(run.dir, "once.mark"))).toBe(false);
  });
});
