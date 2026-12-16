// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small helpers every command's run uses.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
