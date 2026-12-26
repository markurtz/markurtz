// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Scratch folders for tests. Each is noted as it is made, and `temp-guard.ts` removes every one
// when its test file ends: after the file and not after each test, since set-up code that runs
// once a file makes folders its tests share.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const made: string[] = [];

/**
 * A new, empty scratch folder, removed when the test file ends.
 *
 * @param prefix What its name starts with, so a folder left by a stopped run says whose it was.
 * @param within The folder it is made in; the machine's temp folder by default.
 */
export const tempFolder = (prefix: string, within = tmpdir()): string => {
  const dir = mkdtempSync(join(within, prefix));
  made.push(dir);
  return dir;
};

/** Removes every scratch folder made so far. */
export const removeTempFolders = (): void => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
};
