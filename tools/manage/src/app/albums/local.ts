// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's local settings: one git-ignored file in the repo, `tools/manage/.local/settings.yaml`,
 * that says which folders on this machine feed which album, each with its own select rule and
 * skip list, and the Google Maps Timeline exports places are read from.
 *
 * ```yaml
 * albums:
 *   studio/albums/antarctica:
 *     - path: /Users/mark/Pictures/Antarctica
 *       select: 4+ stars
 *       skip: [IMG_0412.jpg]
 *       take: [IMG_0398.jpg]
 *       skipFolders: [RAW]
 * timeline:
 *   - /Users/mark/Downloads/Timeline.json
 * ```
 *
 * `take` names files that go whatever the rule says, ticked in by hand; `skip` wins over it.
 *
 * A folder can feed more than one album. An attached folder covers the folders beneath it, up to
 * the nearest folder of its own: a folder beneath that is attached goes where it says, and
 * nowhere its outer folder goes. `subfolders: false` keeps an attached folder to its own files,
 * and `skipFolders` leaves out folders beneath it, each by its path from the folder; the files
 * left out stay in sight as not included.
 *
 * @module
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import { andList } from "../../shared/words.ts";
import { writeWhole } from "../../shared/yaml.ts";
import { type Route, type Routes, routeSchema } from "../../sync/settings.ts";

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

/**
 * Moves a save log kept where earlier versions kept it, in the albums' history folder, to its own
 * place beside the settings, unless one is there already.
 */
export const moveOldSaves = (settings: string): void => {
  const old = join(dirname(settings), "history", "saves.jsonl");
  const now = keptBeside(settings).saves;
  if (existsSync(old) && !existsSync(now)) renameSync(old, now);
};

/** A folder attached to an album: its path and its route there, less the item. */
const attachedSchema = z.strictObject({
  path: z.string().min(1),
  ...routeSchema.omit({ item: true, off: true }).shape,
  /** Whether the folders beneath it go with it; they do unless this is false. */
  subfolders: z.boolean().optional(),
  /** Folders beneath it that don't go with it, each by its path from it (`RAW`, `Day 2/Rejects`). */
  skipFolders: z.array(z.string().min(1)).optional(),
});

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

/** A subfolder's path from its folder, tidied: no slash at either end, none doubled. */
export const subPath = (p: string): string =>
  p
    .split(/[/\\]+/)
    .filter(Boolean)
    .join("/");

/**
 * An attached folder with its path made whole, and its settings in their short form: subfolders
 * shown only when off, the folders left out only when there are any, each once.
 *
 * @throws InputError for a subfolder left out that leads out of the folder.
 */
const wholeOf = (f: Attached): Attached => {
  const { subfolders, skipFolders, ...rest } = f;
  const left = [...new Set((skipFolders ?? []).map(subPath))].filter(Boolean);
  for (const s of left)
    if (s.split("/").some((part) => part === ".." || part === "."))
      throw new InputError(`${f.path}: ${s} isn't a folder inside it`);
  return {
    ...rest,
    path: absolute(f.path),
    ...(subfolders === false ? { subfolders: false } : {}),
    ...(left.length ? { skipFolders: left.toSorted() } : {}),
  };
};

/**
 * Local settings, checked and tidied: paths expanded, each album's page path in its short form.
 *
 * @throws InputError naming what isn't right: a bad rule or page path, a relative path, one
 *   folder twice in an album.
 */
export const checkLocal = (value: unknown): Local => {
  // Settings written while the app had Local only folders list them under `loose`: they go
  // (readLocal says what became of them).
  const { loose: _loose, ...rest } = (value ?? {}) as Record<string, unknown>;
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

/** The report beside the settings of what moving or changing them couldn't keep as it was. */
export const REPORT_FILE = "moved.txt";

/**
 * What became of each folder that was Local only: where its pictures go now (with the attached
 * folder it is in), or that it goes nowhere until it is attached.
 */
export const localOnlyLines = (local: Local, loose: readonly string[]): string[] => {
  const routes = routesOf(local);
  const attached = Object.values(local.albums).flatMap((own) => own.map((f) => f.path));
  return loose.map((folder) => {
    const to = [...new Set(routes(folder).map((r) => r.item))];
    if (!to.length)
      return `${folder}: was Local only and is attached to no album; attach it to one to sync it`;
    const outer = attached
      .filter((a) => isIn(folder, a))
      .reduce((a, m) => (m.length > a.length ? m : a));
    return `${folder}: was Local only; its pictures now go to ${andList(to)} with ${outer}`;
  });
};

/**
 * Settings from when the app had Local only folders: the folders are said in the report (which
 * the Warnings show), and the settings are saved without them, so it is said once.
 */
const leaveLocalOnly = (local: Local, raw: unknown, file: string): void => {
  const was = (raw as Record<string, unknown>)["loose"];
  const loose = Array.isArray(was)
    ? was.filter((f): f is string => typeof f === "string").map(absolute)
    : [];
  const lines = localOnlyLines(local, loose);
  if (lines.length) appendFileSync(join(dirname(file), REPORT_FILE), `${lines.join("\n")}\n`);
  saveLocal(local, file);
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
    const raw: unknown = parse(text);
    const local = checkLocal(raw);
    if (typeof raw === "object" && raw !== null && "loose" in raw) leaveLocalOnly(local, raw, file);
    return local;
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
 * Whether an attached folder leaves out a folder beneath it: all of them with its subfolders off,
 * else those on its list and the folders beneath them.
 */
export const leavesOut = (
  attached: Pick<Attached, "path" | "subfolders" | "skipFolders">,
  folder: string,
): boolean => {
  if (folder === attached.path || !isIn(folder, attached.path)) return false;
  if (attached.subfolders === false) return true;
  return (attached.skipFolders ?? []).some((s) => isIn(folder, join(attached.path, s)));
};

/**
 * Where each folder goes: the nearest folder of the settings that holds it decides. Attached, it
 * goes to every album that folder is attached to, with that album's rule and skip list; a
 * subfolder the album's folder leaves out goes there taking none of its files, so they show as
 * not included. A folder beneath none goes nowhere of its own.
 */
export const routesOf = (local: Local): Routes => {
  const attached = Object.entries(local.albums).flatMap(([item, own]) =>
    own.map((f) => {
      const { path, subfolders: _subfolders, skipFolders: _skipFolders, ...route } = f;
      return { path, folder: f, route: { item, ...route } };
    }),
  );
  const marks = [...new Set(attached.map((a) => a.path))];
  return (folder: string): Route[] => {
    const nearest = marks
      .filter((m) => isIn(folder, m))
      .reduce<string | undefined>(
        (a, m) => (a === undefined || m.length > a.length ? m : a),
        undefined,
      );
    return attached
      .filter((a) => a.path === nearest)
      .map((a) =>
        leavesOut(a.folder, folder) ? Object.assign({ off: true as const }, a.route) : a.route,
      );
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
  if (!foldersOf(local).some((f) => isIn(realOf(at), realOf(f))))
    throw new InputError(`${at} is in no folder the media app reads`);
  // As asked, not as resolved: the library names its files by the folders as written.
  return at;
};
