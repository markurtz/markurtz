// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Changes: everything in the content folder changed on this machine that differs from what's
 * live, by page and field. Live is the site's main branch as this repository last fetched it
 * (`origin/main`): a content change merged there goes live in minutes.
 *
 * A file counts as changed here when it differs from where this checkout and main last met (their
 * merge base), so a page that another pull request changed on main since is left as main has it,
 * never put back. A file changed both here and on main is a clash, which Publish refuses until
 * this checkout is brought up to date; main's version of a file this machine published itself
 * doesn't count as a change on main. Each side is compared by content, whatever branch is checked
 * out and whatever git's index holds.
 *
 * Undo puts one field back as live has it, keeping every other line as written; Undo for a file
 * puts the whole file back byte for byte (or takes away a file live doesn't have). Each is refused
 * when the file changed since the list was read, by its stamp.
 *
 * @module
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
} from "node:fs";
import { dirname, join, posix, sep } from "node:path";
import { parse } from "yaml";
import { addressOf, kindAt } from "@markurtz/content/kinds";
import { SITE_NAME } from "@markurtz/content/site";
import { pathOfFolder, RECORD_NAME } from "@markurtz/media-contract/records";
import { InputError } from "../shared/job.ts";
import { pageFolders, shownAt, StaleError, stampOf, writePage } from "./document.ts";
import { must, type Runner } from "./git.ts";
import { fieldName, rowNames } from "./names.ts";
import { gearSaid, type GearSaid, recordSaid, type Said, siteSaid } from "./said.ts";

/** What live is: the site's main branch, as last fetched. */
export const LIVE = "origin/main";

/** One field of a page that differs from live: its key's path in page.yaml, and how. */
export interface FieldChange {
  /** The key: `["title"]`, `["facts", "venue"]` or `["body"]`. */
  readonly path: readonly string[];
  /** Its name as the forms say it: Title, Venue, or the body rows' kinds, such as Text. */
  readonly name: string;
  readonly how: "added" | "changed" | "removed";
  /** For the body: how many of its rows were added, changed and removed. */
  readonly rows?: { readonly added: number; readonly changed: number; readonly removed: number };
  /** The value as live has it and as it is here, when it reads in a few words. */
  readonly was?: string;
  readonly now?: string;
  /** For the body: the gear its groups gained or lost, when that is all that changed. */
  readonly gear?: readonly GearSaid[];
}

/** One file that differs from live. */
export interface FileChange {
  /** Its path in the content folder. */
  readonly file: string;
  readonly how: "added" | "changed" | "removed";
  /** Its stamp as it is here, to undo over only this version; none for a removed file. */
  readonly stamp?: string;
  /** A page.yaml's fields that differ, when both sides read. */
  readonly fields?: readonly FieldChange[];
  /** Changed on main too since this checkout last met it: Publish waits for an update. */
  readonly clash?: true;
  /** A media record's or the settings' changes, said as what they are rather than as a file. */
  readonly said?: readonly Said[];
}

/** One page's changes, or the settings' (no folder). */
export interface PageChanges {
  /** The page's folder (`` for Home), or undefined for files that belong to no page (site.yaml). */
  readonly folder: string | undefined;
  /** Where the site shows it, when it is a page. */
  readonly address?: string;
  /** Its title as it is here, or as live had it for a page taken away. */
  readonly title: string;
  readonly files: readonly FileChange[];
}

/** What Changes needs: the repository's runner, its root, and the content folder. */
export interface ChangesContext {
  readonly run: Runner;
  /** The content folder, on this machine. */
  readonly content: string;
  /** The content folder from the repository's root: `apps/web/src/content`. */
  readonly prefix: string;
  /** The versions (blobs) of a file, by its path from the root, this machine has published. */
  readonly ours?: (path: string) => ReadonlySet<string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether two values read the same. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The rows each side has that the other doesn't, by the longest run of rows the two share in order. */
const unshared = (
  was: readonly unknown[],
  now: readonly unknown[],
): { gone: unknown[]; come: unknown[] } => {
  const a = was.map((r) => JSON.stringify(r));
  const b = now.map((r) => JSON.stringify(r));
  const most = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  const at = (i: number, j: number): number => (most[i] as Uint32Array)[j] as number;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (most[i] as Uint32Array)[j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const gone: unknown[] = [];
  const come: unknown[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length)
    if (i < a.length && j < b.length && a[i] === b[j]) [i, j] = [i + 1, j + 1];
    else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) gone.push(was[i++]);
    else come.push(now[j++]);
  return { gone, come };
};

/** How a body's rows differ, by the longest run of rows the two share in order. */
export const rowsDiffer = (
  was: readonly unknown[],
  now: readonly unknown[],
): { added: number; changed: number; removed: number } => {
  const { gone, come } = unshared(was, now);
  const changed = Math.min(gone.length, come.length);
  return { added: come.length - changed, changed, removed: gone.length - changed };
};

/** How long a value said beside its field may be before it is cut. */
const SHOWN_MAX = 60;

/** A plain value as text: words, a number, or a yes or no. */
const plainText = (x: unknown): string | undefined =>
  typeof x === "string"
    ? x
    : typeof x === "number" || typeof x === "boolean"
      ? String(x)
      : undefined;

/** A value in a few words, when it is text, a number, a yes or no, or a short list of them. */
export const shortValue = (v: unknown): string | undefined => {
  const one = plainText;
  const said = Array.isArray(v)
    ? v.every((x) => one(x) !== undefined)
      ? v.map(one).join(", ")
      : undefined
    : one(v);
  if (said === undefined || said === "") return undefined;
  const flat = said.replace(/\s+/g, " ").trim();
  return flat.length <= SHOWN_MAX ? flat : `${flat.slice(0, SHOWN_MAX - 1).trimEnd()}…`;
};

/** A field's values on both sides, as {@link FieldChange} carries them. */
const valuesOf = (x: unknown, y: unknown): { was?: string; now?: string } => {
  const [was, now] = [shortValue(x), shortValue(y)];
  return { ...(was === undefined ? {} : { was }), ...(now === undefined ? {} : { now }) };
};

/** How a value moved from one side to the other. */
const howMoved = (x: unknown, y: unknown): FieldChange["how"] =>
  x === undefined ? "added" : y === undefined ? "removed" : "changed";

/**
 * The fields of a page document that differ: each shared key, each fact, and the body.
 *
 * @param kind The page's kind, for its fields' names in its forms.
 */
export const fieldsDiffer = (was: unknown, now: unknown, kind?: string): FieldChange[] => {
  const a = isRecord(was) ? was : {};
  const b = isRecord(now) ? now : {};
  const out: FieldChange[] = [];
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (same(a[key], b[key])) continue;
    if (key === "facts" && (isRecord(a[key]) || isRecord(b[key]))) {
      const fa = isRecord(a[key]) ? a[key] : {};
      const fb = isRecord(b[key]) ? b[key] : {};
      for (const fact of new Set([...Object.keys(fb), ...Object.keys(fa)]))
        if (!same(fa[fact], fb[fact]))
          out.push({
            path: [key, fact],
            name: fieldName(kind, [key, fact]),
            how: howMoved(fa[fact], fb[fact]),
            ...valuesOf(fa[fact], fb[fact]),
          });
    } else if (key === "body") {
      const [ra, rb] = [Array.isArray(a[key]) ? a[key] : [], Array.isArray(b[key]) ? b[key] : []];
      const rows = rowsDiffer(ra, rb);
      const { gone, come } = unshared(ra, rb);
      const names = rowNames([...come, ...gone]);
      out.push({
        path: [key],
        name: names.length ? names.join(", ") : fieldName(kind, [key]),
        how: howMoved(a[key], b[key]),
        rows,
      });
    } else
      out.push({
        path: [key],
        name: fieldName(kind, [key]),
        how: howMoved(a[key], b[key]),
        ...valuesOf(a[key], b[key]),
      });
  }
  return out;
};

/** A YAML text read, or undefined when it doesn't parse. */
const readYaml = (text: string | undefined): unknown => {
  if (text === undefined) return undefined;
  try {
    return parse(text);
  } catch {
    return undefined;
  }
};

/** A file as live has it, or undefined when live has none. */
export const liveText = async (ctx: ChangesContext, file: string): Promise<string | undefined> => {
  const ran = await ctx.run("git", ["show", `${LIVE}:${posix.join(ctx.prefix, file)}`]);
  return ran.code === 0 ? ran.out : undefined;
};

/** Home's own files, beside the settings at the content folder's top. */
const HOME_FILES = new Set(["page.yaml", RECORD_NAME]);

/**
 * The page folder a content file belongs to: the nearest folder above it holding a page, and
 * Home only its own files. Any other file (the settings, the content guide) is no page's.
 */
const folderOfFile = (file: string, folders: ReadonlySet<string>, gone: ReadonlySet<string>) => {
  if (!file.includes("/")) return HOME_FILES.has(file) ? "" : undefined;
  for (let at = posix.dirname(file); at !== "."; at = posix.dirname(at))
    if (folders.has(at) || gone.has(at)) return at;
  return undefined;
};

/** A page document's title, or its folder. */
const titleOf = (doc: unknown, folder: string): string =>
  isRecord(doc) && typeof doc["title"] === "string" ? doc["title"] : folder || "Home";

/** A commit's files under the content folder, each with its blob. */
const treeOf = async (ctx: ChangesContext, rev: string): Promise<Map<string, string>> => {
  const out = await must(ctx.run, "git", ["ls-tree", "-r", "-z", rev, "--", ctx.prefix]);
  return new Map(
    out
      .split("\0")
      .filter(Boolean)
      .map((line) => {
        const [meta, path] = line.split("\t") as [string, string];
        return [path, meta.split(" ")[2] as string];
      }),
  );
};

/** The content folder's files here, tracked or new (ignored ones left out), each with its blob. */
const filesHere = async (ctx: ChangesContext): Promise<Map<string, string>> => {
  const listed = await must(ctx.run, "git", [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    ctx.prefix,
  ]);
  const root = ctx.content.slice(0, ctx.content.length - ctx.prefix.length);
  const paths = [...new Set(listed.split("\0").filter(Boolean))].filter((p) =>
    existsSync(join(root, p)),
  );
  if (paths.length === 0) return new Map();
  const blobs = await must(ctx.run, "git", ["hash-object", "--stdin-paths"], {
    input: `${paths.join("\n")}\n`,
  });
  const found = blobs.split("\n").filter(Boolean);
  return new Map(paths.map((p, i) => [p, found[i] as string]));
};

/** The content folder's files changed here that differ from live, each with how. */
const filesDiffer = async (
  ctx: ChangesContext,
): Promise<Map<string, { how: FileChange["how"]; clash: boolean }>> => {
  await must(ctx.run, "git", ["rev-parse", "--verify", "--quiet", `${LIVE}^{commit}`]).catch(() => {
    throw new InputError(`this repository has no ${LIVE} yet: fetch it, then look again`);
  });
  // Where this checkout and main last met; main itself when they never did.
  const met = await ctx.run("git", ["merge-base", "HEAD", LIVE]);
  const [live, was, here] = await Promise.all([
    treeOf(ctx, LIVE),
    met.code === 0 ? treeOf(ctx, met.out.trim()) : treeOf(ctx, LIVE),
    filesHere(ctx),
  ]);
  const found = new Map<string, { how: FileChange["how"]; clash: boolean }>();
  for (const path of new Set([...live.keys(), ...was.keys(), ...here.keys()])) {
    const [h, m, b] = [here.get(path), live.get(path), was.get(path)];
    // The same as live, or not changed here: nothing to publish.
    if (h === m || h === b) continue;
    const mainMoved = m !== b && !(m !== undefined && ctx.ours?.(path).has(m));
    found.set(path.slice(ctx.prefix.length + 1), {
      how: m === undefined ? "added" : h === undefined ? "removed" : "changed",
      clash: mainMoved,
    });
  }
  return found;
};

/** Everything that differs from live, by page, Home first, then by folder; the settings last. */
export const changesOf = async (ctx: ChangesContext): Promise<PageChanges[]> => {
  const found = await filesDiffer(ctx);
  const folders = new Set(pageFolders(ctx.content));
  // A page taken away still has its folder in live: its page.yaml names it.
  const gone = new Set(
    [...found]
      .filter(([f, { how }]) => how === "removed" && posix.basename(f) === "page.yaml")
      .map(([f]) => {
        const d = posix.dirname(f);
        return d === "." ? "" : d;
      }),
  );
  const pages = new Map<string | undefined, FileChange[]>();
  const docs = new Map<string, unknown>();
  for (const [file, { how, clash }] of [...found].toSorted(([a], [b]) => a.localeCompare(b))) {
    const here = join(ctx.content, file);
    const text = how === "removed" || !existsSync(here) ? undefined : readFileSync(here, "utf8");
    const change: FileChange = {
      file,
      how,
      ...(text === undefined ? {} : { stamp: stampOf(text) }),
      ...(clash ? { clash: true as const } : {}),
    };
    const folder = folderOfFile(file, folders, gone);
    if (posix.basename(file) === "page.yaml" && folder !== undefined) {
      // oxlint-disable-next-line no-await-in-loop -- one git show per changed page, in turn
      const was = how === "added" ? undefined : await liveText(ctx, file);
      docs.set(folder, readYaml(text) ?? readYaml(was));
      const doc = readYaml(text) ?? readYaml(was);
      const facts = isRecord(doc) && isRecord(doc["facts"]) ? doc["facts"] : {};
      const kind = kindAt(folder, facts)?.name;
      const differ =
        how === "changed" ? fieldsDiffer(readYaml(was), readYaml(text), kind) : undefined;
      // Gear named or dropped, as Toolkit takes a lens a picture names, says which.
      const gear = differ?.some((f) => f.path[0] === "body")
        ? gearSaid(readYaml(was), readYaml(text))
        : undefined;
      const fields = gear
        ? differ?.map((f) => (f.path[0] === "body" ? { ...f, gear } : f))
        : differ;
      pages.set(folder, [...(pages.get(folder) ?? []), fields ? { ...change, fields } : change]);
    } else if (posix.basename(file) === RECORD_NAME || file === SITE_NAME) {
      // oxlint-disable-next-line no-await-in-loop -- one git show per changed record, in turn
      const was = how === "added" ? undefined : await liveText(ctx, file);
      const said = (file === SITE_NAME ? siteSaid : recordSaid)(readYaml(was), readYaml(text));
      pages.set(folder, [...(pages.get(folder) ?? []), said.length ? { ...change, said } : change]);
    } else pages.set(folder, [...(pages.get(folder) ?? []), change]);
  }
  return [...pages]
    .map(([folder, files]): PageChanges =>
      folder === undefined
        ? { folder, title: "Settings", files }
        : {
            folder,
            address: shownAt(folder),
            title: titleOf(
              docs.get(folder) ?? readYaml(readIf(join(ctx.content, folder, "page.yaml"))),
              folder,
            ),
            files,
          },
    )
    .toSorted((a, b) =>
      a.folder === undefined ? 1 : b.folder === undefined ? -1 : a.folder.localeCompare(b.folder),
    );
};

/** A file's text, if it is there. */
const readIf = (file: string): string | undefined =>
  existsSync(file) ? readFileSync(file, "utf8") : undefined;

/** Refuses when a file is no longer the version the list was read at. */
const checkStamp = (ctx: ChangesContext, file: string, stamp: string | undefined): void => {
  const text = readIf(join(ctx.content, file));
  const now = text === undefined ? undefined : stampOf(text);
  if (now !== stamp) throw new StaleError(`${file} changed since Changes was read`);
};

/** Whether a path in the content folder stays inside it: no climbing out, no hidden part. */
const inside = (file: string): boolean =>
  file !== "" && file.split("/").every((p) => p !== "" && p !== ".." && !p.startsWith("."));

/**
 * Whether a path from the content folder stays in it on disk too: its nearest folder that is
 * there, links followed, is the content folder or under it. A link to a folder elsewhere fails.
 */
const insideOnDisk = (content: string, file: string): boolean => {
  const root = realpathSync(content);
  let at = join(content, posix.dirname(file));
  while (!existsSync(at)) at = dirname(at);
  const real = realpathSync(at);
  return real === root || real.startsWith(root + sep);
};

/** Refuses a path that isn't in the content folder, by its words or on disk. */
const checkInside = (content: string, file: string, why: string): void => {
  if (!inside(file) || !insideOnDisk(content, file)) throw new InputError(why);
};

/**
 * Puts one field of a page back as live has it.
 *
 * @throws StaleError when the file changed since `stamp`; InputError when live has no such page.
 */
export const undoField = async (
  ctx: ChangesContext,
  file: string,
  stamp: string,
  path: readonly string[],
): Promise<void> => {
  if (posix.basename(file) !== "page.yaml")
    throw new InputError(`${file} isn't a page's page.yaml`);
  checkInside(ctx.content, file, `${file} isn't a page's page.yaml`);
  checkStamp(ctx, file, stamp);
  const live = readYaml(await liveText(ctx, file));
  if (!isRecord(live)) throw new InputError(`live has no ${file} to take a field from`);
  let value: unknown = live;
  for (const key of path) value = isRecord(value) ? value[key] : undefined;
  const folder = posix.dirname(file) === "." ? "" : posix.dirname(file);
  writePage(ctx.content, addressOf(folder), stamp, [{ path, value }]);
};

/** Takes away a folder's emptied folders, from `from` up to the content folder. */
const dropEmptied = (content: string, from: string): void => {
  for (let at = from; at !== "." && at !== ""; at = posix.dirname(at)) {
    const dir = join(content, at);
    if (!existsSync(dir) || readdirSync(dir).length > 0) break;
    rmdirSync(dir);
  }
};

/** A folder name trashName writes, and no other: never "." or "..", nor a path. */
const TRASH_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-\d+-\d+$/u;

let trashed = 0;

/** A new folder's name in the trash, for one undo's files. */
export const trashName = (at: Date = new Date()): string =>
  `${at.toISOString().replaceAll(":", "-")}-${process.pid}-${++trashed}`;

/** Every file under a folder, by its path from it. */
const filesUnder = (dir: string, at = ""): string[] =>
  existsSync(dir)
    ? readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? filesUnder(dir, posix.join(at, e.name)) : [posix.join(at, e.name)],
      )
    : [];

/**
 * Puts a whole file back as live has it, byte for byte, or takes away a file live doesn't have,
 * first copying it into `bin`, when given, so it can be put back. Only the file on this machine
 * changes: never git's index or a branch.
 *
 * @throws StaleError when the file changed since `stamp` (none for a removed file).
 */
export const undoFile = async (
  ctx: ChangesContext,
  file: string,
  stamp: string | undefined,
  bin?: string,
): Promise<void> => {
  checkInside(ctx.content, file, `${file} isn't in the content folder`);
  checkStamp(ctx, file, stamp);
  if ((await liveText(ctx, file)) === undefined) {
    const here = join(ctx.content, file);
    if (bin && existsSync(here)) {
      mkdirSync(dirname(join(bin, file)), { recursive: true });
      cpSync(here, join(bin, file));
    }
    rmSync(here, { force: true });
    dropEmptied(ctx.content, posix.dirname(file));
    return;
  }
  await must(ctx.run, "git", [
    "restore",
    `--source=${LIVE}`,
    "--worktree",
    "--",
    posix.join(ctx.prefix, file),
  ]);
};

/**
 * Deletes a new page, one live never had, as a whole: every file in its folder is copied into
 * `bin` first, then the folder goes. A page live has is refused: its changes are undone one by
 * one instead.
 *
 * @throws InputError when the folder holds no new page, or live has a file in it.
 */
export const deletePage = async (
  ctx: ChangesContext,
  folder: string,
  bin: string,
): Promise<void> => {
  const yaml = posix.join(folder, "page.yaml");
  checkInside(ctx.content, yaml, `${folder} isn't a page's folder`);
  if (!existsSync(join(ctx.content, yaml))) throw new InputError(`${folder} has no page to delete`);
  const live = await treeOf(ctx, LIVE);
  const under = `${posix.join(ctx.prefix, folder)}/`;
  if ([...live.keys()].some((p) => p.startsWith(under)))
    throw new InputError(`${folder} is on the site: undo its changes one by one`);
  const dir = join(ctx.content, folder);
  mkdirSync(dirname(join(bin, folder)), { recursive: true });
  cpSync(dir, join(bin, folder), { recursive: true });
  rmSync(dir, { recursive: true, force: true });
  dropEmptied(ctx.content, posix.dirname(folder));
};

/**
 * Puts the files of an undo back from the trash, as they were, and empties its place there.
 *
 * @throws InputError when the trash has no such copy, or one of its files is back already.
 */
export const putBack = (content: string, trash: string, name: string): readonly string[] => {
  const bin = join(trash, name);
  if (!TRASH_NAME.test(name) || !existsSync(bin))
    throw new InputError("That copy is no longer in the trash");
  const files = filesUnder(bin);
  for (const f of files) checkInside(content, f, `${f} isn't in the content folder`);
  const there = files.filter((f) => existsSync(join(content, f)));
  if (there.length)
    throw new InputError(`${there[0] as string} is there again: move it away, then put back`);
  for (const f of files) {
    mkdirSync(dirname(join(content, f)), { recursive: true });
    cpSync(join(bin, f), join(content, f), { force: false, errorOnExist: true });
  }
  rmSync(bin, { recursive: true, force: true });
  return files;
};

/** A page with picture edits held for Publish: they go into its originals when it goes. */
export interface HeldPage {
  readonly folder: string;
  readonly address: string;
  readonly title: string;
  /** How many edits it holds. */
  readonly held: number;
}

/**
 * The pages with edits held, from how many each album holds: Changes counts them on the page's
 * card, and lists a page whose only change they are.
 */
export const heldPages = (
  content: string,
  counts: Readonly<Record<string, number>>,
): HeldPage[] => {
  if (Object.keys(counts).length === 0) return [];
  return pageFolders(content).flatMap((folder) => {
    const held = counts[pathOfFolder(folder)] ?? 0;
    if (held === 0) return [];
    // A page whose file can't be read just now is still listed, by its folder.
    let data: unknown;
    try {
      data = parse(readFileSync(join(content, folder, "page.yaml"), "utf8"));
    } catch {
      data = undefined;
    }
    const title =
      typeof data === "object" &&
      data !== null &&
      typeof (data as { title?: unknown }).title === "string"
        ? (data as { title: string }).title
        : folder;
    return [{ folder, address: shownAt(folder), title, held }];
  });
};
