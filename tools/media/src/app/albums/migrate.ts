// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one-time move to the local settings file. Before it, the app kept its folders and Timeline
 * exports in the repo's .env (`MEDIA_LIBRARY`, `MEDIA_TIMELINE`, paths joined by colons) and each
 * folder's items in a `.media.yaml` inside it. On the first launch with no local settings file,
 * this reads both once into the new file, then takes the two lines out of .env. The `.media.yaml`
 * files stay where they are, read by nothing: it lists them, to delete by hand.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import {
  type Attached,
  checkLocal,
  EMPTY,
  expand,
  isIn,
  type Local,
  LOCAL_FILE,
  saveLocal,
} from "./local.ts";

/** The repo's .env, where the old folder lines were. */
export const ENV_FILE = resolve(import.meta.dirname, "../../../../../.env");

/** The old per-folder file. */
export const OLD_FILE = ".media.yaml";

/** The old lines in .env. */
const NAMES = { folders: "MEDIA_LIBRARY", timeline: "MEDIA_TIMELINE" } as const;

/** The line that sets a name, as a pattern. */
const lineOf = (name: string): RegExp => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`);

/** A line's value, its quotes taken off, split on colons. */
const listOf = (line: string): string[] => {
  const raw = line.slice(line.indexOf("=") + 1).trim();
  const value = /^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw;
  return value.split(":").filter(Boolean).map(expand);
};

/** Every `.media.yaml` in a folder or beneath it, not looking inside hidden folders. */
const oldFilesIn = (root: string): string[] => {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.some((e) => e.isFile() && e.name === OLD_FILE)) out.push(dir);
    for (const e of entries)
      if (e.isDirectory() && !e.name.startsWith(".")) walk(join(dir, e.name));
  };
  walk(root);
  return out;
};

/** One old folder file, as it was: where it went and what it skipped; nothing for one unreadable. */
const readOld = (dir: string): { to: { item: string; select?: string }[]; skip: string[] } => {
  try {
    const value = parse(readFileSync(join(dir, OLD_FILE), "utf8")) as {
      to?: { item?: unknown; select?: unknown }[];
      skip?: unknown[];
    } | null;
    const to = (Array.isArray(value?.to) ? value.to : [])
      .filter((t) => typeof t?.item === "string")
      .map((t) =>
        typeof t.select === "string"
          ? { item: t.item as string, select: t.select }
          : { item: t.item as string },
      );
    const skip = (Array.isArray(value?.skip) ? value.skip : []).filter(
      (s): s is string => typeof s === "string",
    );
    return { to, skip };
  } catch {
    return { to: [], skip: [] };
  }
};

/** What the move did. */
export interface Moved {
  readonly local: Local;
  /** The old folder files, now read by nothing. */
  readonly oldFiles: readonly string[];
  /** Old settings it couldn't keep, each with why. */
  readonly dropped: readonly string[];
}

/**
 * Moves the old settings into the local settings file, once: when that file doesn't exist yet
 * and .env names a library. Every folder with a `.media.yaml` that sends it somewhere is attached
 * to each item it names, with its rule and skip list; each library folder attached to nothing
 * (nor holding a folder that is) becomes Local only.
 *
 * @returns What it moved; nothing when there was nothing to move.
 */
export const moveOldSettings = (envFile: string, file: string = LOCAL_FILE): Moved | undefined => {
  if (existsSync(file) || !existsSync(envFile)) return undefined;
  const lines = readFileSync(envFile, "utf8").split("\n");
  const at = (name: string): number => lines.findIndex((l) => lineOf(name).test(l));
  const folders = at(NAMES.folders) === -1 ? [] : listOf(lines[at(NAMES.folders)] as string);
  const timeline = at(NAMES.timeline) === -1 ? [] : listOf(lines[at(NAMES.timeline)] as string);
  if (!folders.length && !timeline.length) return undefined;
  const albums: Record<string, Attached[]> = {};
  const oldFiles: string[] = [];
  for (const root of folders)
    for (const dir of oldFilesIn(root)) {
      oldFiles.push(join(dir, OLD_FILE));
      const { to, skip } = readOld(dir);
      for (const { item, ...t } of to)
        albums[item] = [...(albums[item] ?? []), { path: dir, ...t, skip }];
    }
  const dropped: string[] = [];
  const keep: Record<string, Attached[]> = {};
  // Each album is checked alone, so one that can't be kept (a page path that is no item, two
  // folders one inside the other) leaves the rest.
  for (const [item, own] of Object.entries(albums))
    try {
      const checked = checkLocal({ ...EMPTY, albums: { [item]: own } });
      Object.assign(keep, checked.albums);
    } catch (error) {
      dropped.push(`${item}: ${(error as Error).message}`);
    }
  const attached = Object.values(keep).flatMap((own) => own.map((f) => f.path));
  const loose = folders.filter((f) => !attached.some((a) => isIn(f, a)));
  const local = checkLocal({ albums: keep, loose, timeline });
  saveLocal(local, file);
  writeFileSync(
    envFile,
    lines
      .filter((l) => !lineOf(NAMES.folders).test(l) && !lineOf(NAMES.timeline).test(l))
      .join("\n"),
  );
  return { local, oldFiles, dropped };
};
