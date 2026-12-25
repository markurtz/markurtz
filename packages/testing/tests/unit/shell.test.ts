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
    expect(readIn(run.dir, "made.txt")).toBe("made");
    expect(readIn(run.dir, "extra.txt")).toBe("x");
  });

  test("a fake exits by its first argument where told, and as usual otherwise", () => {
    // The task runs pnpm once: `pnpm exec vitest ...`.
    const failing = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { out: "ran", codeFor: { exec: 4 } } },
      { env: { usage_unit: "true" } },
    );
    expect(failing.code).toBe(1);
    expect(failing.stdout).toContain("ran");
    expect(readIn(failing.dir, "pnpm.log")).toContain("exec vitest run");
    const passing = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { codeFor: { install: 4 } } },
      { env: { usage_unit: "true" } },
    );
    expect(passing.code).toBe(0);
  });

  test("a fake logs the variables named, when they are set", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { logs: ["usage_unit", "NOT_SET", "not a name"] } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "pnpm.log")).toMatch(/^exec vitest run .* usage_unit=true\n$/);
  });

  test("a fake prints and writes its text exactly, however it reads to bash", () => {
    const text = "FAKE\n$HOME `id` \"quoted\" 'single'\nno newline";
    const path = "it's $HOME `x`.txt";
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { out: text, write: [path, text] } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(text);
    expect(readIn(run.dir, path)).toBe(text);
    const empty = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { out: "" } },
      { env: { usage_unit: "true" } },
    );
    expect(empty.stdout).not.toContain("\n\n");
  });

  test("a task killed by a signal counts as failed", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { kill: "KILL" } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(1);
  });

  test("a shell that can't start fails with its error, and strings for output", () => {
    const run = runTask(".mise/lib/ts/test.sh", {}, { shell: "/no/such/shell" });
    expect(run.code).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("ENOENT");
  });

  test("with nothing but the task, it still runs", () => {
    const run = runTask(".mise/lib/ts/test.sh", {});
    expect(run.dir).toBeTruthy();
  });
});
