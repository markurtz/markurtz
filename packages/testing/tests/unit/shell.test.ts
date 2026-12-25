// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// runTask: a bash task run as mise runs it, with fake commands that log, write, print and fail.
import { describe, expect, test } from "vitest";
import { withEnv } from "../../src/env";
import { readIn } from "../../src/fs";
import { GIT_IDENTITY } from "../../src/git-identity";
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

  test("a task killed by a signal counts as failed, and says which signal", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { kill: "KILL" } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(1);
    expect(run.signal).toBe("SIGKILL");
    const fine = runTask(".mise/lib/ts/test.sh", { pnpm: {} }, { env: { usage_unit: "true" } });
    expect(fine.signal).toBeUndefined();
  });

  test("a fake writes into folders that aren't there yet", () => {
    const run = runTask(
      ".mise/lib/ts/test.sh",
      { pnpm: { write: ["sub/deep/out.txt", "made"] } },
      { env: { usage_unit: "true" } },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "sub/deep/out.txt")).toBe("made");
  });

  test("the task's git has the test identity, and its PATH holds no word for a missing one", () => {
    // The task runs pnpm once. Here pnpm is a function bash takes from its environment, which
    // prints what the task's environment gave it.
    const pnpm = String.raw`() { printf '%s|%s|%s\n' "$GIT_AUTHOR_NAME" "$GIT_COMMITTER_EMAIL" "$PATH"; }`;
    withEnv({ PATH: undefined });
    const run = runTask(
      ".mise/lib/ts/test.sh",
      {},
      {
        // The name bash reads a function from, and the one macOS's bash 3.2 does.
        env: { usage_unit: "true", "BASH_FUNC_pnpm%%": pnpm, "__BASH_FUNC<pnpm>()": pnpm },
        shell: "/bin/bash",
      },
    );
    expect(run.stdout).toContain(
      `${GIT_IDENTITY.GIT_AUTHOR_NAME}|${GIT_IDENTITY.GIT_COMMITTER_EMAIL}|`,
    );
    expect(run.stdout).not.toContain("undefined");
  });

  test("a shell that can't start fails with its error, and strings for output", () => {
    const run = runTask(".mise/lib/ts/test.sh", {}, { shell: "/no/such/shell" });
    expect(run.code).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("ENOENT");
  });

  test("with no options at all, it runs the task with no arguments and mise's variables alone", () => {
    const run = runTask(".mise/lib/ts/test.sh", { pnpm: { out: "ok" } });
    expect(run.code).toBe(0);
    // No test type was asked for, so the task takes its default: the unit tests.
    expect(run.stdout).toContain("ok");
    expect(readIn(run.dir, "pnpm.log")).toContain("exec vitest run");
  });
});
