// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where each of a folder's files stands with each place it goes: the items it is attached to (its
 * routes), else the item that already has its pictures. Worked out from the records and each gallery's
 * gallery.json, with the same matching sync uses; the host itself is checked only on demand, so a
 * file the record has counts as online.
 *
 * Statuses come in three groups, shown most urgent first: Out of sync, then Local, then Online.
 *
 * @module
 */

import { basename } from "node:path";
import { keys, type Gallery, type Photo } from "@markurtz/media-contract/gallery";
import {
  ITEMS,
  type ItemKind,
  type MediaRecord,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { startedRecord } from "../catalog/items.ts";
import { itemOf, whyUnread } from "../catalog/records.ts";
import { clientFromEnv, readJson } from "../shared/client.ts";
import { diffItem, matchItem } from "../sync/match.ts";
import type { Folder } from "../sync/read.ts";
import { entryFor, gapsOf, madeOf, unreleasedIn, type Upload } from "../sync/record.ts";
import { galleryDiff, galleryKeeps } from "../sync/gallery.ts";
import { parseRule, passes, ruleFor, type Rule } from "../sync/select.ts";
import { versionOf } from "../sync/send.ts";
import { type Route, goesAnyway, skips } from "../sync/settings.ts";

/**
 * Each status, by its group. Missing (a file the record has that the host lacks) comes from the
 * host check, which runs on demand; a file the record has that the folder lacks is listed apart,
 * as absent.
 */
export const STATUSES = {
  out: ["changed", "deselected", "missing"],
  local: ["not selected", "blocked", "ready"],
  online: ["public", "client", "draft"],
} as const;

/** A status's group. */
export type Group = keyof typeof STATUSES;

/** One status. */
export type Status = (typeof STATUSES)[Group][number];

/** The groups, most urgent first. */
export const URGENCY: readonly Group[] = ["out", "local", "online"];

/** A status's group. */
export const groupOf = (status: Status): Group =>
  URGENCY.find((g) => (STATUSES[g] as readonly Status[]).includes(status)) as Group;

/** A file's status with one place it goes, and why, for a file that can't go. */
export interface Standing {
  /** The item's page path. */
  readonly to: string;
  readonly status: Status;
  readonly why?: readonly string[];
}

/** A file an item or gallery has that the folder lacks (not the host: that is a status). */
export interface Absent {
  readonly to: string;
  readonly name: string;
}

/** Where a folder's files stand. */
export interface Standings {
  /** Each file's standing with each place it goes, by file. */
  readonly files: Readonly<Record<string, readonly Standing[]>>;
  readonly absent: readonly Absent[];
  /** What keeps a place from being worked out, such as an item with no record. */
  readonly problems: readonly string[];
  /** The places worked out, each its item's path, as {@link Absent} names them. */
  readonly places: readonly string[];
  /** The places that couldn't be worked out, each with why: no record yet, or a read error. */
  readonly failed: readonly Unchecked[];
}

/** A place whose standings couldn't be worked out, and why. */
export interface Unchecked {
  /** The item's path. */
  readonly to: string;
  readonly reason: string;
  /** Whether it is because the item has no record yet, which its first Sync starts. */
  readonly noRecord?: true;
}

/** The most urgent of a file's standings. */
export const mostUrgent = (standings: readonly Standing[]): Standing | undefined =>
  standings.toSorted(
    (a, b) => URGENCY.indexOf(groupOf(a.status)) - URGENCY.indexOf(groupOf(b.status)),
  )[0];

/** What a standing is worked out from: the records, and a gallery's gallery.json. */
export interface Sources {
  readonly records: readonly { readonly path: string; readonly record: MediaRecord }[];
  /** Records that can't be read, each with why; their items can't be checked. */
  readonly broken?: readonly { readonly path: string; readonly reason: string }[];
  readonly gallery: (id: string) => Promise<Gallery | undefined>;
}

/** Reads a client gallery's gallery.json; `forget` drops what it read, after a send changes it. */
export type GalleryReader = ((id: string) => Promise<Gallery | undefined>) & {
  readonly forget: () => void;
};

/** Reads galleries from the client bucket .env names: each once, and again after a read fails. */
export const galleryReader = (dev: boolean): GalleryReader => {
  const read = new Map<string, Promise<Gallery | undefined>>();
  const reader = (id: string): Promise<Gallery | undefined> => {
    let got = read.get(id);
    if (!got) {
      got = readJson<Gallery>(clientFromEnv(dev).storage, keys.gallery(id));
      got.catch(() => read.delete(id));
      read.set(id, got);
    }
    return got;
  };
  return Object.assign(reader, { forget: () => read.clear() });
};

/**
 * Why a file that would change can't go, as sync blocks it: the facts it lacks, and the people it
 * names with no release.
 */
const blockers = (
  u: Upload,
  n: number,
  before: RecordFile | undefined,
  item?: ItemKind,
): string[] => [
  ...gapsOf(u, before, item).map((g) => `no ${g}`),
  ...unreleasedIn(u, n, before, "add").map((w) => `no release for ${w}`),
];

/** A standing, with its reasons when it has any. */
const standing = (to: string, status: Status, why: readonly string[] = []): Standing =>
  why.length ? { to, status, why } : { to, status };

/** Where files stand with an item that has a record. */
const withItem = (
  to: string,
  record: MediaRecord,
  uploads: readonly Upload[],
  place: Pick<Route, "select" | "skip" | "take" | "off">,
): { files: Map<string, Standing>; absent: Absent[] } => {
  const { rule } = ruleFor({ folder: place.select, item: record.select });
  const candidates = uploads
    .filter((u) => ITEMS[record.kind].takes.includes(u.kind))
    // As sync marks them: each place sets whether a file passes its own rule.
    .map((u) =>
      Object.assign(u, {
        passes: u.kind !== "image" || goesAnyway(place, basename(u.file)) || passes(rule, u.facts),
      }),
    );
  const diff = diffItem(to, record, candidates, {
    // As a sync in the default tag mode (add) would see it; a run in another mode shows as
    // its next default sync would.
    version: versionOf,
    entry: (c, before) => entryFor(c, before.n, madeOf(before), before, "add", record.kind),
    hosted: () => true,
  });
  const files = new Map<string, Standing>();
  const deselected = new Set(diff.notPassing.flatMap((f) => [f.fingerprint, f.name.toLowerCase()]));
  for (const c of candidates)
    if (!c.passes)
      files.set(
        c.file,
        standing(
          to,
          deselected.has(c.fingerprint) || deselected.has(c.name.toLowerCase())
            ? "deselected"
            : "not selected",
        ),
      );
  const absent: Absent[] = [];
  for (const s of diff.steps) {
    const u = s.candidate;
    if (!u) {
      absent.push({ to, name: (s.before as RecordFile).name });
      continue;
    }
    if (s.outcome === "same") {
      // One held back from the site for what it lacks (alt text) can't go live until it has it.
      const held =
        s.before?.draft === true && !record.draft ? blockers(u, s.n, s.before, record.kind) : [];
      files.set(
        u.file,
        held.length
          ? standing(to, "blocked", held)
          : standing(to, record.draft || s.before?.draft ? "draft" : "public"),
      );
      continue;
    }
    // The same pixels with new details (a caption, a tag) go up again: a change for Sync, held
    // back by what holds back any file, such as a person named with no release.
    const why = blockers(u, s.n, s.before, record.kind);
    if (why.length) files.set(u.file, standing(to, "blocked", why));
    else if (s.outcome === "new") files.set(u.file, standing(to, "ready"));
    else
      files.set(
        u.file,
        standing(to, "changed", [s.outcome === "repaired" ? "details changed" : s.outcome]),
      );
  }
  return { files, absent };
};

/** A set that has everything: what the host holds isn't read for standings. */
const EVERY: ReadonlySet<string> = { has: () => true } as unknown as ReadonlySet<string>;

/** Where files stand with a client gallery. */
const withGallery = (
  to: string,
  gallery: Gallery | undefined,
  uploads: readonly Upload[],
  place: Pick<Route, "select" | "skip" | "take" | "off">,
): { files: Map<string, Standing>; absent: Absent[] } => {
  const rule: Rule = place.select === undefined ? {} : parseRule(place.select);
  const files = new Map<string, Standing>();
  const sent = new Set(gallery?.photos.flatMap((p) => [p.fp, p.file]));
  const going: Upload[] = [];
  for (const u of uploads) {
    // The same reasons sync keeps a file out by; one the rule leaves out is only not selected.
    const taken = goesAnyway(place, basename(u.file));
    const why = galleryKeeps(u, rule, taken);
    if (u.kind !== "image" && u.kind !== "video") continue;
    if (!taken && !passes(rule, u.facts))
      files.set(
        u.file,
        standing(to, sent.has(u.fingerprint) || sent.has(u.name) ? "deselected" : "not selected"),
      );
    else if (why) files.set(u.file, standing(to, "blocked", [why]));
    else going.push(u);
  }
  const here = new Set(uploads.flatMap((u) => [u.fingerprint, u.name]));
  const absent: Absent[] = [];
  // As if every copy were hosted: only the photos themselves are compared, so a rename shows.
  for (const s of galleryDiff(going, gallery, EVERY))
    if (!s.upload) {
      // A photo the rule now leaves out is deselected, not missing.
      const was = s.before as Photo;
      if (!here.has(was.file) && !(was.fp && here.has(was.fp))) absent.push({ to, name: was.file });
    } else if (s.outcome === "new") files.set(s.upload.file, standing(to, "ready"));
    else if (s.outcome === "same") files.set(s.upload.file, standing(to, "client"));
    else files.set(s.upload.file, standing(to, "changed", [s.outcome]));
  return { files, absent };
};

/**
 * Where a folder's files stand with each place they go.
 *
 * @param routes Where the folder goes: its attached items. With none, the item that has its files.
 * @param read The folder as sync reads it.
 */
export const standingsOf = async (
  routes: readonly Route[],
  read: Folder,
  sources: Sources,
): Promise<Standings> => {
  const problems: string[] = [];
  const matched = routes.length ? undefined : matchItem(sources.records, read.uploads);
  const places: readonly Pick<Route, "item" | "select" | "skip" | "take" | "off">[] = routes.length
    ? routes
    : matched === undefined
      ? []
      : [{ item: matched, skip: [] }];
  const files: Record<string, Standing[]> = {};
  const absent: Absent[] = [];
  const worked: string[] = [];
  const failed: Unchecked[] = [];
  for (const place of places) {
    const item = itemOf(place.item);
    // A file on the place's skip list never goes there, so it has no standing with it.
    const uploads = read.uploads.filter((u) => !skips(place, basename(u.file)));
    let got;
    try {
      if (item.kind === "gallery")
        // oxlint-disable-next-line no-await-in-loop -- a folder goes to few places
        got = withGallery(item.path, await sources.gallery(item.slug), uploads, place);
      else {
        const broken = sources.broken?.find((b) => b.path === item.path);
        if (broken) {
          problems.push(`${item.path}: ${broken.reason}`);
          failed.push({ to: item.path, reason: broken.reason });
          continue;
        }
        const record =
          sources.records.find((r) => r.path === item.path)?.record ?? startedRecord(item.path);
        if (!record) {
          problems.push(`${item.path} has no record yet: make the item first`);
          failed.push({ to: item.path, reason: "it has no record yet", noRecord: true });
          continue;
        }
        got = withItem(item.path, record, uploads, place);
      }
    } catch (error) {
      problems.push(`${item.path}: ${whyUnread(error)}`);
      failed.push({ to: item.path, reason: whyUnread(error) });
      continue;
    }
    for (const [file, st] of got.files) files[file] = [...(files[file] ?? []), st];
    absent.push(...got.absent);
    worked.push(item.path);
  }
  return { files, absent, problems, places: worked, failed };
};
