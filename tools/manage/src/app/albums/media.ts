// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's media, cloud first: what its record (or client gallery) holds, merged with the files
 * of the folders attached to it, matched by the fingerprint sync uses (else by file name, as sync
 * does). Each picture says where it is, and how the next Sync changes it against the site.
 *
 * @module
 */

import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { filmFile } from "@markurtz/media-contract/files";
import { fileKey, type MediaRecord, type RecordFile } from "@markurtz/media-contract/records";
import { itemOf } from "../../catalog/records.ts";
import { type FileEdit, factsWith } from "../../meta/edit.ts";
import type { Facts } from "../../meta/facts.ts";
import { kindOf } from "../../meta/files.ts";
import { WIDTHS } from "../../sync/make/image.ts";
import { isTicked, printsOf, readTicked, tellAside, type TickedList } from "../../sync/ticked.ts";
import { CACHE_DIR } from "../cache.ts";
import { checkStop, type Job } from "../../shared/job.ts";
import { type FolderView, type Scanner, scanFolder, type Stack } from "../scan.ts";
import type { Status } from "../status.ts";
import { foldersOf, isIn, type Local, routesOf } from "./local.ts";
import type {
  AlbumId,
  AlbumMedia,
  CloudEntry,
  Mark,
  Need,
  Picture,
  PictureCounts,
  PictureStanding,
} from "./types.ts";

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

/** A gap as sync names it ("no time zone"), as the panel's Need, or none for another reason. */
const NEEDS_OF: Readonly<Record<string, Need>> = {
  "no time": "time",
  "no time zone": "zone",
  "no place": "place",
  "no alt text": "words",
};

/** How a picture with local files stands, from its status with the album. */
const standingOf = (
  status: Status | undefined,
  why: readonly string[],
  ticked: boolean,
): PictureStanding => {
  if (status === "blocked") {
    const needs = why.flatMap((w) => NEEDS_OF[w] ?? []);
    const other = why.filter((w) => NEEDS_OF[w] === undefined);
    return {
      state: "blocked",
      ticked,
      ...(needs.length ? { needs } : {}),
      ...(other.length ? { why: other } : {}),
    };
  }
  if (status === "ready" || status === "changed" || status === "missing")
    return { state: "up", ticked };
  if (status === "public" || status === "client" || status === "draft")
    return { state: "on", ticked };
  return { state: "off", ticked, off: status === "deselected" ? "leaving" : "unticked" };
};

/** The facts a held edit changed, as `from` marks them. */
const fromOf = (was: Facts, now: Facts): Picture["from"] => {
  const keys = (Object.keys(now) as (keyof Facts)[]).filter(
    (k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]),
  );
  return keys.length ? Object.fromEntries(keys.map((k) => [k, "held" as const])) : undefined;
};

/** Files a hidden name keeps out that no one means as a picture: the Mac's, the app's own. */
const QUIET = /^(\.DS_Store|\._.*|Icon\r|\.media\.yaml)$|_original$/u;

/**
 * Every file in some folders, hidden ones too (but the Mac's own and the app's caches), by their
 * path from the folder that holds them.
 */
const filesIn = (roots: readonly string[]): { file: string; name: string }[] => {
  const out: { file: string; name: string }[] = [];
  for (const root of roots) {
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const at = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== CACHE_DIR) walk(at);
        } else if (!QUIET.test(e.name)) out.push({ file: at, name: relative(root, at) });
      }
    };
    walk(root);
  }
  return out;
};

/** The counts of some pictures' standings. */
const countsOf = (pictures: readonly Picture[]): PictureCounts => {
  const n = (test: (p: Picture) => boolean): number => pictures.filter(test).length;
  return {
    ticked: n((p) => p.standing.ticked),
    on: n((p) => p.standing.state === "on"),
    up: n((p) => p.standing.state === "up"),
    blocked: n((p) => p.standing.state === "blocked"),
    off: n((p) => p.standing.state === "off"),
    missing: n((p) => p.standing.missing === true),
  };
};

/** An item's ticked list, or none ticked while its record can't be read. */
const readOr = (read: () => TickedList): TickedList => {
  try {
    return read();
  } catch {
    return { version: 1, stamp: "", ticked: [], from: "new" };
  }
};

/**
 * An album's media: the cloud's entries merged with the stacks of its connected folders.
 *
 * @param local The local settings: the album's folders, and every folder to pair files across.
 * @param held The edits held for Publish of the album's files, laid over their facts.
 */
export const albumMedia = async (
  scanner: Scanner,
  local: Local,
  id: AlbumId,
  side: CloudSide,
  job: Job = {},
  held: readonly FileEdit[] = [],
): Promise<AlbumMedia & { attention: number }> => {
  const folders = local.albums[id]?.map((f) => f.path) ?? [];
  // A folder inside another of the album's is read with it.
  const outer = folders.filter((f) => !folders.some((o) => o !== f && isIn(f, o)));
  const connected = outer.filter((f) => existsSync(f));
  const routes = routesOf(local);
  /** Whether a stack's folder goes to this album: its nearest folder of the settings decides. */
  const ours = (stack: Stack): boolean => routes(dirname(stack.id)).some((r) => r.item === id);
  // A gallery whose host can't be read shows what the folders hold, unchecked, and says why.
  let cloudFailed: string | undefined;
  const cloud = await cloudOf(id, side).catch((error: unknown) => {
    cloudFailed = (error as Error).message.split("\n")[0] ?? "it couldn't be read";
    return [];
  });
  const item = itemOf(id);
  // A gallery with no list yet starts with the photos it has; an album, with its page's. One
  // whose record can't be read shows none ticked, and its list waits until it can be.
  const ticked: TickedList = readOr(() =>
    readTicked(
      item.path,
      item.kind === "gallery"
        ? () => cloud.map((c) => ({ fingerprint: c.entry.fingerprint, name: c.entry.name }))
        : undefined,
    ),
  );
  // The album's folders are read as one: a stack with files in two of them is one picture, and a
  // picture of the album's record is missing only when none of them has it.
  const views: FolderView[] = [];
  if (connected.length) {
    checkStop(job);
    views.push(await scanFolder(scanner, connected, foldersOf(local), job, routes, held));
  }
  const byPrint = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const [i, c] of cloud.entries()) {
    if (c.entry.fingerprint) byPrint.set(c.entry.fingerprint, i);
    byName.set(c.entry.name.toLowerCase(), i);
  }
  const used = new Set<number>();
  const pictures: Picture[] = [];
  // What the folders hold, by their pixels: a picture of the site's that is among them is never
  // taken for another file of its name (two cameras, a counter rolled over).
  const here = printsOf(views.flatMap((v) => v.stacks));
  /** The site's entry of a name, unless its own picture is in the folders under another. */
  const named = (file: string): number | undefined => {
    const i = byName.get(basename(file).toLowerCase());
    const print = i === undefined ? undefined : cloud[i]?.entry.fingerprint;
    return print !== undefined && here.has(print) ? undefined : i;
  };
  const failed =
    views.flatMap((v) => v.unchecked).find((u) => u.to === id) ??
    (cloudFailed === undefined ? undefined : { reason: cloudFailed, noRecord: false });
  let attention = 0;
  // A folder beneath one of the album's that goes elsewhere is left out.
  for (const stack of views.flatMap((v) => v.stacks).filter(ours)) {
    const at =
      (stack.fingerprint === undefined ? undefined : byPrint.get(stack.fingerprint)) ??
      stack.files.map((f) => named(f.file)).find((n) => n !== undefined);
    const match = at === undefined || used.has(at) ? undefined : cloud[at];
    if (match) used.add(at as number);
    const own = stack.standings.find((s) => s.to === id);
    const status = own?.status;
    const mark = status === undefined ? undefined : MARKS[status];
    if (status !== undefined && NEEDS.has(status)) attention += 1;
    const files = stack.files.map((f) => f.file);
    const view = factsWith(stack.facts, files, held);
    const fingerprint = stack.fingerprint ?? match?.entry.fingerprint;
    const on = files.some((file) =>
      isTicked(
        ticked,
        { file, name: basename(file), ...(fingerprint ? { fingerprint } : {}) },
        here,
      ),
    );
    const from = fromOf(stack.facts, view);
    const small =
      kindOf(stack.id) === "image" && stack.width !== undefined && stack.width < WIDTHS[0];
    const stood = standingOf(status, own?.why ?? [], on);
    const standing = match ? { ...stood, staged: true as const } : stood;
    pictures.push({
      id: stack.id,
      where: match ? "both" : "local",
      facts: stack.facts,
      view,
      ...(from ? { from } : {}),
      ...(fingerprint ? { fingerprint } : {}),
      standing: small ? { ...standing, tooSmall: true } : standing,
      ...(stack.day === undefined ? {} : { day: stack.day }),
      ...(mark === undefined ? {} : { mark }),
      ...shapeOf(stack.width ? stack : (match?.entry ?? {})),
      stack,
      ...(match ? { cloud: match.entry } : {}),
      ...(status === undefined && !failed ? { outOf: "kind" as const } : {}),
    });
  }
  // Only on the site: a ticked one whose file is gone is flagged, once every folder is here to say.
  const allHere = folders.length > 0 && connected.length === outer.length;
  for (const [i, c] of cloud.entries())
    if (!used.has(i)) {
      // By its pixels, else its name: it has no file here to be known by.
      const on = isTicked(ticked, {
        name: c.entry.name,
        ...(c.entry.fingerprint ? { fingerprint: c.entry.fingerprint } : {}),
      });
      pictures.push({
        id: `${c.entry.ref.album}#${c.entry.ref.entry}`,
        where: "cloud",
        facts: c.facts,
        view: c.facts,
        ...(c.entry.fingerprint ? { fingerprint: c.entry.fingerprint } : {}),
        standing: on
          ? {
              state: "on",
              ticked: true,
              staged: true,
              ...(allHere ? { missing: true as const } : {}),
            }
          : { state: "off", ticked: false, off: "leaving", staged: true },
        // Unticked, it leaves at the next send, as one whose file is here does; ticked, it
        // stays whether or not its file is here: nothing comes off without an untick.
        ...(on ? {} : { mark: "leaving" as const }),
        ...dayOf(c.facts),
        ...shapeOf(c.entry),
        cloud: c.entry,
      });
    }
  const shown = new Set(
    views.flatMap((v) => v.stacks.flatMap((st) => st.files.map((f) => f.file))),
  );
  const skipped = filesIn(connected)
    .filter((f) => !shown.has(f.file) && kindOf(f.file) !== "sidecar")
    .map((f) => f.name)
    .toSorted();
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
    counts: countsOf(sorted),
    skipped: { count: skipped.length, names: skipped },
    ticked: { stamp: ticked.stamp, ...(tellAside(item.path) ? { restarted: true } : {}) },
    attention,
  };
};
