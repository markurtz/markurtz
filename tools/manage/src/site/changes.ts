// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Changes: everything in the content folder that differs from what's live, by page and field.
 * Live is the site's main branch as this repository last fetched it (`origin/main`): a content
 * change merged there goes live in minutes. Files on this machine are compared with it, whatever
 * branch is checked out and whatever git's index holds, and new files count too.
 *
 * Undo puts one field back as live has it, keeping every other line as written; Undo for a file
 * puts the whole file back byte for byte (or takes away a file live doesn't have). Each is refused
 * when the file changed since the list was read, by its stamp.
 *
 * @module
 */

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";
import { addressOf } from "@markurtz/content/kinds";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { InputError } from "../shared/job.ts";
import { pageFolders, shownAt, StaleError, stampOf, writePage } from "./document.ts";
import { must, type Runner } from "./git.ts";

/** What live is: the site's main branch, as last fetched. */
export const LIVE = "origin/main";

/** One field of a page that differs from live: its key's path in page.yaml, and how. */
export interface FieldChange {
  /** The key: `["title"]`, `["facts", "venue"]` or `["body"]`. */
  readonly path: readonly string[];
  readonly how: "added" | "changed" | "removed";
  /** For the body: how many of its rows were added, changed and removed. */
  readonly rows?: { readonly added: number; readonly changed: number; readonly removed: number };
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
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether two values read the same. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** How a body's rows differ, by the longest run of rows the two share in order. */
export const rowsDiffer = (
  was: readonly unknown[],
  now: readonly unknown[],
): { added: number; changed: number; removed: number } => {
  const a = was.map((r) => JSON.stringify(r));
  const b = now.map((r) => JSON.stringify(r));
  const most = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (most[i] as Uint32Array)[j] =
        a[i] === b[j]
          ? ((most[i + 1] as Uint32Array)[j + 1] as number) + 1
          : Math.max(
              (most[i + 1] as Uint32Array)[j] as number,
              (most[i] as Uint32Array)[j + 1] as number,
            );
  const kept = (most[0] as Uint32Array)[0] as number;
  const gone = a.length - kept;
  const come = b.length - kept;
  const changed = Math.min(gone, come);
  return { added: come - changed, changed, removed: gone - changed };
};

/** How a value moved from one side to the other. */
const howMoved = (x: unknown, y: unknown): FieldChange["how"] =>
  x === undefined ? "added" : y === undefined ? "removed" : "changed";

/** The fields of a page document that differ: each shared key, each fact, and the body. */
export const fieldsDiffer = (was: unknown, now: unknown): FieldChange[] => {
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
          out.push({ path: [key, fact], how: howMoved(fa[fact], fb[fact]) });
    } else if (key === "body") {
      const rows = rowsDiffer(
        Array.isArray(a[key]) ? a[key] : [],
        Array.isArray(b[key]) ? b[key] : [],
      );
      out.push({ path: [key], how: howMoved(a[key], b[key]), rows });
    } else out.push({ path: [key], how: howMoved(a[key], b[key]) });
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
const liveText = async (ctx: ChangesContext, file: string): Promise<string | undefined> => {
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

/** The content folder's files that differ from live, each with how. */
const filesDiffer = async (ctx: ChangesContext): Promise<Map<string, FileChange["how"]>> => {
  await must(ctx.run, "git", ["rev-parse", "--verify", "--quiet", `${LIVE}^{commit}`]).catch(() => {
    throw new InputError(`this repository has no ${LIVE} yet: fetch it, then look again`);
  });
  const strip = (p: string): string => p.slice(ctx.prefix.length + 1);
  const diff = await must(ctx.run, "git", [
    "diff",
    "--name-status",
    "-z",
    "--no-renames",
    LIVE,
    "--",
    ctx.prefix,
  ]);
  const found = new Map<string, FileChange["how"]>();
  const parts = diff.split("\0").filter(Boolean);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const status = parts[i] as string;
    const how = status === "A" ? "added" : status === "D" ? "removed" : "changed";
    found.set(strip(parts[i + 1] as string), how);
  }
  const fresh = await must(ctx.run, "git", [
    "ls-files",
    "-z",
    "--others",
    "--exclude-standard",
    "--",
    ctx.prefix,
  ]);
  for (const f of fresh.split("\0").filter(Boolean)) found.set(strip(f), "added");
  return found;
};

/** Everything that differs from live, by page, Home first, then by folder; the settings last. */
export const changesOf = async (ctx: ChangesContext): Promise<PageChanges[]> => {
  const found = await filesDiffer(ctx);
  const folders = new Set(pageFolders(ctx.content));
  // A page taken away still has its folder in live: its page.yaml names it.
  const gone = new Set(
    [...found]
      .filter(([f, how]) => how === "removed" && posix.basename(f) === "page.yaml")
      .map(([f]) => {
        const d = posix.dirname(f);
        return d === "." ? "" : d;
      }),
  );
  const pages = new Map<string | undefined, FileChange[]>();
  const docs = new Map<string, unknown>();
  for (const [file, how] of [...found].toSorted(([a], [b]) => a.localeCompare(b))) {
    const here = join(ctx.content, file);
    const text = how === "removed" || !existsSync(here) ? undefined : readFileSync(here, "utf8");
    const change: FileChange = {
      file,
      how,
      ...(text === undefined ? {} : { stamp: stampOf(text) }),
    };
    const folder = folderOfFile(file, folders, gone);
    if (posix.basename(file) === "page.yaml" && folder !== undefined) {
      // oxlint-disable-next-line no-await-in-loop -- one git show per changed page, in turn
      const was = how === "added" ? undefined : await liveText(ctx, file);
      docs.set(folder, readYaml(text) ?? readYaml(was));
      const fields = how === "changed" ? fieldsDiffer(readYaml(was), readYaml(text)) : undefined;
      pages.set(folder, [...(pages.get(folder) ?? []), fields ? { ...change, fields } : change]);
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
  if (!inside(file) || posix.basename(file) !== "page.yaml")
    throw new InputError(`${file} isn't a page's page.yaml`);
  checkStamp(ctx, file, stamp);
  const live = readYaml(await liveText(ctx, file));
  if (!isRecord(live)) throw new InputError(`live has no ${file} to take a field from`);
  let value: unknown = live;
  for (const key of path) value = isRecord(value) ? value[key] : undefined;
  const folder = posix.dirname(file) === "." ? "" : posix.dirname(file);
  writePage(ctx.content, addressOf(folder), stamp, [{ path, value }]);
};

/**
 * Puts a whole file back as live has it, byte for byte, or takes away a file live doesn't have.
 * Only the file on this machine changes: never git's index or a branch.
 *
 * @throws StaleError when the file changed since `stamp` (none for a removed file).
 */
export const undoFile = async (
  ctx: ChangesContext,
  file: string,
  stamp: string | undefined,
): Promise<void> => {
  if (!inside(file)) throw new InputError(`${file} isn't in the content folder`);
  checkStamp(ctx, file, stamp);
  if ((await liveText(ctx, file)) === undefined) {
    rmSync(join(ctx.content, file), { force: true });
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
