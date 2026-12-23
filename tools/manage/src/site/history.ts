// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's History, newest first, read only: the panel's saves (kept beside the local settings,
 * never committed), its media record's runs (each Sync), and what git says about its files, so
 * changes from before the Site manager show too.
 *
 * @module
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { parse } from "yaml";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { must, type Runner } from "./git.ts";

/** One line of a page's History. */
export interface Happened {
  /** When, as an ISO time. */
  readonly at: string;
  readonly kind: "save" | "sync" | "commit";
  /** What happened: the fields saved, a run's command, a commit's subject. */
  readonly what: string;
  /** Who: a commit's author. */
  readonly who?: string;
  /** A commit's short id. */
  readonly commit?: string;
}

/** The files of a page folder History follows: the folder's own, not its pages'. */
export const PAGE_FILES = ["page.yaml", RECORD_NAME, "recipe.cook", "guide.cook"] as const;

/** How many lines History shows of each kind. */
export const KEEP = 50;

/** Saves closer together than this, of the same fields, are one line. */
const JOIN_MS = 5 * 60_000;

/** One save, as the log keeps it. */
interface Save {
  readonly at: string;
  readonly folder: string;
  readonly fields: readonly string[];
}

/** The panel's saves: one line of JSON for each, in the order they were made. */
export const saveLog = (file: string) => ({
  /** Notes a save of these fields of a page. */
  add: (folder: string, fields: readonly string[], at: Date = new Date()): void => {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify({ at: at.toISOString(), folder, fields })}\n`);
  },
  /** A page's saves, newest first, those of the same fields close together joined. */
  of: (folder: string): Happened[] => {
    if (!existsSync(file)) return [];
    const saves = readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line): Save[] => {
        try {
          const s = JSON.parse(line) as Save;
          return s.folder === folder ? [s] : [];
        } catch {
          return [];
        }
      });
    const out: Happened[] = [];
    let last: Save | undefined;
    for (const s of saves) {
      const joined =
        last !== undefined &&
        last.fields.join() === s.fields.join() &&
        Date.parse(s.at) - Date.parse(last.at) < JOIN_MS;
      if (joined) out.pop();
      out.push({ at: s.at, kind: "save", what: s.fields.join(", ") });
      last = s;
    }
    return out.toReversed().slice(0, KEEP);
  },
});

/** A page's media record's runs. */
const runsOf = (content: string, folder: string): Happened[] => {
  const file = join(content, folder, RECORD_NAME);
  if (!existsSync(file)) return [];
  try {
    const record = parse(readFileSync(file, "utf8")) as {
      runs?: { at: string; command: string }[];
    };
    return (record.runs ?? [])
      .slice(0, KEEP)
      .map((r) => ({ at: r.at, kind: "sync", what: r.command }));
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
