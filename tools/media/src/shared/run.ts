// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small helpers every command's run uses.
 *
 * @module
 */

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { UsageError } from "./args.ts";
import { ExifTool } from "./exiftool.ts";

/** The flags' values a command reads. */
export type Flags = Readonly<Record<string, string | boolean | string[] | undefined>>;

/** A flag's text value. */
export const text = (flags: Flags, name: string): string | undefined =>
  typeof flags[name] === "string" ? flags[name] : undefined;

/** A repeatable flag's values. */
export const texts = (flags: Flags, name: string): string[] =>
  Array.isArray(flags[name]) ? flags[name] : [];

/** Paths the command was given, each checked to exist. */
export const paths = (
  words: readonly string[],
  hint: string,
  what = "files or folders",
): string[] => {
  if (!words.length) throw new UsageError(`name the ${what}`, hint);
  for (const w of words)
    if (!existsSync(w)) throw new UsageError(`no such file or folder: ${w}`, hint);
  return words.map((w) => resolve(w));
};

/** Runs work with one exiftool, stopping it after. */
export const withExifTool = async <T>(work: (tool: ExifTool) => Promise<T>): Promise<T> => {
  const tool = new ExifTool(process.env["MEDIA_EXIFTOOL"] ?? "exiftool");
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
