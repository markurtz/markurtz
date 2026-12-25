// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// limited: a command's status, or TIMED_OUT once it is stopped at its limit, by SIGKILL if it
// ignores SIGTERM.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { limited } from "../../../../tasks/repo/lib/time-limit";
import { tempDir } from "@markurtz/testing/fs";

/** The status for a command stopped at its limit, as coreutils' `timeout` gives. */
const TIMED_OUT = 124;
/** The status for a command that couldn't start, as a shell gives. */
const NOT_STARTED = 127;

/** Whether a process is still there. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("limited", { tags: ["sanity"] }, () => {
  test("passes on the command's status when it ends in time", async () => {
    expect(await limited("sh", ["-c", "exit 3"], 5000, 1000)).toBe(3);
    expect(await limited("sh", ["-c", 'kill -TERM "$$"'], 5000, 1000)).toBe(1);
    expect(await limited("no-such-command-here", [], 5000, 1000)).toBe(NOT_STARTED);
  });

  test("stops a command at its limit, and kills one that ignores SIGTERM after the grace", async () => {
    expect(await limited("sh", ["-c", "sleep 5"], 100, 1000)).toBe(TIMED_OUT);
    const started = Date.now();
    expect(await limited("sh", ["-c", "trap '' TERM; sleep 5"], 100, 200)).toBe(TIMED_OUT);
    // The sleep is the real bound; the margin is for a loaded machine.
    expect(Date.now() - started).toBeLessThan(4500);
  });

  test("stops what the command started too, not only the command", async () => {
    const dir = tempDir();
    // The shell starts a sleep of its own and waits for it: both are in the command's group.
    const script = `sleep 30 & echo $! > ${join(dir, "pid")}; wait`;
    expect(await limited("sh", ["-c", script], 300, 200)).toBe(TIMED_OUT);
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    expect(pid).toBeGreaterThan(0);
    await expect.poll(() => alive(pid), { timeout: 4000 }).toBe(false);
  });

  test("marks a stop at the limit, and not a command that ends with the same status itself", async () => {
    const dir = tempDir();
    expect(await limited("sh", ["-c", "exit 124"], 5000, 1000, join(dir, "own"))).toBe(TIMED_OUT);
    expect(existsSync(join(dir, "own"))).toBe(false);
    expect(await limited("sh", ["-c", "sleep 5"], 100, 1000, join(dir, "stopped"))).toBe(TIMED_OUT);
    expect(existsSync(join(dir, "stopped"))).toBe(true);
  });

  test("a signal to the limit goes on to the command, and one after it ended does nothing", async () => {
    const before = new Set(process.listeners("SIGHUP"));
    const run = limited("sleep", ["30"], 20_000, 100);
    // Only the limit's own listener is called: the test runner's stay out of it.
    const passOn = process.listeners("SIGHUP").find((listener) => !before.has(listener));
    expect(passOn).toBeDefined();
    passOn?.("SIGHUP");
    expect(await run).toBe(1);
    expect(process.listeners("SIGHUP").filter((listener) => !before.has(listener))).toEqual([]);
    expect(() => passOn?.("SIGHUP")).not.toThrow();
  });
});
