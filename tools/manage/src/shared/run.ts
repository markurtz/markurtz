// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small helpers every job uses.
 *
 * @module
 */

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { InputError } from "./job.ts";
import { ExifTool } from "./exiftool.ts";
import { programOf } from "./program.ts";

/**
 * Paths a job was given, each checked to exist, as absolute paths.
 *
 * @throws InputError when none is given or one doesn't exist.
 */
export const existing = (given: readonly string[], what = "files or folders"): string[] => {
  if (!given.length) throw new InputError(`name the ${what}`);
  for (const w of given) if (!existsSync(w)) throw new InputError(`no such file or folder: ${w}`);
  return given.map((w) => resolve(w));
};

/** Runs work with one exiftool, stopping it after. */
export const withExifTool = async <T>(work: (tool: ExifTool) => Promise<T>): Promise<T> => {
  const tool = new ExifTool(programOf("exiftool"));
  try {
    return await work(tool);
  } finally {
    await tool.close();
  }
};

/**
 * Runs work with a scratch folder of its own, deleted after, whether the work succeeds or not:
 * web copies and film encodes can be gigabytes, which /tmp must not keep.
 */
export const withScratch = async <T>(
  prefix: string,
  work: (dir: string) => Promise<T>,
): Promise<T> => {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  try {
    return await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
