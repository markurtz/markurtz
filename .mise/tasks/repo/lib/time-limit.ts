// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs a command with a time limit (.mise/tasks/repo/lib/act.ts runs act through it). Past the
 * limit the command gets SIGTERM, which act takes as Ctrl+C and stops its containers on; past a
 * short grace after that it gets SIGKILL. act.ts runs each job with spawnSync, which can send one
 * signal and then waits however long the command takes, so the limit runs as a process of its own.
 *
 * The command runs in a process group of its own and the signals go to the whole group, so
 * what it started stops with it; a signal to this process (Ctrl+C) is passed on the same way.
 *
 * Usage: `node .mise/tasks/repo/lib/time-limit.ts <limit-ms> <grace-ms> <command> [args...]`.
 * It exits with the command's status, or TIMED_OUT when the command was stopped at its limit;
 * then it also writes the file named in TIME_LIMIT_MARK, which tells a stop from a command
 * whose own status is the same number.
 *
 * @module
 */

import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The exit status for a command stopped at its limit, as coreutils' `timeout` gives. */
export const TIMED_OUT = 124;
/** The exit status for a command that couldn't start, as a shell gives. */
export const NOT_STARTED = 127;

/** The variable naming a file to write when the command is stopped at its limit. */
export const MARK = "TIME_LIMIT_MARK";

/** The signals to this process that are passed on to the command's group. */
const PASSED_ON = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Runs `cmd` with its output on this process's, stopping it and everything it started at
 * `limitMs` (SIGTERM, then SIGKILL after `graceMs`).
 *
 * @param mark A file to write when the command was stopped at its limit.
 * @returns The command's exit status, 1 for one ended by a signal of its own, NOT_STARTED for one
 *   that couldn't start, or TIMED_OUT.
 */
export const limited = (
  cmd: string,
  args: readonly string[],
  limitMs: number,
  graceMs: number,
  mark?: string,
): Promise<number> =>
  new Promise((done) => {
    // A group of its own, so one signal reaches the command and all it started.
    const child = spawn(cmd, args, { stdio: "inherit", detached: true });
    const signal = (name: NodeJS.Signals): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, name);
      } catch {
        // The group is already gone.
      }
    };
    let stopped = false;
    let failed = false;
    let kill: NodeJS.Timeout | undefined;
    const limit = setTimeout(() => {
      stopped = true;
      signal("SIGTERM");
      kill = setTimeout(() => signal("SIGKILL"), graceMs);
    }, limitMs);
    const passOn = Object.fromEntries(PASSED_ON.map((name) => [name, () => signal(name)]));
    for (const name of PASSED_ON) process.on(name, passOn[name] as () => void);
    child.on("error", () => {
      failed = true;
    });
    child.on("close", (code) => {
      clearTimeout(limit);
      clearTimeout(kill);
      for (const name of PASSED_ON) process.off(name, passOn[name] as () => void);
      if (stopped && mark) writeFileSync(mark, "");
      done(stopped ? TIMED_OUT : failed ? NOT_STARTED : (code ?? 1));
    });
  });

/* v8 ignore if -- runs only as a command; act.test.ts runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [limit = "0", grace = "0", cmd = "", ...args] = process.argv.slice(2);
  process.exitCode = await limited(cmd, args, Number(limit), Number(grace), process.env[MARK]);
}
