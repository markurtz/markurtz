// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs a command with a time limit (.mise/tasks/repo/lib/act.ts runs act through it). Past the
 * limit the command gets SIGTERM, which act takes as Ctrl+C and stops its containers on; past a
 * short grace after that it gets SIGKILL. act.ts runs each job with spawnSync, which can send one
 * signal and then waits however long the command takes, so the limit runs as a process of its own.
 *
 * Usage: `node .mise/tasks/repo/lib/time-limit.ts <limit-ms> <grace-ms> <command> [args...]`.
 * It exits with the command's status, or TIMED_OUT when the command was stopped at its limit.
 *
 * @module
 */

import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The exit status for a command stopped at its limit, as coreutils' `timeout` gives. */
export const TIMED_OUT = 124;
/** The exit status for a command that couldn't start, as a shell gives. */
export const NOT_STARTED = 127;

/**
 * Runs `cmd` with its output on this process's, stopping it at `limitMs` (SIGTERM, then SIGKILL
 * after `graceMs`).
 *
 * @returns The command's exit status, 1 for one ended by a signal of its own, NOT_STARTED for one
 *   that couldn't start, or TIMED_OUT.
 */
export const limited = (
  cmd: string,
  args: readonly string[],
  limitMs: number,
  graceMs: number,
): Promise<number> =>
  new Promise((done) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    let stopped = false;
    let failed = false;
    let kill: NodeJS.Timeout | undefined;
    const limit = setTimeout(() => {
      stopped = true;
      child.kill("SIGTERM");
      kill = setTimeout(() => child.kill("SIGKILL"), graceMs);
    }, limitMs);
    child.on("error", () => {
      failed = true;
    });
    child.on("close", (code) => {
      clearTimeout(limit);
      clearTimeout(kill);
      done(stopped ? TIMED_OUT : failed ? NOT_STARTED : (code ?? 1));
    });
  });

/* v8 ignore if -- runs only as a command; act.test.ts runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [limit = "0", grace = "0", cmd = "", ...args] = process.argv.slice(2);
  process.exitCode = await limited(cmd, args, Number(limit), Number(grace));
}
