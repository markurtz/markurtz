// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's library: the folders it shows and the Google Maps Timeline exports it reads, kept in
 * the repo's .env as `MEDIA_LIBRARY` and `MEDIA_TIMELINE`, each a list of paths joined by colons.
 * The app changes those two lines and leaves every other line as it was.
 *
 * @module
 */

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import { InputError } from "../shared/job.ts";

/** The repo's .env. */
export const ENV_FILE = resolve(import.meta.dirname, "../../../../.env");

/** The library's folders and timelines. */
export interface Library {
  readonly folders: readonly string[];
  readonly timeline: readonly string[];
}

/** Each list's line in .env. */
const NAMES = { folders: "MEDIA_LIBRARY", timeline: "MEDIA_TIMELINE" } as const;

/** A path as .env may give it: `~` for the home folder. */
const expand = (path: string): string =>
  resolve(path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path);

/** A line's value, its quotes taken off. */
const valueOf = (line: string): string => {
  const raw = line.slice(line.indexOf("=") + 1).trim();
  return /^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw;
};

/** The line that sets a name, if .env has one. */
const lineOf = (lines: readonly string[], name: string): number =>
  lines.findIndex((l) => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(l));

/** The library, from .env; empty when .env is missing or doesn't name it. */
export const readLibrary = (file = ENV_FILE): Library => {
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  const list = (name: string): string[] => {
    const at = lineOf(lines, name);
    return at === -1
      ? []
      : valueOf(lines[at] as string)
          .split(":")
          .filter(Boolean)
          .map(expand);
  };
  return { folders: list(NAMES.folders), timeline: list(NAMES.timeline) };
};

/**
 * Paths, each checked: folders must be folders, timelines files.
 *
 * @throws InputError for a path that isn't there, would break its line, or is inside another.
 */
const check = (paths: readonly string[], folder: boolean): string[] =>
  [...new Set(paths.map(expand))].map((p) => {
    // mise reads .env's double-quoted values with $ and \ escapes, so those would read another path.
    if (/[:"$\\`\r\n]/.test(p))
      throw new InputError(
        `${p}: a path in the library has no colon, quote, $, backslash or line break`,
      );
    if (p === sep) throw new InputError("the whole disk can't be a library folder");
    const s = statSync(p, { throwIfNoEntry: false });
    if (!s || s.isDirectory() !== folder)
      throw new InputError(`${p}: no such ${folder ? "folder" : "file"}`);
    return p;
  });

/**
 * Writes the library into .env, each path checked: folders must be folders, timelines files. An
 * empty list takes its line out.
 *
 * @throws InputError for a path that isn't there, would break its line, or is inside another.
 */
export const writeLibrary = (library: Library, file = ENV_FILE): Library => {
  const checked = {
    folders: check(library.folders, true),
    timeline: check(library.timeline, false),
  };
  for (const f of checked.folders) {
    const outer = checked.folders.find((o) => f.startsWith(o + sep));
    // A folder inside another would be read, stacked and watched twice.
    if (outer) throw new InputError(`${f} is inside ${outer}, which the library already has`);
  }
  const text = existsSync(file) ? readFileSync(file, "utf8").replace(/\n$/, "") : "";
  const lines = text ? text.split("\n") : [];
  for (const key of ["folders", "timeline"] as const) {
    const name = NAMES[key];
    const at = lineOf(lines, name);
    const line = checked[key].length ? `${name}="${checked[key].join(":")}"` : undefined;
    if (at === -1) {
      if (line) lines.push(line);
    } else if (line) lines[at] = line;
    else lines.splice(at, 1);
  }
  writeFileSync(file, lines.length ? `${lines.join("\n")}\n` : "");
  return checked;
};
