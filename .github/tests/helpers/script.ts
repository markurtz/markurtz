// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A workflow script loaded the way `node .github/scripts/<name>` loads it: the script sees its
// own path and its arguments on the command line, so the line that starts its command runs.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { onTestFinished, vi } from "vitest";
import { captureConsole } from "@markurtz/testing/console";

/**
 * Runs a script's command line in this process.
 *
 * @param script The script's file name in .github/scripts/.
 * @param args Its arguments.
 * @returns What it printed and the exit code it set. The command line and the exit code from
 *   before are put back when the test ends.
 */
export const asCommand = async (
  script: string,
  args: readonly string[] = [],
): Promise<{ log: string[]; error: string[]; code: typeof process.exitCode }> => {
  const before = { argv: process.argv, code: process.exitCode };
  const file = resolve(".github/scripts", script);
  process.argv = [process.execPath, file, ...args];
  process.exitCode = undefined;
  onTestFinished(() => {
    process.argv = before.argv;
    process.exitCode = before.code;
  });
  const printed = captureConsole();
  vi.resetModules();
  await import(/* @vite-ignore */ pathToFileURL(file).href);
  return { log: printed.log, error: printed.error, code: process.exitCode };
};
