// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's History, newest first, read only: the panel's saves and publishes (kept beside the
 * local settings, never committed), its media record's runs (each Sync), and what git says about
 * its files, so changes from before the Site manager show too. Activity is the same log across the
 * site: every page's saves and syncs, and each Publish.
 *
 * @module
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";

import { SITE_NAME } from "@markurtz/content/site";
import { parse } from "yaml";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { kindAt } from "@markurtz/content/kinds";
import { must, type Runner } from "./git.ts";
import { writeWhole } from "../shared/yaml.ts";
import { fieldName } from "./names.ts";

/** One line of a page's History. */
export interface Happened {
  /** When, as an ISO time. */
  readonly at: string;
  readonly kind:
    | "save"
    | "sync"
    | "sent"
    | "commit"
    | "publish"
    | "took back"
    | "made"
    | "linked"
    | "deleted";
  /** What happened: the fields saved, a run's command, a commit's subject, a pull request's title. */
  readonly what: string;
  /** The page's folder, in Activity. */
  readonly folder?: string;
  /** A publish's pull request. */
  readonly url?: string;
  /** Who: a commit's author. */
  readonly who?: string;
  /** A commit's short id. */
  readonly commit?: string;
  /** A deleted page's copy in the trash, while it can still be put back. */
  readonly trash?: string;
}

/** The files of a page folder History follows: the folder's own, not its pages'. */
export const PAGE_FILES = ["page.yaml", RECORD_NAME, "recipe.cook", "guide.cook"] as const;

/** How many lines History shows of each kind. */
export const KEEP = 50;

/** The most lines the save log keeps: years of saves, and still quick to read. */
const MOST_LINES = 5000;

/** A size per line past which the log is read to see whether it is over its lines. */
const TRIM_BYTES = 64;

/** Saves closer together than this, of the same fields, are one line. */
const JOIN_MS = 5 * 60_000;

/** One line of the log: a save of a page's fields, or a Publish of some pages. */
type Logged =
  | { readonly at: string; readonly folder: string; readonly fields: readonly string[] }
  | {
      readonly at: string;
      readonly kind: "publish";
      readonly folders: readonly string[];
      readonly title: string;
      readonly url: string;
      /** Each file's version as sent, by its path from the repository's root. */
      readonly blobs?: Readonly<Record<string, string>>;
    }
  | {
      readonly at: string;
      readonly kind: "deleted";
      readonly folder: string;
      readonly title: string;
      /** Its copy in the trash, by the trash's folder for it. */
      readonly trash: string;
    }
  | { readonly at: string; readonly kind: "put back"; readonly trash: string }
  | {
      readonly at: string;
      readonly kind: "took back";
      readonly folders: readonly string[];
      readonly title: string;
      readonly url: string;
    }
  /** A page made, new or a copy; a client's link made, by whom it is for. */
  | {
      readonly at: string;
      readonly kind: "made" | "linked";
      readonly folder: string;
      readonly title: string;
    };

/** The log's lines, oldest first; a line it can't read is left out. */
const linesOf = (file: string): Logged[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line): Logged[] => {
          try {
            const l = JSON.parse(line) as Logged;
            return typeof l.at === "string" ? [l] : [];
          } catch {
            return [];
          }
        })
    : [];

/**
 * A saved field in the forms' words. Saves are logged by those words; a line logged by its key
 * in page.yaml (`facts.gear`, as an older Site manager wrote them) is read into them.
 */
const wordsOf = (folder: string, field: string): string =>
  /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)*$/.test(field)
    ? fieldName(kindAt(folder)?.name, field.split("."))
    : field;

/** The lines as History shows them, newest first: close saves of the same fields of a page joined. */
const happenedOf = (lines: readonly Logged[]): Happened[] => {
  const out: Happened[] = [];
  const last = new Map<string, { at: string; fields: string; n: number }>();
  const back = new Set(
    lines.flatMap((l) => ("kind" in l && l.kind === "put back" ? [l.trash] : [])),
  );
  for (const l of lines) {
    if ("kind" in l) {
      if (l.kind === "publish" || l.kind === "took back")
        out.push({ at: l.at, kind: l.kind, what: l.title, url: l.url });
      else if (l.kind === "made" || l.kind === "linked")
        out.push({ at: l.at, kind: l.kind, what: l.title, folder: l.folder });
      else if (l.kind === "deleted")
        out.push({
          at: l.at,
          kind: "deleted",
          what: l.title,
          folder: l.folder,
          ...(back.has(l.trash) ? {} : { trash: l.trash }),
        });
      continue;
    }
    const fields = [...new Set(l.fields.map((f) => wordsOf(l.folder, f)))].join(", ");
    const was = last.get(l.folder);
    // A save joined to the one before it keeps that line's place: the list stays in the order
    // things first happened, and the next join finds its own line, not the newest one.
    const joined = was && was.fields === fields && Date.parse(l.at) - Date.parse(was.at) < JOIN_MS;
    // A save of the site's settings or labels is of no page: it has no folder to open.
    const save: Happened = {
      at: l.at,
      kind: "save",
      what: fields,
      ...(l.folder === SITE_NAME ? {} : { folder: l.folder }),
    };
    if (joined) out[was.n] = save;
    else out.push(save);
    last.set(l.folder, { at: l.at, fields, n: joined ? was.n : out.length - 1 });
  }
  return out.toReversed();
};

/** The panel's log of saves and publishes: one line of JSON for each, in the order they were made. */
export const saveLog = (file: string, most = MOST_LINES) => {
  /** Keeps the log to `most` lines: the oldest saves go first, then the oldest publishes. */
  const trim = (): void => {
    const lines = linesOf(file);
    if (lines.length <= most) return;
    let over = lines.length - most;
    const saves = lines.filter((l) => !("kind" in l)).length;
    const dropSaves = Math.min(over, saves);
    over -= dropSaves;
    let seenSaves = 0;
    let seenPublishes = 0;
    const kept = lines.filter((l) =>
      "kind" in l ? seenPublishes++ >= over : seenSaves++ >= dropSaves,
    );
    writeWhole(file, kept.map((l) => `${JSON.stringify(l)}\n`).join(""));
  };
  const append = (line: Logged): void => {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
    // Read whole only once it may be long: a line is a few hundred bytes at most.
    if (statSync(file).size > most * TRIM_BYTES) trim();
  };
  return {
    /** Notes a save of these fields of a page. */
    add: (folder: string, fields: readonly string[], at: Date = new Date()): void =>
      append({ at: at.toISOString(), folder, fields }),
    /** Notes a save of the site's settings or its labels, which no page holds. */
    site: (what: readonly string[], at: Date = new Date()): void =>
      append({ at: at.toISOString(), folder: SITE_NAME, fields: what }),
    /** Notes a Publish of these pages, and the versions of the files it sent. */
    published: (
      folders: readonly string[],
      title: string,
      url: string,
      blobs: Readonly<Record<string, string>> = {},
      at: Date = new Date(),
    ) => append({ at: at.toISOString(), kind: "publish", folders, title, url, blobs }),
    /** Notes a page deleted from this machine, its files kept in the trash. */
    deleted: (folder: string, title: string, trash: string, at: Date = new Date()): void =>
      append({ at: at.toISOString(), kind: "deleted", folder, title, trash }),
    /** Notes a Publish taken back: the pull request that puts the pages back as they were. */
    tookBack: (folders: readonly string[], title: string, url: string, at: Date = new Date()) =>
      append({ at: at.toISOString(), kind: "took back", folders, title, url }),
    /** Notes a page made, new or as a copy. */
    made: (folder: string, title: string, at: Date = new Date()): void =>
      append({ at: at.toISOString(), kind: "made", folder, title }),
    /** Notes a client's link made: the gallery's folder, and who it is for. */
    linked: (folder: string, who: string, at: Date = new Date()): void =>
      append({ at: at.toISOString(), kind: "linked", folder, title: who }),
    /** Notes a deleted page put back from the trash. */
    putBack: (trash: string, at: Date = new Date()): void =>
      append({ at: at.toISOString(), kind: "put back", trash }),
    /** The versions of a file, by its path from the repository's root, this machine published. */
    ours: (path: string): ReadonlySet<string> =>
      new Set(
        linesOf(file).flatMap((l) =>
          "kind" in l && l.kind === "publish" && l.blobs?.[path] ? [l.blobs[path]] : [],
        ),
      ),
    /** A page's saves and the publishes that took it, newest first. */
    of: (folder: string): Happened[] =>
      happenedOf(
        // A put back line stays: it says the page's deleted line can't be put back again.
        linesOf(file).filter((l) =>
          !("kind" in l) || "folder" in l
            ? l.folder === folder
            : l.kind === "put back" || l.folders.includes(folder),
        ),
      ).slice(0, KEEP),
    /** Every save and publish, newest first. */
    all: (): Happened[] => happenedOf(linesOf(file)).slice(0, KEEP),
  };
};

/** A run as its record keeps it. */
interface Run {
  readonly at: string;
  readonly command: string;
  readonly counts?: Readonly<Record<string, number>>;
}

/** What a run did to the files, in words: each outcome but the files left as they were. */
const countsWords = (counts: Run["counts"]): string =>
  Object.entries(counts ?? {})
    .filter(([how, n]) => how !== "same" && n > 0)
    .map(([how, n]) => `${n} ${how}`)
    .join(", ");

/** What a run was, in words, never as the command typed: none for a Sync, which its counts say. */
const runWords = (command: string): string | undefined => {
  if (/\bby hand\b/.test(command)) return "Written by hand";
  if (/\bcatalog new\b/.test(command)) return "Record made";
  if (/\bremove\b/.test(command)) return "Pictures removed";
  if (/\bcatalog\b/.test(command)) return "Details set";
  return undefined;
};

/** A client gallery's folder: its Sync is a Send to the client. */
const GALLERIES = "studio/clients/";

/** A page's media record's runs, each in words. */
const runsOf = (content: string, folder: string): Happened[] => {
  const file = join(content, folder, RECORD_NAME);
  if (!existsSync(file)) return [];
  try {
    const record = parse(readFileSync(file, "utf8")) as { runs?: Run[] };
    const sent = folder.startsWith(GALLERIES);
    return (record.runs ?? []).slice(0, KEEP).map((r) => {
      const what = [runWords(r.command), countsWords(r.counts)].filter(Boolean).join(" · ");
      return { at: r.at, kind: sent ? "sent" : "sync", what: what || "Nothing changed" };
    });
  } catch {
    return [];
  }
};

/** What git says about a page's files: each commit, newest first. */
const commitsOf = async (run: Runner, prefix: string, folder: string): Promise<Happened[]> => {
  const files = PAGE_FILES.map((f) => posix.join(prefix, folder, f));
  const out = await must(run, "git", [
    "log",
    `-n${KEEP}`,
    "--format=%h%x1f%aI%x1f%an%x1f%s%x1e",
    "--",
    ...files,
  ]).catch(() => "");
  return out
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [commit, at, who, what] = r.split("\x1f") as [string, string, string, string];
      return { at, kind: "commit", what, who, commit };
    });
};

/** A page's History, newest first. */
export const historyOf = async (
  ctx: { readonly run: Runner; readonly content: string; readonly prefix: string },
  saves: ReturnType<typeof saveLog>,
  folder: string,
): Promise<Happened[]> =>
  [
    ...saves.of(folder),
    ...runsOf(ctx.content, folder),
    ...(await commitsOf(ctx.run, ctx.prefix, folder)),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));

/** What happened across the site, newest first: every page's saves and syncs, and each Publish. */
export const activityOf = (
  content: string,
  saves: ReturnType<typeof saveLog>,
  folders: readonly string[],
): Happened[] =>
  [
    ...saves.all(),
    ...folders.flatMap((folder) =>
      runsOf(content, folder).map((h) => Object.assign({}, h, { folder })),
    ),
  ]
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, KEEP);
