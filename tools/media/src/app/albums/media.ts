// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's media, cloud first: what its record (or client gallery) holds, merged with the files
 * of the folders attached to it, matched by the fingerprint sync uses (else by file name, as sync
 * does). Each picture says where it is, and how the next Sync changes it against the site.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { basename } from "node:path";
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import type { MediaRecord, RecordFile } from "@markurtz/media-contract/records";
import { itemOf } from "../../catalog/records.ts";
import type { Facts } from "../../meta/facts.ts";
import { checkStop, type Job, partOf } from "../../shared/job.ts";
import { type FolderView, type Scanner, scanFolder } from "../scan.ts";
import type { Status } from "../status.ts";
import { foldersOf, type Local, routesOf } from "./local.ts";
import type { AlbumId, AlbumMedia, CloudEntry, Mark, Picture } from "./types.ts";

/** Where an album's cloud side comes from. */
export interface CloudSide {
  readonly records: readonly { readonly path: string; readonly record: MediaRecord }[];
  readonly gallery: (id: string) => Promise<Gallery | undefined>;
}

/** The statuses that need Mark: everything out of sync, and what is blocked. */
const NEEDS: ReadonlySet<Status> = new Set(["changed", "deselected", "missing", "blocked"]);

/** How the next Sync changes a file, by its status with the album. */
const MARKS: Partial<Record<Status, Mark>> = {
  ready: "new",
  changed: "changed",
  deselected: "leaving",
};

/** A capture time as the facts keep it, and its zone, from `YYYY-MM-DDTHH:MM:SS[±HH:MM]`. */
const timeOf = (taken: string | undefined): Pick<Facts, "taken" | "zone"> => {
  if (!taken) return {};
  const zone = taken.slice(19);
  return { taken: taken.slice(0, 19).replace("T", " "), ...(zone ? { zone } : {}) };
};

/** A record file's facts, as the cloud has them: no exact spot, no camera serial. */
export const recordFacts = (f: RecordFile): Facts => {
  const out: Facts = {
    ...timeOf(f.taken),
    who: [...(f.tags?.who ?? [])],
    what: [...(f.tags?.what ?? [])],
    scene: [...(f.tags?.scene ?? [])],
    keywords: [],
  };
  const more: Record<string, unknown> = {
    town: f.place?.town,
    state: f.place?.state,
    country: f.place?.country,
    countryCode: f.place?.code,
    title: f.title,
    headline: f.headline,
    caption: f.caption,
    alt: f.alt,
    creator: f.creator,
    credit: f.credit,
    copyright: f.copyright,
    release: f.release,
  };
  for (const [k, v] of Object.entries(more)) if (v !== undefined) Object.assign(out, { [k]: v });
  return out;
};

/** A client gallery photo's facts. */
export const photoFacts = (p: Photo): Facts => ({
  ...timeOf(p.taken),
  ...(p.where ? { town: p.where } : {}),
  who: [...(p.who ?? [])],
  what: [...(p.what ?? [])],
  scene: [...(p.scene ?? [])],
  keywords: [],
});

/** What the cloud has of an album, each entry with its facts. */
const cloudOf = async (
  id: AlbumId,
  side: CloudSide,
): Promise<{ entry: CloudEntry; facts: Facts }[]> => {
  if (id.startsWith("/")) return [];
  const item = itemOf(id);
  if (item.kind === "gallery") {
    const gallery = await side.gallery(item.slug);
    return (gallery?.photos ?? []).map((p) => ({
      entry: {
        ref: { album: item.path, entry: p.id },
        name: p.file,
        ...(p.fp ? { fingerprint: p.fp } : {}),
        kind: p.film ? ("video" as const) : ("image" as const),
        width: p.w,
        height: p.h,
      },
      facts: photoFacts(p),
    }));
  }
  const record = side.records.find((r) => r.path === item.path)?.record;
  if (!record) return [];
  return record.files.map((f) => {
    const entry: CloudEntry = {
      ref: { album: item.path, entry: String(f.n) },
      name: f.name,
      fingerprint: f.fingerprint,
      kind: f.kind,
      ...(f.width === undefined ? {} : { width: f.width }),
      ...(f.height === undefined ? {} : { height: f.height }),
      ...(f.draft || record.draft ? { draft: true } : {}),
      ...(f.preview === undefined ? {} : { preview: f.preview }),
    };
    return { entry, facts: recordFacts(f) };
  });
};

/** A picture's day, from its facts. */
const dayOf = (facts: Facts): { day?: string } =>
  facts.taken ? { day: facts.taken.slice(0, 10) } : {};

/**
 * An album's media: the cloud's entries merged with the stacks of its connected folders. A Local
 * only folder (an id that is a path) is read as it is, with no cloud side and no marks.
 *
 * @param local The local settings: the album's folders, and every folder to pair files across.
 */
export const albumMedia = async (
  scanner: Scanner,
  local: Local,
  id: AlbumId,
  side: CloudSide,
  job: Job = {},
): Promise<AlbumMedia & { attention: number }> => {
  const loose = id.startsWith("/");
  const folders = loose ? [id] : (local.albums[id]?.map((f) => f.path) ?? []);
  const connected = folders.filter((f) => existsSync(f));
  const cloud = await cloudOf(id, side);
  const views: FolderView[] = [];
  for (const [i, folder] of connected.entries()) {
    checkStop(job);
    // oxlint-disable-next-line no-await-in-loop -- one folder at a time, each on every exiftool
    const view = await scanFolder(
      scanner,
      folder,
      foldersOf(local),
      partOf(job, i, 1, connected.length),
      routesOf(local),
    );
    views.push(view);
  }
  const byPrint = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const [i, c] of cloud.entries()) {
    if (c.entry.fingerprint) byPrint.set(c.entry.fingerprint, i);
    byName.set(c.entry.name.toLowerCase(), i);
  }
  const used = new Set<number>();
  const pictures: Picture[] = [];
  let attention = 0;
  // An album's folders never nest, so no stack is read twice.
  for (const stack of views.flatMap((v) => v.stacks)) {
    const at = loose
      ? undefined
      : ((stack.fingerprint === undefined ? undefined : byPrint.get(stack.fingerprint)) ??
        stack.files
          .map((f) => byName.get(basename(f.file).toLowerCase()))
          .find((n) => n !== undefined));
    const match = at === undefined || used.has(at) ? undefined : cloud[at];
    if (match) used.add(at as number);
    const status = loose ? undefined : stack.standings.find((s) => s.to === id)?.status;
    const mark = status === undefined ? undefined : MARKS[status];
    if (status !== undefined && NEEDS.has(status)) attention += 1;
    pictures.push({
      id: stack.id,
      where: match ? "both" : "local",
      facts: stack.facts,
      ...(stack.day === undefined ? {} : { day: stack.day }),
      ...(mark === undefined ? {} : { mark }),
      stack,
      ...(match ? { cloud: match.entry } : {}),
    });
  }
  for (const [i, c] of cloud.entries())
    if (!used.has(i))
      pictures.push({
        id: `${c.entry.ref.album}#${c.entry.ref.entry}`,
        where: "cloud",
        facts: c.facts,
        ...dayOf(c.facts),
        cloud: c.entry,
      });
  const sorted = pictures.toSorted(
    (a, b) =>
      Number(!a.facts.taken) - Number(!b.facts.taken) ||
      (a.facts.taken ?? "").localeCompare(b.facts.taken ?? "") ||
      a.id.localeCompare(b.id),
  );
  return {
    album: id,
    pictures: sorted,
    absent: views.flatMap((v) => v.absent).filter((a) => loose || a.to === id),
    offline: folders.filter((f) => !connected.includes(f)),
    problems: views.flatMap((v) => v.problems),
    unsure: views.flatMap((v) => [...v.unsure, ...v.kept]),
    duplicates: views.flatMap((v) => v.duplicates),
    attention,
  };
};
