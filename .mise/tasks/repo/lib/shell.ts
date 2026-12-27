// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs a command for a task script and gives its status and output, with an optional log file and
 * time limit. act.ts runs git, docker and act through it.
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MARK } from "./time-limit.ts";

/** A command's exit status and output; `timedOut` when it was stopped at its time limit. */
export type Result = {
  readonly status: number;
  readonly stdout: string;
  readonly timedOut?: boolean;
};
/** Runs a command: in `cwd`, with `env`, its output to `log`, stopped after `limitMs`. */
export type Run = (
  cmd: string,
  args: readonly string[],
  opts?: {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly log?: string;
    readonly limitMs?: number;
  },
) => Result;

/** The command that runs another with a time limit. */
const TIME_LIMIT = fileURLToPath(new URL("time-limit.ts", import.meta.url));

/** How long a command stopped at its limit has to end (act stops its containers) before SIGKILL. */
const GRACE_MS = 60_000;

/** Runs a command for real; one with `limitMs` runs through time-limit.ts. */
export const shell: Run = (cmd, args, opts = {}) => {
  const fd = opts.log === undefined ? undefined : openSync(opts.log, "w");
  const out = fd ?? "pipe";
  const [file, argv] =
    opts.limitMs === undefined
      ? [cmd, args]
      : [process.execPath, [TIME_LIMIT, String(opts.limitMs), String(GRACE_MS), cmd, ...args]];
  // Written by time-limit.ts when it stops the command: the status alone can't say, since a
  // command may end with the same number by itself.
  const mark = join(tmpdir(), `time-limit-${randomUUID()}`);
  const result = spawnSync(file, argv, {
    cwd: opts.cwd,
    env: opts.limitMs === undefined ? opts.env : { ...(opts.env ?? process.env), [MARK]: mark },
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    stdio: ["ignore", out, out],
  });
  if (fd !== undefined) closeSync(fd);
  const timedOut = existsSync(mark);
  rmSync(mark, { force: true });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    ...(timedOut ? { timedOut } : {}),
  };
};
