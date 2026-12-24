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
import { basename, dirname } from "node:path";
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { filmFile } from "@markurtz/media-contract/files";
import { fileKey, type MediaRecord, type RecordFile } from "@markurtz/media-contract/records";
import { itemOf } from "../../catalog/records.ts";
import type { Facts } from "../../meta/facts.ts";
import { checkStop, type Job } from "../../shared/job.ts";
import { type FolderView, type Scanner, scanFolder, type Stack } from "../scan.ts";
import type { Status } from "../status.ts";
import { foldersOf, isIn, type Local, routesOf } from "./local.ts";
import type { AlbumId, AlbumMedia, CloudEntry, Mark, Picture } from "./types.ts";

/** Where an album's cloud side comes from. */
export interface CloudSide {
  readonly records: readonly { readonly path: string; readonly record: MediaRecord }[];
  readonly gallery: (id: string) => Promise<Gallery | undefined>;
  /** A media host key's public address, for a film's copy to play; none where there is no host. */
  readonly url?: ((key: string) => string) | undefined;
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
    location: f.place?.name,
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
        ...(p.hdr ? { hdr: true as const } : {}),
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
      ...(f.hdr ? { hdr: true as const } : {}),
      ...(f.camera === undefined ? {} : { camera: f.camera }),
      ...(f.kind === "video" && side.url
        ? { film: side.url(filmFile(fileKey(item.path, f.n), f.version, 1080)) }
        : {}),
    };
    return { entry, facts: recordFacts(f) };
  });
};

/** A picture's shape: its local leader's size as shown, else the cloud copy's; none unknown. */
const shapeOf = (size: {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}): { width?: number; height?: number } =>
  size.width && size.height ? { width: size.width, height: size.height } : {};

/** A picture's day, from its facts. */
const dayOf = (facts: Facts): { day?: string } =>
  facts.taken ? { day: facts.taken.slice(0, 10) } : {};

/** Whether a name is on a skip list, in any case. */
const onSkipList = (skip: readonly string[], name: string): boolean =>
  skip.some((s) => s.toLowerCase() === name.toLowerCase());

/**
 * An album's media: the cloud's entries merged with the stacks of its connected folders.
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
  const folders = local.albums[id]?.map((f) => f.path) ?? [];
  // A folder inside another of the album's is read with it.
  const outer = folders.filter((f) => !folders.some((o) => o !== f && isIn(f, o)));
  const connected = outer.filter((f) => existsSync(f));
  const routes = routesOf(local);
  /** Whether a stack's folder goes to this album: its nearest folder of the settings decides. */
  const ours = (stack: Stack): boolean => routes(dirname(stack.id)).some((r) => r.item === id);
  const cloud = await cloudOf(id, side);
  // The album's folders are read as one: a stack with files in two of them is one picture, and a
  // picture of the album's record is missing only when none of them has it.
  const views: FolderView[] = [];
  if (connected.length) {
    checkStop(job);
    views.push(await scanFolder(scanner, connected, foldersOf(local), job, routes));
  }
  const byPrint = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const [i, c] of cloud.entries()) {
    if (c.entry.fingerprint) byPrint.set(c.entry.fingerprint, i);
    byName.set(c.entry.name.toLowerCase(), i);
  }
  const used = new Set<number>();
  const pictures: Picture[] = [];
  const failed = views.flatMap((v) => v.unchecked).find((u) => u.to === id);
  /**
   * Why a stack with no standing here is out: a file's name on its folder's skip list (that list
   * alone, so nothing else that keeps a file back reads as by hand), its folder left out of the
   * album, else its kind of file.
   */
  const outOf = (stack: Stack): "skip" | "folder" | "kind" => {
    const own = stack.files.flatMap((f) =>
      routes(dirname(f.file))
        .filter((r) => r.item === id)
        .map((r) => ({ r, name: basename(f.file) })),
    );
    if (own.some(({ r, name }) => onSkipList(r.skip, name))) return "skip";
    return own.some(({ r }) => r.off === true) ? "folder" : "kind";
  };
  let attention = 0;
  // A folder beneath one of the album's that goes elsewhere is left out.
  for (const stack of views.flatMap((v) => v.stacks).filter(ours)) {
    const at =
      (stack.fingerprint === undefined ? undefined : byPrint.get(stack.fingerprint)) ??
      stack.files
        .map((f) => byName.get(basename(f.file).toLowerCase()))
        .find((n) => n !== undefined);
    const match = at === undefined || used.has(at) ? undefined : cloud[at];
    if (match) used.add(at as number);
    const status = stack.standings.find((s) => s.to === id)?.status;
    const mark = status === undefined ? undefined : MARKS[status];
    if (status !== undefined && NEEDS.has(status)) attention += 1;
    pictures.push({
      id: stack.id,
      where: match ? "both" : "local",
      facts: stack.facts,
      ...(stack.day === undefined ? {} : { day: stack.day }),
      ...(mark === undefined ? {} : { mark }),
      ...shapeOf(stack.width ? stack : (match?.entry ?? {})),
      stack,
      ...(match ? { cloud: match.entry } : {}),
      ...(status === undefined && !failed ? { outOf: outOf(stack) } : {}),
    });
  }
  for (const [i, c] of cloud.entries())
    if (!used.has(i))
      pictures.push({
        id: `${c.entry.ref.album}#${c.entry.ref.entry}`,
        where: "cloud",
        facts: c.facts,
        ...dayOf(c.facts),
        ...shapeOf(c.entry),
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
    absent: views.flatMap((v) => v.absent).filter((a) => a.to === id),
    offline: outer.filter((f) => !connected.includes(f)),
    problems: views.flatMap((v) => v.problems),
    ...(failed
      ? {
          unchecked: failed.noRecord
            ? { reason: failed.reason, noRecord: true as const }
            : { reason: failed.reason },
        }
      : {}),
    unsure: views.flatMap((v) => [...v.unsure, ...v.kept]),
    duplicates: views.flatMap((v) => v.duplicates),
    attention,
  };
};
