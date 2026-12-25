// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// limited: a command's status, or TIMED_OUT once it is stopped at its limit, by SIGKILL if it
// ignores SIGTERM.
import { describe, expect, test } from "vitest";
import { limited, NOT_STARTED, TIMED_OUT } from "../../../../tasks/repo/lib/time-limit";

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
});
