// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How the Site manager runs git and gh: each program by name with its arguments as a list, never a
 * shell string, in the repository's folder, with what it prints and how it ended. Changes, History
 * and Publish take a {@link Runner}, so their tests run them against a scratch repository and a
 * stand-in gh, never GitHub.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

/** How a program ended: its exit code (127 when it couldn't start) and what it printed. */
export interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** The programs the Site manager runs. */
export type Program = "git" | "gh";

/** Runs git or gh with these arguments, given what to read on its input and more environment. */
export type Runner = (
  program: Program,
  args: readonly string[],
  options?: { readonly input?: string; readonly env?: Readonly<Record<string, string>> },
) => Promise<Ran>;

/** A run that failed: the program, its first arguments and what it said. */
export class RunError extends Error {}

/** Runs the programs in a folder, the repository's. */
export const runnerIn =
  (cwd: string): Runner =>
  (program, args, options = {}) =>
    new Promise((resolve) => {
      const child = execFile(
        program,
        [...args],
        {
          cwd,
          env: { ...process.env, ...options.env },
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        },
        (error, out, err) => {
          if (!error) return resolve({ code: 0, out, err });
          const code = typeof error.code === "number" ? error.code : 127;
          // A folder that isn't there fails the start the way a missing program does: said apart.
          if (code === 127 && !existsSync(cwd))
            return resolve({ code: 126, out, err: `the folder ${cwd} isn't there` });
          resolve({ code, out, err: err || error.message });
        },
      );
      // A program that exits before it reads its input closes the pipe: its exit code says why.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(options.input ?? "");
    });

/**
 * What a run printed, or a RunError saying how it failed.
 *
 * @throws RunError when it ends with any code but 0.
 */
export const must = async (
  run: Runner,
  program: Program,
  args: readonly string[],
  options?: Parameters<Runner>[2],
): Promise<string> => {
  const ran = await run(program, args, options);
  if (ran.code !== 0)
    throw new RunError(
      ran.code === 127 && /ENOENT|not found/.test(ran.err)
        ? `${program} isn't installed here`
        : `${program} ${args.slice(0, 2).join(" ")} failed: ${ran.err.trim().split("\n")[0] ?? ""}`,
    );
  return ran.out;
};
