// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's local settings: one git-ignored file in the repo, `tools/manage/.local/settings.yaml`,
 * that says which folders on this machine feed which album, and the Google Maps Timeline exports
 * places are read from.
 *
 * ```yaml
 * albums:
 *   studio/albums/antarctica:
 *     - path: /Users/mark/Pictures/Antarctica
 * timeline:
 *   - /Users/mark/Downloads/Timeline.json
 * ```
 *
 * Every file in an attached folder, and in the folders beneath it, is listed with the album;
 * which of them go up is the album's ticked list (sync/ticked.ts), not these settings. Settings
 * written before kept a select rule, skip and take lists and folders left out with each folder:
 * they still load, and are dropped at the next save.
 *
 * A folder can feed more than one album. An attached folder covers the folders beneath it, up to
 * the nearest folder of its own: a folder beneath that is attached goes where it says, and
 * nowhere its outer folder goes.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import { writeWhole } from "../../shared/yaml.ts";
import type { Route, Routes } from "../../sync/settings.ts";

/** The folder the app keeps its local state in, beside its code: never committed. */
export const LOCAL_DIR = resolve(import.meta.dirname, "../../../.local");

/** The local settings file. */
export const LOCAL_FILE = resolve(LOCAL_DIR, "settings.yaml");

/** What the app keeps on this machine beside its settings. */
export interface Kept {
  /** The staged web copies that wait for Publish, by their keys on the media host. */
  readonly staged: string;
  /** The log of the panel's saves, for each page's History. */
  readonly saves: string;
}

/**
 * Where the app keeps its staged copies and its save log: beside the settings in use, so a run
 * with settings of its own (a test's) stages there and never into the queue Publish uploads from.
 */
export const keptBeside = (settings: string): Kept => ({
  staged: join(dirname(settings), "staged"),
  saves: join(dirname(settings), "saves.jsonl"),
});

/** A folder attached to an album. */
const attachedSchema = z.strictObject({ path: z.string().min(1) });

/** A folder attached to an album. */
export type Attached = z.infer<typeof attachedSchema>;

/** The file's schema. */
export const localSchema = z.strictObject({
  /** Each album's folders, by the album's page path. */
  albums: z.record(z.string(), z.array(attachedSchema)).default({}),
  /** Google Maps Timeline exports, read for places. */
  timeline: z.array(z.string().min(1)).default([]),
  /** Place names looked up online: the GeoNames account name, and whether lookups are off. */
  places: z
    .strictObject({
      account: z
        .string()
        .trim()
        .regex(/^[\w.@-]{1,64}$/, "a GeoNames account name")
        .optional(),
      off: z.boolean().optional(),
    })
    .optional(),
});

/** The local settings. */
export type Local = z.infer<typeof localSchema>;

/** Local settings with nothing in them. */
export const EMPTY: Local = { albums: {}, timeline: [] };

/** A path as it may be typed: `~` for the home folder; resolved. */
export const expand = (path: string): string =>
  resolve(path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path);

/** Whether a path is a folder or inside it. */
export const isIn = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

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
const wholeOf = (f: Attached): Attached => ({ path: absolute(f.path) });

/**
 * Local settings, checked and tidied: paths expanded, each album's page path in its short form.
 *
 * @throws InputError naming what isn't right: a bad rule or page path, a relative path, one
 *   folder twice in an album.
 */
export const checkLocal = (value: unknown): Local => {
  // A `writeRaw` line, from when a RAW could be written, goes: none is now, whatever it says.
  const { writeRaw: _writeRaw, ...rest } = (value ?? {}) as Record<string, unknown>;
  const got = localSchema.safeParse(rest);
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
  return {
    albums,
    timeline: [...new Set(got.data.timeline.map(absolute))],
    ...(got.data.places && Object.keys(got.data.places).length ? { places: got.data.places } : {}),
  };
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
 * Every folder the app reads: those attached to an album, outermost first, a folder inside
 * another left out (it is read with it).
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
 * goes to every album that folder is attached to. A folder beneath none goes nowhere of its own.
 */
export const routesOf = (local: Local): Routes => {
  const attached = Object.entries(local.albums).flatMap(([item, own]) =>
    own.map((f) => ({ path: f.path, route: { item } })),
  );
  const marks = [...new Set(attached.map((a) => a.path))];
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
 * Where a path really is, links followed: through its nearest part that is there now. A link
 * whose target isn't there yet is followed too, so a write through it can't leave the folders.
 */
export const realOf = (path: string, hops = 0): string => {
  const at = resolve(path);
  if (existsSync(at)) return realpathSync(at);
  // The root is always there, so this ends.
  const here = join(realOf(dirname(at), hops), basename(at));
  // A loop of links stops after as many as the system follows; a write through it then fails.
  if (hops < 40 && lstatSync(here, { throwIfNoEntry: false })?.isSymbolicLink())
    return realOf(resolve(dirname(here), readlinkSync(here)), hops + 1);
  return here;
};

/**
 * A path the page asked for, if it is in a folder the app reads, as asked: where it really is
 * must be in one too, so a link in a folder can't lead out of them.
 *
 * @throws InputError for one outside them all.
 */
export const known = (local: Local, path: string): string => {
  const at = resolve(path);
  const real = realOf(at);
  if (!foldersOf(local).some((f) => isIn(real, realOf(f))))
    throw new InputError(`${at} is in no folder the media app reads`);
  // As asked, not as resolved: the library names its files by the folders as written.
  return at;
};
