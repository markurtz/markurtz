// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// runTask: a bash task run as mise runs it, with fake commands that log, write, print and fail.
import { describe, expect, test } from "vitest";
import { readIn } from "../../src/fs";
import { runTask } from "../../src/shell";

describe("runTask", { tags: ["sanity"] }, () => {
  test("runs the task with its helpers, its arguments and mise's variables", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { out: "ran" } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("-- repo: unit (sanity)");
    expect(run.stdout).toContain("ran");
    expect(readIn(run.dir, "pnpm.log")).toContain("exec vitest run --passWithNoTests");
  });

  test("a fake writes its file and exits as told, and the folder holds the files given", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { code: 3, write: ["made.txt", "made"] } },
      { env: { usage_unit: "true" }, files: { "extra.txt": "x" }, shell: "bash" },
    );
    expect(run.code).toBe(1);
    expect(readIn(run.dir, "made.txt")).toBe("made\n");
    expect(readIn(run.dir, "extra.txt")).toBe("x");
  });

  test("a task killed by a signal counts as failed", () => {
    const kill = 'x"; kill -9 $PPID; echo "';
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { write: [kill, ""] } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(1);
  });

  test("with nothing but the task, it still runs", () => {
    const run = runTask(".mise/lib/ts/test.sh", {});
    expect(run.dir).toBeTruthy();
  });
});
