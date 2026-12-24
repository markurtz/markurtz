// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The entries of a kind, as a list page and Home's picker show them: each one's title, date and
 * where it sits, in the site's order: pinned first, then newest first. No file sets the order by
 * hand.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { z } from "zod";
import { siteOrder } from "@markurtz/content/dates";
import { kindAt, KINDS } from "@markurtz/content/kinds";
import { checked } from "../app/server.ts";
import { InputError } from "../shared/job.ts";
import { pageFileOf, pageFolders, shownAt, stampOf } from "./document.ts";
import { type ListState, standingsOf } from "./needs.ts";

/** One entry of a kind. */
export interface Entry {
  /** Its folder, under the content folder. */
  readonly folder: string;
  /** Where the site shows it (a card-only entry's folder's address, which the panel edits by). */
  readonly address: string;
  /** How a page names it, as a pick or a pointer: `/` and its folder. */
  readonly path: string;
  readonly kind: string;
  readonly title: string;
  readonly summary?: string;
  /** Its date as written: a year, a month or a day. */
  readonly date?: string;
  /** Where a span ends, as written; none for one still going. */
  readonly until?: string;
  readonly pin?: boolean;
  readonly priority?: number;
  readonly draft?: boolean;
  /** Whether it is a page of its own, which the site goes to; else a card that opens its details. */
  readonly page: boolean;
  /** Its document as read, to write over only that version. */
  readonly stamp: string;
  /** Its own keys, as written under facts. */
  readonly facts: Readonly<Record<string, unknown>>;
  /** How many pictures its record lists, when it keeps one. */
  readonly pictures?: number;
  /** How it stands, as Needs you judges it: no pictures (an album), something to check, or ready. */
  readonly state?: ListState;
}

/** A kind's entries, in the site's order. */
export interface Entries {
  readonly kinds: readonly string[];
  readonly entries: readonly Entry[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A date as words, as YAML gives it (a number for a year, words for a month or a day). */
const dateOf = (v: unknown): string | undefined =>
  typeof v === "number" || typeof v === "string" ? String(v) : undefined;

/** Whether an entry matches a list's narrowing: each key, as written under facts or on top. */
const matches = (entry: Entry, where: Readonly<Record<string, unknown>> | undefined): boolean =>
  Object.entries(where ?? {}).every(([key, want]) => {
    const has = entry.facts[key];
    // `school: false` matches a role, which leaves the key out.
    return want === false ? has === undefined || has === false : has === want;
  });

/** Every entry of these kinds in the content folder, read from its page.yaml. */
const entriesIn = (content: string, kinds: readonly string[]): Entry[] =>
  pageFolders(content).flatMap((folder): Entry[] => {
    // Every folder found holds its page.yaml.
    const text = readFileSync(join(content, pageFileOf(folder)), "utf8");
    const raw: unknown = parseDocument(text).toJS();
    const doc = isRecord(raw) ? raw : {};
    const facts = isRecord(doc["facts"]) ? doc["facts"] : {};
    const kind = kindAt(folder, facts);
    if (!kind || !kinds.includes(kind.name) || !kind.folder.includes("<slug>")) return [];
    const date = dateOf(doc["date"]);
    const until = dateOf(doc["until"] ?? facts["until"]);
    return [
      {
        folder,
        address: shownAt(folder).replace(/\/$/, ""),
        path: `/${folder}`,
        kind: kind.name,
        title: typeof doc["title"] === "string" ? doc["title"] : folder,
        ...(typeof doc["summary"] === "string" && { summary: doc["summary"] }),
        ...(date !== undefined && { date }),
        ...(until !== undefined && { until }),
        ...(doc["pin"] === true && { pin: true }),
        ...(typeof doc["priority"] === "number" && { priority: doc["priority"] }),
        ...(doc["draft"] === true && { draft: true }),
        page: kind.page,
        stamp: stampOf(text),
        facts,
      },
    ];
  });

/** Newest first, by date, then by folder. */
const byDate = (a: Entry, b: Entry): number =>
  (b.date ?? "").localeCompare(a.date ?? "") || b.folder.localeCompare(a.folder);

/** The kinds the site lists newest first, pinned or not: posts. */
const BY_DATE = new Set(["post", "external"]);

/**
 * The entries of some kinds, as the site lists them: pinned first, then newest first (posts newest
 * first only).
 *
 * @param content The content folder.
 * @param kinds The kinds, by name (a list of posts takes those hosted and those elsewhere).
 * @param where What the list narrows them to, as a cards row's `where` says.
 */
export const readEntries = (
  content: string,
  kinds: readonly string[],
  where?: Readonly<Record<string, unknown>>,
): Entries => {
  for (const k of kinds)
    if (!KINDS.some((kind) => kind.name === k)) throw new InputError(`no kind "${k}"`);
  const posts = kinds.every((k) => BY_DATE.has(k));
  const found = entriesIn(content, kinds)
    .filter((e) => matches(e, where))
    .toSorted(posts ? byDate : (a, b) => siteOrder({ ...a, id: a.folder }, { ...b, id: b.folder }));
  const standings = standingsOf(
    content,
    pageFolders(content),
    found.map((e) => e.folder),
  );
  const entries = found.map((e): Entry => Object.assign({}, e, standings.get(e.folder)));
  return { kinds, entries };
};

/** What a list's narrowing may say: label keys and switches. */
const whereOf = (raw: string | undefined): Record<string, unknown> | undefined => {
  if (raw === undefined || raw === "") return undefined;
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new InputError("where is a map of keys and values");
  return parsed;
};

/** The routes for entries, under /api/site: a kind's entries. */
export const entriesApiOf = (ctx: { readonly content: string }) =>
  new Hono().get(
    "/entries",
    checked(
      "query",
      z.object({ kinds: z.string().min(1), where: z.string().max(2000).optional() }),
    ),
    (c) => {
      const { kinds, where } = c.req.valid("query");
      let narrow: Record<string, unknown> | undefined;
      try {
        narrow = whereOf(where);
      } catch {
        throw new InputError("where isn't a map of keys and values");
      }
      return c.json(readEntries(ctx.content, kinds.split(","), narrow));
    },
  );
