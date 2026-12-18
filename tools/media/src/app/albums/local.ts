// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's local settings: one git-ignored file in the repo, `tools/media/.local/settings.yaml`,
 * that says which folders on this machine feed which album, each with its own select rule and
 * skip list, the folders attached to no album yet (Local only), and the Google Maps Timeline
 * exports places are read from.
 *
 * ```yaml
 * albums:
 *   studio/albums/antarctica:
 *     - path: /Users/mark/Pictures/Antarctica
 *       select: 4+ stars
 *       skip: [IMG_0412.jpg]
 * loose:
 *   - /Users/mark/Pictures/Unsorted
 * timeline:
 *   - /Users/mark/Downloads/Timeline.json
 * ```
 *
 * A folder can feed more than one album. An attached folder covers the folders beneath it, up to
 * the nearest folder of its own: a folder beneath that is attached or Local only goes where it
 * says, and nowhere its outer folder goes.
 *
 * @module
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import { type Route, type Routes, routeSchema } from "../../sync/settings.ts";

/** The folder the app keeps its local state in, beside its code: never committed. */
export const LOCAL_DIR = resolve(import.meta.dirname, "../../../.local");

/** The local settings file. */
export const LOCAL_FILE = resolve(LOCAL_DIR, "settings.yaml");

/** A folder attached to an album: its path and its route there, less the item. */
const attachedSchema = z.strictObject({
  path: z.string().min(1),
  ...routeSchema.omit({ item: true }).shape,
});

/** A folder attached to an album. */
export type Attached = z.infer<typeof attachedSchema>;

/** The file's schema. */
export const localSchema = z.strictObject({
  /** Each album's folders, by the album's page path. */
  albums: z.record(z.string(), z.array(attachedSchema)).default({}),
  /** Folders attached to no album: each is its own Local only album. */
  loose: z.array(z.string().min(1)).default([]),
  /** Google Maps Timeline exports, read for places. */
  timeline: z.array(z.string().min(1)).default([]),
});

/** The local settings. */
export type Local = z.infer<typeof localSchema>;

/** Local settings with nothing in them. */
export const EMPTY: Local = { albums: {}, loose: [], timeline: [] };

/** A path as it may be typed: `~` for the home folder; resolved. */
export const expand = (path: string): string =>
  resolve(path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path);

/** Whether a path is a folder or inside it. */
export const isIn = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/**
 * Writes a file whole or not at all: to a new file beside it, then moved over it, so a crash
 * mid-write never leaves one cut off.
 */
export const writeWhole = (file: string, data: string | Uint8Array): void => {
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.${randomBytes(4).toString("hex")}.part`;
  writeFileSync(part, data);
  renameSync(part, file);
};

/** The issues of a failed check, in one line. */
const issues = (error: z.ZodError): string =>
  error.issues.map((i) => `${i.path.join(".") || "the file"}: ${i.message}`).join("; ");

/** A path from / or ~, expanded. */
const absolute = (p: string): string => {
  if (!isAbsolute(p) && !p.startsWith("~"))
    throw new InputError(`${p}: give the whole path, from / or ~`);
  return expand(p);
};

/** An attached folder with its path made whole. */
const wholeOf = <T extends { readonly path: string }>(f: T): T => ({
  ...f,
  path: absolute(f.path),
});

/**
 * Local settings, checked and tidied: paths expanded, each album's page path in its short form.
 *
 * @throws InputError naming what isn't right: a bad rule or page path, a relative path, one
 *   folder twice in an album, a loose folder that is attached.
 */
export const checkLocal = (value: unknown): Local => {
  const got = localSchema.safeParse(value ?? {});
  if (!got.success) throw new InputError(issues(got.error));
  const albums: Record<string, Attached[]> = {};
  for (const [album, folders] of Object.entries(got.data.albums)) {
    const path = itemOf(album).path;
    if (albums[path]) throw new InputError(`${path} is listed twice`);
    const own = folders.map(wholeOf);
    const seen = new Set<string>();
    for (const f of own) {
      if (seen.has(f.path)) throw new InputError(`${f.path} is attached to ${path} twice`);
      seen.add(f.path);
    }
    if (own.length) albums[path] = own;
  }
  const attached = new Set(Object.values(albums).flatMap((own) => own.map((f) => f.path)));
  const loose = [...new Set(got.data.loose.map(absolute))];
  for (const f of loose)
    if (attached.has(f))
      throw new InputError(`${f} is attached to an album, so it can't be Local only too`);
  return { albums, loose, timeline: [...new Set(got.data.timeline.map(absolute))] };
};

/**
 * The local settings; empty when there is no file yet.
 *
 * @throws InputError when the file isn't right, naming it.
 */
export const readLocal = (file: string = LOCAL_FILE): Local => {
  if (!existsSync(file)) return EMPTY;
  try {
    const text = readFileSync(file, "utf8");
    if (!text.trim()) throw new Error("the file is empty: put back a saved copy, or delete it");
    return checkLocal(parse(text));
  } catch (error) {
    throw new InputError(`${file}: ${(error as Error).message}`);
  }
};

/** A stamp of the file as it is now, so a write can refuse one that changed since it was read. */
export const stampOf = (file: string = LOCAL_FILE): string =>
  existsSync(file)
    ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16)
    : "none";

/** Every path the settings name, with whether each must be a folder. */
const pathsOf = (local: Local): [string, boolean][] => [
  ...Object.values(local.albums).flatMap((own) =>
    own.map((f): [string, boolean] => [f.path, true]),
  ),
  ...local.loose.map((f): [string, boolean] => [f, true]),
  ...local.timeline.map((f): [string, boolean] => [f, false]),
];

/**
 * Writes the local settings, checked. A path that wasn't in the file before must be there now: a
 * folder a folder, a Timeline export a file. One already listed may be offline (a drive unplugged).
 *
 * @param stamp The stamp the change was made from; a file changed since is refused.
 * @throws InputError for settings that aren't right, a new path that isn't there, or a stale stamp.
 */
export const writeLocal = (value: unknown, stamp?: string, file: string = LOCAL_FILE): Local => {
  const local = checkLocal(value);
  if (stamp !== undefined && stamp !== stampOf(file))
    throw new InputError("the local settings changed since they were read: look again");
  const had = new Set(pathsOf(readLocal(file)).map(([p, folder]) => `${folder} ${p}`));
  for (const [path, folder] of pathsOf(local)) {
    if (had.has(`${folder} ${path}`)) continue;
    if (/[\r\n]/.test(path)) throw new InputError(`${path}: a path has no line break`);
    if (path === sep) throw new InputError("the whole disk can't be a folder of the library");
    const s = statSync(path, { throwIfNoEntry: false });
    if (!s || s.isDirectory() !== folder)
      throw new InputError(`${path}: no such ${folder ? "folder" : "file"}`);
  }
  saveLocal(local, file);
  return local;
};

/** Writes settings already checked, as they are. */
export const saveLocal = (local: Local, file: string = LOCAL_FILE): void => {
  writeWhole(
    file,
    `# The media app's local settings: which folders feed which album. Never committed.\n${stringify(local)}`,
  );
};

/**
 * Every folder the app reads: those attached to an album and the Local only ones, outermost
 * first, a folder inside another left out (it is read with it).
 */
export const foldersOf = (local: Local): string[] => {
  const all = [
    ...new Set(
      pathsOf(local)
        .filter(([, f]) => f)
        .map(([p]) => p),
    ),
  ].toSorted((a, b) => a.length - b.length || a.localeCompare(b));
  const out: string[] = [];
  for (const f of all) if (!out.some((o) => isIn(f, o))) out.push(f);
  return out.toSorted();
};

/**
 * Where each folder goes: the nearest folder of the settings that holds it decides. Attached, it
 * goes to every album that folder is attached to, with that album's rule and skip list; Local
 * only, it goes nowhere of its own. A folder beneath none goes nowhere of its own.
 */
export const routesOf = (local: Local): Routes => {
  const attached = Object.entries(local.albums).flatMap(([item, own]) =>
    own.map(({ path, ...route }) => ({ path, route: { item, ...route } })),
  );
  const marks = [...new Set([...attached.map((a) => a.path), ...local.loose])];
  return (folder: string): Route[] => {
    const nearest = marks
      .filter((m) => isIn(folder, m))
      .reduce<string | undefined>(
        (a, m) => (a === undefined || m.length > a.length ? m : a),
        undefined,
      );
    return attached.filter((a) => a.path === nearest).map((a) => a.route);
  };
};

/**
 * A path the page asked for, if it is in a folder the app reads.
 *
 * @throws InputError for one outside them all.
 */
export const known = (local: Local, path: string): string => {
  const at = resolve(path);
  if (!foldersOf(local).some((f) => isIn(at, f)))
    throw new InputError(`${at} is in no folder the media app reads`);
  return at;
};
