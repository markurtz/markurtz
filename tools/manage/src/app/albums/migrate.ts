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

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";
import {
  type Attached,
  checkLocal,
  EMPTY,
  expand,
  isIn,
  type Local,
  LOCAL_FILE,
  REPORT_FILE,
  saveLocal,
} from "./local.ts";
import { writeWhole } from "../../shared/yaml.ts";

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
const oldFilesIn = (root: string, unread: string[]): string[] => {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      unread.push(
        `${dir}: can't be read (${(error as Error).message}), so nothing beneath it was looked at`,
      );
      return;
    }
    if (entries.some((e) => e.isFile() && e.name === OLD_FILE)) out.push(dir);
    for (const e of entries)
      if (e.isDirectory() && !e.name.startsWith(".")) walk(join(dir, e.name));
  };
  walk(root);
  return out;
};

/** One old folder file, as it was: where it went and what it skipped, or why it can't be read. */
const readOld = (
  dir: string,
): { to: { item: string; select?: string }[]; skip: string[] } | { error: string } => {
  try {
    const value = parse(readFileSync(join(dir, OLD_FILE), "utf8")) as unknown;
    if (value === null || value === undefined) return { to: [], skip: [] };
    const got = value as { to?: unknown; skip?: unknown };
    if (
      typeof value !== "object" ||
      (got.to !== undefined && !Array.isArray(got.to)) ||
      (got.skip !== undefined && !Array.isArray(got.skip))
    )
      return { error: "it isn't a list of `to` and `skip`" };
    const to = ((got.to ?? []) as { item?: unknown; select?: unknown }[]).map((t) =>
      typeof t?.item === "string" && (t.select === undefined || typeof t.select === "string")
        ? t.select === undefined
          ? { item: t.item }
          : { item: t.item, select: t.select }
        : undefined,
    );
    const skip = (got.skip ?? []) as unknown[];
    if (to.includes(undefined) || skip.some((x) => typeof x !== "string"))
      return { error: "an entry of `to` or `skip` isn't right" };
    return { to: to as { item: string; select?: string }[], skip: skip as string[] };
  } catch (error) {
    return { error: (error as Error).message.split("\n")[0] as string };
  }
};

/** What the move did, or why it waits. */
export type Moved =
  | {
      readonly moved: true;
      readonly local: Local;
      /** The old folder files, now read by nothing. */
      readonly oldFiles: readonly string[];
      /** Old settings it couldn't keep whole, each with what was lost and why. */
      readonly dropped: readonly string[];
      /** The file the report is kept in, beside the settings. */
      readonly report: string;
    }
  | {
      readonly moved: false;
      /** Library folders that aren't there now: the move waits for every one. */
      readonly missing: readonly string[];
    };

/** The old settings .env holds, while they wait to move: none once moved, or with none to move. */
const oldSettings = (envFile: string, file: string) => {
  if (existsSync(file) || !existsSync(envFile)) return undefined;
  const lines = readFileSync(envFile, "utf8").split("\n");
  const at = (name: string): number => lines.findIndex((l) => lineOf(name).test(l));
  const folders = at(NAMES.folders) === -1 ? [] : listOf(lines[at(NAMES.folders)] as string);
  const timeline = at(NAMES.timeline) === -1 ? [] : listOf(lines[at(NAMES.timeline)] as string);
  if (!folders.length && !timeline.length) return undefined;
  return { lines, folders, timeline };
};

/**
 * Whether the old settings still wait to move, and for which library folders that aren't here
 * (none when every one is back).
 *
 * @returns Nothing when there is nothing left to move.
 */
export const waitingMove = (
  envFile: string,
  file: string = LOCAL_FILE,
): { readonly missing: readonly string[] } | undefined => {
  const held = oldSettings(envFile, file);
  return held && { missing: held.folders.filter((f) => !existsSync(f)) };
};

/**
 * Moves the old settings into the local settings file, once: when that file doesn't exist yet
 * and .env names a library. It never sends a picture anywhere the old files didn't: each folder
 * with a `.media.yaml` that sends it somewhere is attached to each item it names, with its rule
 * and skip list, and the nearest attached folder decides, as the nearest old file did. A folder
 * whose old file names no item, or can't be read, now goes with its outer attached folder, and a
 * library folder inside no attached folder is attached to nothing: both are reported, to attach
 * to an item by hand. What can't be carried over whole is reported,
 * on the console and in a file beside the settings. While a library folder is missing (a drive
 * unplugged), nothing moves and .env is left as it is, so its files are read when it is back;
 * `without` moves the rest, and reports the folders that weren't there.
 *
 * @returns What it moved, or which folders it waits for; nothing when there was nothing to move.
 */
export const moveOldSettings = (
  envFile: string,
  file: string = LOCAL_FILE,
  opts: { readonly without?: boolean } = {},
): Moved | undefined => {
  const held = oldSettings(envFile, file);
  if (!held) return undefined;
  const { lines, timeline } = held;
  const missing = held.folders.filter((f) => !existsSync(f));
  if (missing.length && opts.without !== true) return { moved: false, missing };
  // Moving without them: their folders' old files stay unread, and the report says so.
  const folders = held.folders.filter((f) => !missing.includes(f));
  const albums: Record<string, Attached[]> = {};
  const oldFiles: string[] = [];
  const dropped = missing.map(
    (f) =>
      `${f}: wasn't plugged in, so its ${OLD_FILE} files weren't moved; attach it to an album when it is back`,
  );
  /** Folders with an old file that sends them nowhere: they stop an outer folder's items. */
  const stops: string[] = [];
  for (const root of folders)
    for (const dir of oldFilesIn(root, dropped)) {
      const old = join(dir, OLD_FILE);
      oldFiles.push(old);
      const got = readOld(dir);
      if ("error" in got) {
        dropped.push(`${old}: can't be read (${got.error})`);
        stops.push(dir);
        continue;
      }
      const { to, skip } = got;
      if (!to.length) {
        if (skip.length)
          dropped.push(`${old}: names no item, so its skip list (${skip.join(", ")}) isn't kept`);
        stops.push(dir);
      }
      // Which pictures go is each album's ticked list now, so a rule and a skip list aren't kept.
      for (const { item } of to) albums[item] = [...(albums[item] ?? []), { path: dir }];
    }
  const keep: Record<string, Attached[]> = {};
  // Each folder is checked alone, so one that can't be kept (a bad rule, or a page path that is
  // no item) leaves the rest; it then stops the outer folders' items, as a folder with no old file
  // would.
  for (const [item, own] of Object.entries(albums))
    for (const folder of own)
      try {
        // Keyed by the item's short path, so one item written two ways (a slash at an end) joins.
        for (const [path, got] of Object.entries(
          checkLocal({ ...EMPTY, albums: { [item]: [folder] } }).albums,
        ))
          keep[path] = [
            ...(keep[path] ?? []),
            ...got.filter((g) => !keep[path]?.some((k) => k.path === g.path)),
          ];
      } catch (error) {
        dropped.push(`${folder.path} for ${item}: ${(error as Error).message}`);
        stops.push(folder.path);
      }
  const attached = Object.values(keep).flatMap((own) => own.map((f) => f.path));
  // A library folder with nothing attached at or beneath it would no longer be seen at all.
  for (const alone of folders.filter((f) => !attached.some((a) => isIn(f, a) || isIn(a, f))))
    dropped.push(`${alone}: is attached to no album; attach it to one to sync it`);
  for (const inner of stops.filter(
    (f) => !attached.includes(f) && attached.some((a) => isIn(f, a)),
  ))
    dropped.push(
      `${inner}: now goes with the folder it is in; attach it to its own album to keep it apart`,
    );
  const local = checkLocal({ albums: keep, timeline });
  saveLocal(local, file);
  const report = join(dirname(file), REPORT_FILE);
  writeWhole(
    report,
    [
      `The media app moved its settings from .env and these ${OLD_FILE} files into ${file}:`,
      ...oldFiles.map((f) => `  ${f}`),
      ...(dropped.length ? ["Not kept whole:", ...dropped.map((d) => `  ${d}`)] : []),
      "",
    ].join("\n"),
  );
  writeWhole(
    envFile,
    lines
      .filter((l) => !lineOf(NAMES.folders).test(l) && !lineOf(NAMES.timeline).test(l))
      .join("\n"),
  );
  return { moved: true, local, oldFiles, dropped, report };
};
