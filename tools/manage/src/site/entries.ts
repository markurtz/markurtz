// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The entries of a kind, as a list page and Home's picker show them: each one's title, date and
 * where it sits, in the site's order. Dragging an entry on a list page sets its `order`: the
 * entries take the places the list held, so an entry outside the list (a role, when the list is
 * the schools) keeps its own.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { z } from "zod";
import { kindAt, kindNamed, KINDS } from "@markurtz/content/kinds";
import { checked } from "../app/server.ts";
import { InputError } from "../shared/job.ts";
import { pageFileOf, pageFolders, pageWrite, shownAt, StaleError, stampOf } from "./document.ts";
import { writeWhole } from "../shared/yaml.ts";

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
  readonly order?: number;
  readonly pin?: boolean;
  readonly priority?: number;
  readonly draft?: boolean;
  /** Whether it is a page of its own, which the site goes to; else a card that opens its details. */
  readonly page: boolean;
  /** Its document as read, to write its order over only that version. */
  readonly stamp: string;
  /** Its own keys, as written under facts. */
  readonly facts: Readonly<Record<string, unknown>>;
}

/** A kind's entries, in the site's order, and whether dragging sets that order. */
export interface Entries {
  readonly kinds: readonly string[];
  /** Whether the entries sit by their `order`, which a drag sets; else by date, newest first. */
  readonly ordered: boolean;
  readonly entries: readonly Entry[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A date as words, as YAML gives it (a number for a year, words for a month or a day). */
const dateOf = (v: unknown): string | undefined =>
  typeof v === "number" || typeof v === "string" ? String(v) : undefined;

/** Whether a kind's entries sit by their `order`. */
export const isOrdered = (kind: string): boolean => {
  const k = kindNamed(kind);
  return "order" in k.facts(() => z.string());
};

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
    return [
      {
        folder,
        address: shownAt(folder).replace(/\/$/, ""),
        path: `/${folder}`,
        kind: kind.name,
        title: typeof doc["title"] === "string" ? doc["title"] : folder,
        ...(typeof doc["summary"] === "string" && { summary: doc["summary"] }),
        ...(date !== undefined && { date }),
        ...(typeof doc["order"] === "number" && { order: doc["order"] }),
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

/**
 * The entries of some kinds, as the site lists them: by `order` for a kind that keeps one, newest
 * first for the rest.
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
  const ordered = kinds.length > 0 && kinds.every(isOrdered);
  const entries = entriesIn(content, kinds)
    .filter((e) => matches(e, where))
    .toSorted(ordered ? (a, b) => (a.order ?? 0) - (b.order ?? 0) || byDate(a, b) : byDate);
  return { kinds, ordered, entries };
};

/**
 * Puts a list's entries in a new order: the entries take the `order` values the list held, in
 * the order given, and only files whose value changes are written.
 *
 * @param content The content folder.
 * @param folders Every entry of the list, by folder, in the new order.
 * @param stamps Each entry's document as the panel read it.
 * @returns How many files were written.
 * @throws InputError when a folder isn't an entry with an order; StaleError when one changed.
 */
export const writeOrder = (
  content: string,
  folders: readonly string[],
  stamps: Readonly<Record<string, string>>,
): number => {
  if (new Set(folders).size !== folders.length) throw new InputError("an entry is named twice");
  // Only the content's own page folders, each as the panel read it: nothing else is written.
  const pages = new Set(pageFolders(content));
  const read = folders.map((folder) => {
    if (!pages.has(folder)) throw new InputError(`${folder} isn't a page of the site`);
    const stamp = stamps[folder];
    if (stamp === undefined) throw new InputError(`${folder} has no stamp: read the list again`);
    const text = readFileSync(join(content, pageFileOf(folder)), "utf8");
    const raw: unknown = parseDocument(text).toJS();
    const doc = isRecord(raw) ? raw : {};
    const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
    if (!kind || !isOrdered(kind.name)) throw new InputError(`${folder} isn't listed by its order`);
    if (stamp !== stampOf(text))
      throw new StaleError(`${pageFileOf(folder)} changed since the panel read it`);
    return { folder, stamp, order: typeof doc["order"] === "number" ? doc["order"] : 0 };
  });
  const places = read.map((r) => r.order).toSorted((a, b) => a - b);
  // Places the list held twice, or never, are made whole: each entry a place of its own.
  const whole = places.every((p, i) => p > 0 && (i === 0 || p > (places[i - 1] as number)));
  const next = whole ? places : places.map((_, i) => i + 1);
  // Every write is made first, so a refusal writes nothing; one that fails as it is written puts
  // back the ones before it.
  const writes = read.flatMap((r, i) =>
    r.order === next[i]
      ? []
      : [pageWrite(content, shownAt(r.folder), r.stamp, [{ path: ["order"], value: next[i] }])],
  );
  const done: typeof writes = [];
  try {
    for (const w of writes) {
      writeWhole(w.path, w.now);
      done.push(w);
    }
  } catch (error) {
    for (const w of done.toReversed()) writeWhole(w.path, w.was);
    throw error;
  }
  return writes.length;
};

/** What a list's narrowing may say: label keys and switches. */
const whereOf = (raw: string | undefined): Record<string, unknown> | undefined => {
  if (raw === undefined || raw === "") return undefined;
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new InputError("where is a map of keys and values");
  return parsed;
};

/** The routes for entries, under /api/site: a kind's entries, and a new order for a list. */
export const entriesApiOf = (ctx: { readonly content: string }) =>
  new Hono()
    .get(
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
    )
    .put(
      "/entries/order",
      checked(
        "json",
        z.strictObject({
          folders: z.array(z.string().min(1)).min(1).max(2000),
          stamps: z.record(z.string(), z.string()),
        }),
      ),
      (c) => {
        const { folders, stamps } = c.req.valid("json");
        try {
          return c.json({ wrote: writeOrder(ctx.content, folders, stamps) });
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message }, 409);
        }
      },
    );
