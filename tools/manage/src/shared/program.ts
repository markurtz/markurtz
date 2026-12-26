// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one way the Site manager runs another program (ffmpeg, git, gh, wrangler, yamlfmt): by name
 * with its arguments as a list, never a shell string, beside the server, which goes on answering
 * while it works. Every run hears a job's Stop, can be given a time limit, and fails with the same
 * words. Two are apart: exiftool as it reads folders stays open between files (`exiftool.ts`), and
 * a small YAML file is laid out while the server waits ({@link runNow}), so its write goes in whole.
 *
 * @module
 */

import { execFile, spawnSync } from "node:child_process";
import { basename } from "node:path";

/** How much a program may print: a camera's embedded picture runs to tens of megabytes. */
const MOST_BYTES = 256 * 1024 * 1024;

/** How one program runs. */
export interface RunOptions {
  /** Stops it: a job's own signal. */
  readonly signal?: AbortSignal | undefined;
  /** How long it may take, in ms; as long as it needs, left out. */
  readonly timeout?: number;
  /** What it reads on its input. */
  readonly input?: string;
  readonly cwd?: string;
  /** The environment it runs with; this one, left out. */
  readonly env?: NodeJS.ProcessEnv;
  /** How much it may print. */
  readonly most?: number;
}

/** Why a program failed. */
type Failure =
  /** It isn't installed, or the folder it runs in isn't there. */
  | "missing"
  /** It took longer than its time limit. */
  | "slow"
  /** It printed more than it may. */
  | "long"
  /** It ended with an error, was killed or couldn't start. */
  | "failed";

/** A program that failed: why, in words, with what it printed. */
export class ProgramError extends Error {
  readonly why: Failure;
  /** Its exit code, when it ended by itself. */
  readonly code: number | undefined;
  readonly stdout: string;
  readonly stderr: string;

  constructor(
    words: string,
    why: Failure,
    code: number | undefined,
    printed: { readonly stdout: string; readonly stderr: string },
    cause: unknown,
  ) {
    super(words, { cause });
    this.why = why;
    this.code = code;
    this.stdout = printed.stdout;
    this.stderr = printed.stderr;
  }
}

/** How a run that failed ended, as either way of running one says it. */
interface Ended {
  /** Its exit code, when it ended by itself. */
  readonly code: number | undefined;
  /** What ended it, when something did. */
  readonly signal: string | null | undefined;
  readonly error: NodeJS.ErrnoException | undefined;
  readonly slow: boolean;
  readonly long: boolean;
}

/** A failed run's reason, in one line, from the way it ended and what it printed. */
const failureOf = (
  program: string,
  { code, signal, error, slow, long }: Ended,
  timeout: number | undefined,
  printed: { readonly stdout: string; readonly stderr: string },
): ProgramError => {
  const name = basename(program);
  const of = (words: string, why: Failure = "failed"): ProgramError =>
    new ProgramError(words, why, code, printed, error);
  if (error?.code === "ENOENT") return of(`${name} isn't installed`, "missing");
  if (slow) return of(`${name} took over ${timeout} ms`, "slow");
  if (long) return of(`${name} printed too much`, "long");
  if (code !== undefined)
    return of(printed.stderr.trim().split("\n")[0] || `${name} stopped with ${code}`);
  return of(signal ? `${name} was stopped by ${signal}` : (error as Error).message);
};

/** What a program printed, as bytes, and whether it ended without reading all its input. */
interface PrintedBytes {
  readonly stdout: Buffer;
  readonly stderr: string;
  readonly unread: boolean;
}

/** What a program printed, and whether it ended without reading all its input. */
export interface Printed {
  readonly stdout: string;
  readonly stderr: string;
  readonly unread: boolean;
}

/**
 * Runs a program and gives back what it printed, as bytes.
 *
 * @throws ProgramError when it isn't there, takes too long, prints too much or ends with an error;
 *   the stop itself when `signal` stopped it.
 */
export const runBytes = (
  program: string,
  args: readonly string[],
  { signal, timeout, input, cwd, env, most = MOST_BYTES }: RunOptions = {},
): Promise<PrintedBytes> =>
  new Promise((resolve, reject) => {
    let unread = false;
    const child = execFile(
      program,
      args,
      {
        encoding: "buffer",
        maxBuffer: most,
        killSignal: "SIGKILL",
        ...(signal ? { signal } : {}),
        ...(timeout === undefined ? {} : { timeout }),
        ...(cwd === undefined ? {} : { cwd }),
        ...(env === undefined ? {} : { env }),
      },
      (thrown, out, err) => {
        const stderr = err.toString("utf8");
        if (!thrown) return resolve({ stdout: out, stderr, unread });
        if (signal?.aborted) return reject(thrown);
        const error = thrown as NodeJS.ErrnoException;
        const long = error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
        const ended: Ended = {
          code: typeof thrown.code === "number" ? thrown.code : undefined,
          signal: thrown.signal,
          error,
          // Node ends a run itself for its time limit, for Stop and for printing too much.
          slow: thrown.killed === true && !long,
          long,
        };
        reject(failureOf(program, ended, timeout, { stdout: out.toString("utf8"), stderr }));
      },
    );
    // A program that ends before it reads its input closes the pipe: how it ended says why.
    child.stdin?.on("error", () => {
      unread = true;
    });
    child.stdin?.end(input ?? "");
  });

/** Runs a program as {@link runBytes} does, and gives back what it printed, as text. */
export const run = async (
  program: string,
  args: readonly string[],
  options?: RunOptions,
): Promise<Printed> => {
  const printed = await runBytes(program, args, options);
  return { ...printed, stdout: printed.stdout.toString("utf8") };
};

/**
 * Runs a program as {@link run} does, the server waiting for it: only for one that is quick, in
 * work that can't be left half done.
 */
export const runNow = (
  program: string,
  args: readonly string[],
  { timeout, input, most = MOST_BYTES }: Pick<RunOptions, "timeout" | "input" | "most"> = {},
): Printed => {
  const { status, signal, stdout, stderr, error } = spawnSync(program, args, {
    encoding: "utf8",
    maxBuffer: most,
    ...(input === undefined ? {} : { input }),
    ...(timeout === undefined ? {} : { timeout }),
  });
  const why = (error as NodeJS.ErrnoException | undefined)?.code;
  // A program that ends before it reads its input leaves an EPIPE: how it ended says more.
  if (status === 0 && (!error || why === "EPIPE"))
    return { stdout, stderr, unread: why === "EPIPE" };
  const ended: Ended = {
    code: status ?? undefined,
    signal,
    error,
    slow: why === "ETIMEDOUT",
    long: why === "ENOBUFS",
  };
  throw failureOf(program, ended, timeout, { stdout: stdout ?? "", stderr: stderr ?? "" });
};

/** The tools a variable can name another copy of: `MANAGE_FFMPEG=/opt/ffmpeg`. */
export type Tool = "exiftool" | "ffmpeg" | "ffprobe";

/** The program a tool runs as: the one its variable names, else its name on PATH. */
export const programOf = (tool: Tool): string =>
  process.env[`MANAGE_${tool.toUpperCase()}`] ?? tool;
