// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A command run for a task script: its status and output, its log, and its time limit.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { shell } from "../../../../tasks/repo/lib/shell";
import { tempDir } from "@markurtz/testing/fs";

/** The status for a command stopped at its limit. */
const TIMED_OUT = 124;

describe("shell", { tags: ["sanity"] }, () => {
  test("returns the status and output, or writes the output to a log", () => {
    expect(shell("sh", ["-c", "echo hi; exit 3"])).toEqual({ status: 3, stdout: "hi\n" });
    const log = join(tempDir(), "out.log");
    expect(shell("sh", ["-c", "echo hi"], { log })).toEqual({ status: 0, stdout: "" });
    expect(readFileSync(log, "utf8")).toBe("hi\n");
  });

  test("stops a command at its time limit and says so", () => {
    expect(shell("sh", ["-c", "sleep 5"], { limitMs: 100 })).toEqual({
      status: TIMED_OUT,
      stdout: "",
      timedOut: true,
    });
    expect(shell("sh", ["-c", "echo hi; exit 3"], { limitMs: 5000 })).toEqual({
      status: 3,
      stdout: "hi\n",
    });
    // A command that ends with the stop's own status by itself was not stopped.
    expect(shell("sh", ["-c", "exit 124"], { limitMs: 5000 })).toEqual({ status: 124, stdout: "" });
  });

  test("a command that can't start fails", () => {
    expect(shell("no-such-command-here", []).status).toBe(1);
  });
});
