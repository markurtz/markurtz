// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Editing pictures only the cloud has, with no folder here: the collected changes to their public
 * facts, worked out against the record (or the client gallery's gallery.json), then written there
 * and stamped into their web copies on the media host, so a download says what the page says.
 *
 * What the cloud never holds stays with the files: the exact place (latitude and longitude), a
 * camera's own fields and its raw time. A change to one of those is refused with why. A client
 * gallery keeps only tags, the town and the time.
 *
 * @module
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { keys, type Gallery, type Photo } from "@markurtz/media-contract/gallery";
import { filmFile, hdrFile, imageFile, posterFile } from "@markurtz/media-contract/files";
import {
  fileKey,
  type MediaRecord,
  RELEASES,
  type RecordFile,
  recordSchema,
  TAKEN,
  TAG_GROUPS,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { publicPath, publicPaths, tagLeaf, unreleased } from "@markurtz/media-contract/tags";
import { learnTags } from "../../catalog/labels.ts";
import { itemOf, readRecord, withRun, writeRecord } from "../../catalog/records.ts";
import type { Facts } from "../../meta/facts.ts";
import { exifDate, hundredthsOf } from "../../meta/times.ts";
import { clientFromEnv, readJson, writeJson } from "../../shared/client.ts";
import type { ExifTool } from "../../shared/exiftool.ts";
import { byOf, InputError, type Job } from "../../shared/job.ts";
import { andList } from "../../shared/words.ts";
import { STAGED_ENV, stoppable, storageFromEnv, type Storage } from "../../storage.ts";
import { resorted } from "../../sync/gallery.ts";
import { sharedArgs, versionFor } from "../../sync/make/image.ts";
import { publishedMore, publishedOf } from "../../sync/send.ts";
import { photoFacts, recordFacts } from "../albums/media.ts";
import type { AlbumId, Change, FactValue } from "../albums/types.ts";

/** The facts a picture only the cloud has can change, in the order a review shows them. */
export const CLOUD_FACTS = [
  "who",
  "what",
  "scene",
  "title",
  "headline",
  "caption",
  "alt",
  "town",
  "state",
  "country",
  "countryCode",
  "taken",
  "zone",
  "creator",
  "credit",
  "copyright",
  "release",
] as const;

/** A fact the cloud keeps. */
export type CloudFact = (typeof CLOUD_FACTS)[number];

/** The facts that put a client gallery photo in its place in the day. */
const RESORTS: ReadonlySet<string> = new Set(["scene", "taken"]);

/** The facts a client gallery keeps of a photo. */
const GALLERY_FACTS: ReadonlySet<CloudFact> = new Set(["who", "what", "scene", "town", "taken"]);

/** Why a fact the cloud doesn't keep can't change there. */
const NEEDS_FILE: Readonly<Record<string, string>> = {
  lat: "the exact place needs the picture's own file: attach its folder",
  lon: "the exact place needs the picture's own file: attach its folder",
};

/** Where the cloud's side of an album lives, and how to reach it. */
export interface CloudPlace {
  /** The media host, where an item's web copies are. */
  readonly media: () => Storage;
  /** The client galleries' bucket. */
  readonly client: () => Storage;
  /** Stamps the facts into web copies. */
  readonly tool: ExifTool;
}

/**
 * The cloud's place, as .env names it. Public pictures have one host, so only the client bucket
 * follows Dev; work on a public album is refused with Dev on before it gets here. What the site
 * shows goes out only through Publish, so a public picture's stamped copies wait in the staging
 * folder (see {@link STAGED_ENV}): without one, nothing is written.
 */
export const placeFromEnv = (tool: ExifTool, dev: boolean): CloudPlace => ({
  media: () => {
    if (!process.env[STAGED_ENV])
      throw new InputError(
        "a public picture's copies wait in the staging folder for Publish, and none is set: start the Site manager with manage",
      );
    return storageFromEnv();
  },
  client: () => clientFromEnv(dev).storage,
  tool,
});

/** One fact of one picture that changes. */
export interface FactChange {
  readonly field: CloudFact;
  readonly from: string;
  readonly to: string;
}

/** One picture's changes. */
export interface PictureChange {
  /** The record's file number, or the gallery's photo id. */
  readonly entry: string;
  readonly name: string;
  readonly fingerprint?: string;
  readonly changes: readonly FactChange[];
  /** Its facts as they were, by field, for an undo and a write back. */
  readonly was: Readonly<Record<string, FactValue>>;
  /** Its facts as they will be, by the fields that change. */
  readonly now: Readonly<Record<string, FactValue>>;
}

/** A cloud edit worked out: what changes, and what it was worked out against. */
export interface CloudPlan {
  readonly album: AlbumId;
  readonly kind: "record" | "gallery";
  readonly title: string;
  readonly pictures: readonly PictureChange[];
  /** The record or gallery.json as read, to refuse a write over one changed since. */
  readonly was: string;
  /** What it will be. */
  readonly next: MediaRecord | Gallery;
  /** Tags the site's lists don't have yet. */
  readonly newTags: readonly string[];
}

/** A fact's value as a review shows it. */
export const factText = (v: FactValue): string =>
  v === undefined ? "" : typeof v === "string" ? v : v.join("; ");

/**
 * A fact's value as history and the waiting list keep it: an empty fact as "" (or no tags), since
 * JSON leaves out a value that is missing, and an undo or write back must clear it.
 */
export const stored = (field: string, v: FactValue): FactValue =>
  v ?? (TAG_GROUPS.includes(field as TagGroup) ? [] : "");

/** Whether two values are the same. */
const same = (a: FactValue, b: FactValue): boolean => factText(a) === factText(b);

/** A picture's facts as the cloud has them, by the facts the cloud keeps. */
export const cloudValues = (facts: Facts): Record<CloudFact, FactValue> =>
  Object.fromEntries(
    CLOUD_FACTS.map((f) => [f, (facts as unknown as Record<string, FactValue>)[f]]),
  ) as Record<CloudFact, FactValue>;

/** Refuses a fact the cloud doesn't keep, saying what it needs. */
const refuse = (field: string): never => {
  throw new InputError(NEEDS_FILE[field] ?? `${field} needs the picture's own file`);
};

/**
 * A picture's facts with the changes made, in order: `set` replaces a fact (none clears it), `add`
 * and `remove` take a tag (`who|Family|Ana`) on or off.
 *
 * @throws InputError for a fact the cloud doesn't keep.
 */
export const applyChanges = (
  values: Readonly<Record<CloudFact, FactValue>>,
  changes: readonly Pick<Change, "set" | "add" | "remove">[],
  keeps: (fact: CloudFact) => boolean = () => true,
): Record<CloudFact, FactValue> => {
  const out: Record<string, FactValue> = { ...values };
  const kept = (field: string): CloudFact => {
    if (!(CLOUD_FACTS as readonly string[]).includes(field) || !keeps(field as CloudFact))
      refuse(field);
    return field as CloudFact;
  };
  for (const c of changes) {
    for (const [field, value] of Object.entries(c.set)) {
      const fact = kept(field);
      out[fact] = TAG_GROUPS.includes(fact as TagGroup)
        ? publicPaths(value === undefined ? [] : typeof value === "string" ? [value] : value)
        : typeof value === "string" && value.trim()
          ? value.trim()
          : undefined;
    }
    for (const [tags, on] of [
      [c.add, true],
      [c.remove, false],
    ] as const)
      for (const tag of tags) {
        const at = tag.indexOf("|");
        const group = kept(tag.slice(0, at));
        const typed = tag.slice(at + 1);
        if (at < 1 || !typed || !TAG_GROUPS.includes(group as TagGroup))
          throw new InputError(`${tag} isn't a tag such as who|Family|Ana`);
        // A record keeps tags as pages show them: Lightroom's organizing levels left out.
        const path = publicPath(typed);
        if (!path) continue;
        const own = (out[group] ?? []) as readonly string[];
        out[group] = on ? [...new Set([...own, path])] : own.filter((t) => t !== path);
      }
  }
  return out as Record<CloudFact, FactValue>;
};

/** A capture time as a record keeps it, from the facts' time and zone. */
const takenOf = (name: string, taken: FactValue, zone: FactValue): string | undefined => {
  if (taken === undefined) return undefined;
  const text = `${factText(taken).replace(" ", "T")}${factText(zone)}`;
  if (!TAKEN.test(text))
    throw new InputError(
      `${name}: a time is YYYY-MM-DD HH:MM:SS, and a zone +HH:MM, not ${factText(taken)} ${factText(zone)}`.trim(),
    );
  return text;
};

/** A string fact, if set. */
const text = (v: FactValue): string | undefined => (typeof v === "string" ? v : undefined);

/** A record file with new facts. */
export const fileWith = (f: RecordFile, v: Readonly<Record<CloudFact, FactValue>>): RecordFile => {
  const out: Record<string, unknown> = { ...f };
  const put = (key: string, value: unknown): void => {
    if (value === undefined) delete out[key];
    else out[key] = value;
  };
  for (const key of ["title", "headline", "caption", "alt", "creator", "credit", "copyright"])
    put(key, text(v[key as CloudFact]));
  const release = text(v.release);
  if (release !== undefined && !(RELEASES as readonly string[]).includes(release))
    throw new InputError(`${f.name}: a release is ${RELEASES.join(", ")}, not ${release}`);
  put("release", release);
  put("taken", takenOf(f.name, v.taken, v.zone));
  const place = {
    ...(text(v.town) ? { town: text(v.town) } : {}),
    ...(text(v.state) ? { state: text(v.state) } : {}),
    ...(text(v.country) ? { country: text(v.country) } : {}),
    ...(text(v.countryCode) ? { code: text(v.countryCode)?.toUpperCase() } : {}),
  };
  // The pin is the town's center: kept while the town stays, dropped (for Fill in) when it moves.
  const old = f.place;
  const moved =
    old?.town !== place.town || old?.state !== place.state || old?.country !== place.country;
  put(
    "place",
    Object.keys(place).length
      ? { ...place, ...(old?.pin && !moved ? { pin: old.pin } : {}) }
      : undefined,
  );
  const tags = Object.fromEntries(
    TAG_GROUPS.flatMap((g) => {
      const own = (v[g] ?? []) as readonly string[];
      return own.length ? [[g, [...own]]] : [];
    }),
  );
  put("tags", Object.keys(tags).length ? tags : undefined);
  return out as RecordFile;
};

/** A client gallery photo with new facts: its tags, town and wall time. */
export const photoWith = (p: Photo, v: Readonly<Record<CloudFact, FactValue>>): Photo => {
  const out: Record<string, unknown> = { ...p };
  for (const g of TAG_GROUPS) {
    const own = (v[g] ?? []) as readonly string[];
    if (own.length) out[g] = [...own];
    else delete out[g];
  }
  const town = text(v.town);
  if (town === undefined) delete out["where"];
  else out["where"] = town;
  const taken = takenOf(p.file, v.taken, undefined);
  if (taken !== undefined) out["taken"] = taken;
  return out as unknown as Photo;
};

/** The facts that differ, in the review's order. */
const diffOf = (
  was: Readonly<Record<CloudFact, FactValue>>,
  now: Readonly<Record<CloudFact, FactValue>>,
): FactChange[] =>
  CLOUD_FACTS.filter((f) => !same(was[f], now[f])).map((field) => ({
    field,
    from: factText(was[field]),
    to: factText(now[field]),
  }));

/** The changes for one entry of an album: the targets that name it and have no file here. */
const changesFor = (album: AlbumId, entry: string, changes: readonly Change[]): Change[] =>
  changes.filter((c) =>
    c.targets.some(
      (t) => !t.ref.files.length && t.ref.cloud?.album === album && t.ref.cloud.entry === entry,
    ),
  );

/** A plan's title: what it changes, and of how many pictures. */
const titleOf = (pictures: readonly PictureChange[]): string => {
  const fields = [...new Set(pictures.flatMap((p) => p.changes.map((c) => c.field)))];
  const what = fields.length > 3 ? `${fields.length} facts` : andList(fields);
  const of =
    pictures.length === 1 ? (pictures[0] as PictureChange).name : `${pictures.length} pictures`;
  return `On the site: ${what} for ${of}`;
};

/**
 * Works out what collected changes do to the pictures of one album that only the cloud has: those
 * of each change's targets with no local file and this album's cloud copy. Nothing is written.
 *
 * @throws InputError for an album with no record or gallery, a fact the cloud doesn't keep, a
 *   record the changes would leave wrong (a picture that is live needs its alt text), a person
 *   named with no model release on a live picture, or changes that change nothing.
 */
export const planCloud = async (
  album: AlbumId,
  changes: readonly Change[],
  place: CloudPlace,
): Promise<CloudPlan> => {
  const item = itemOf(album);
  const pictures: PictureChange[] = [];
  const work = (
    entry: string,
    name: string,
    fingerprint: string | undefined,
    facts: Facts,
    keeps?: (f: CloudFact) => boolean,
  ): Record<CloudFact, FactValue> | undefined => {
    const own = changesFor(item.path, entry, changes);
    if (!own.length) return undefined;
    const was = cloudValues(facts);
    const now = applyChanges(was, own, keeps);
    const diff = diffOf(was, now);
    if (!diff.length) return undefined;
    pictures.push({
      entry,
      name,
      ...(fingerprint === undefined ? {} : { fingerprint }),
      changes: diff,
      was: Object.fromEntries(diff.map((d) => [d.field, stored(d.field, was[d.field])])),
      now: Object.fromEntries(diff.map((d) => [d.field, stored(d.field, now[d.field])])),
    });
    return now;
  };
  if (item.kind === "gallery") {
    const storage = place.client();
    const gallery = await readJson<Gallery>(storage, keys.gallery(item.slug));
    if (!gallery) throw new InputError(`${item.path} has no gallery in ${storage.name}`);
    const photos = gallery.photos.map((p) => {
      const now = work(p.id, p.file, p.fp, photoFacts(p), (f) => GALLERY_FACTS.has(f));
      return now ? photoWith(p, now) : p;
    });
    if (!pictures.length) throw new InputError("no change to the site");
    // A new time or Scene moves a photo in the day, or into another part of it.
    const moves = pictures.some((p) => p.changes.some((c) => RESORTS.has(c.field)));
    return {
      album: item.path,
      kind: "gallery",
      title: titleOf(pictures),
      pictures,
      was: JSON.stringify(gallery),
      next: moves ? resorted({ ...gallery, photos }) : { ...gallery, photos },
      newTags: [],
    };
  }
  const record = readRecord(item.path);
  if (!record) throw new InputError(`${item.path} isn't on the site yet`);
  const files = record.files.map((f) => {
    const now = work(String(f.n), f.name, f.fingerprint, recordFacts(f));
    return now ? fileWith(f, now) : f;
  });
  if (!pictures.length) throw new InputError("no change to the site");
  const next = { ...record, files };
  const checked = recordSchema.safeParse(next);
  if (!checked.success)
    throw new InputError(
      checked.error.issues
        .map((i) => {
          const at = i.path[0] === "files" ? files[i.path[1] as number] : undefined;
          return `${at ? at.name : item.path}: ${i.message}`;
        })
        .join("; "),
    );
  const changed = new Set(pictures.map((p) => p.entry));
  // A page never names a person with no model release.
  const unsigned = files.filter(
    (f) => changed.has(String(f.n)) && !f.draft && !record.draft && unreleased(f).length,
  );
  if (unsigned.length)
    throw new InputError(
      `${unsigned.map((f) => `${f.name} names ${andList(unreleased(f).map(tagLeaf))}`).join("; ")} with no model release: set its release, or keep it a draft`,
    );
  const added = TAG_GROUPS.flatMap((group) =>
    files
      .filter((f) => changed.has(String(f.n)))
      .flatMap((f) => (f.tags?.[group] ?? []).map((name) => ({ group, name }))),
  );
  return {
    album: item.path,
    kind: "record",
    title: titleOf(pictures),
    pictures,
    was: JSON.stringify(record),
    next,
    newTags: learnTags(added, true),
  };
};

/** The tags a web copy's facts are written over: each is cleared first, then set again. */
const CLEARED = [
  "XMP-photoshop:City",
  "XMP-photoshop:State",
  "XMP-photoshop:Country",
  "XMP-iptcCore:CountryCode",
  "XMP-dc:Title",
  "XMP-photoshop:Headline",
  "XMP-dc:Description",
  "XMP-iptcCore:AltTextAccessibility",
  "XMP-dc:Creator",
  "XMP-photoshop:Credit",
  "XMP-dc:Rights",
  "XMP-xmpRights:WebStatement",
  "XMP-xmp:CreatorTool",
  "XMP-lr:HierarchicalSubject",
  "XMP-dc:Subject",
  "XMP-iptcExt:PersonInImage",
];

/** The tags of a picture's copy that say when it was taken, and who made it. */
const IMAGE_CLEARED = [
  "ExifIFD:DateTimeOriginal",
  "ExifIFD:SubSecTimeOriginal",
  "ExifIFD:OffsetTimeOriginal",
  "IFD0:Artist",
  "IFD0:Copyright",
];

/**
 * The exiftool arguments that stamp a record file's facts into its web copies, over what they
 * said: the same facts a sync writes, and nothing the cloud doesn't keep.
 */
export const restampArgs = (f: RecordFile): string[] => {
  const facts = recordFacts(f);
  const more = publishedMore(f);
  const args: string[] = [];
  const put = (tag: string, value: string | undefined): void => {
    if (value !== undefined) args.push(`-${tag}=${value}`);
  };
  const time = facts.taken;
  if (f.kind === "video") {
    args.push("-XMP-exif:DateTimeOriginal=");
    if (time) put("XMP-exif:DateTimeOriginal", `${exifDate(time)}${facts.zone ?? ""}`);
  } else {
    args.push(...IMAGE_CLEARED.map((t) => `-${t}=`));
    if (time) {
      put("ExifIFD:DateTimeOriginal", exifDate(time));
      put("ExifIFD:SubSecTimeOriginal", hundredthsOf(time));
      put("ExifIFD:OffsetTimeOriginal", facts.zone);
    }
    put("IFD0:Artist", facts.creator);
    put("IFD0:Copyright", facts.copyright);
  }
  return [...CLEARED.map((t) => `-${t}=`), ...args, ...sharedArgs(facts, more)];
};

/** A record file's web copies on the media host, with their media type: an HDR picture's HDR ones too. */
export const copiesOf = (path: string, f: RecordFile): { key: string; type: string }[] => {
  const at = fileKey(path, f.n);
  if (f.kind === "image") {
    const widths = f.widths ?? [];
    return [
      ...widths.map((w) => ({ key: imageFile(at, f.version, w), type: "image/webp" })),
      ...(f.hdr ? widths : []).map((w) => ({ key: hdrFile(at, f.version, w), type: "image/jpeg" })),
    ];
  }
  if (f.kind === "video")
    return (f.copies ?? []).map((c) => ({ key: filmFile(at, f.version, c), type: "video/mp4" }));
  return [];
};

/** What a cloud edit did. */
export interface CloudWritten {
  readonly album: AlbumId;
  /** How many pictures changed. */
  readonly written: number;
  /** How many web copies were stamped again. */
  readonly stamped: number;
  /** Copies that couldn't be stamped, with why: the record changed, the copy keeps old facts. */
  readonly failed: readonly string[];
  /** The files whose copies keep their old facts, by entry, to stamp again. */
  readonly unstamped: readonly string[];
}

/**
 * Writes a cloud edit: the record (with a run saying so) or gallery.json, then each changed
 * picture's web copies, fetched, stamped and sent back.
 *
 * @throws InputError when the record or gallery changed since the plan.
 */
export const writeCloud = async (
  plan: CloudPlan,
  place: CloudPlace,
  job: Job = {},
): Promise<CloudWritten> => {
  const done = (stamped: number, failed: string[]): CloudWritten => ({
    album: plan.album,
    written: plan.pictures.length,
    stamped,
    failed,
    unstamped: [],
  });
  if (plan.kind === "gallery") {
    const storage = place.client();
    const slug = itemOf(plan.album).slug;
    const now = await readJson<Gallery>(storage, keys.gallery(slug));
    if (JSON.stringify(now) !== plan.was)
      throw new InputError(`${plan.album} changed since the preview: preview it again`);
    // A client's copies carry no facts: gallery.json is all there is.
    await writeJson(storage, keys.gallery(slug), plan.next);
    return done(0, []);
  }
  const now = readRecord(plan.album);
  if (JSON.stringify(now) !== plan.was)
    throw new InputError(`${plan.album}'s record changed since the preview: preview it again`);
  const next = plan.next as MediaRecord;
  if (plan.newTags.length)
    learnTags(
      plan.newTags.map((t) => {
        const at = t.indexOf("|");
        return { group: t.slice(0, at) as TagGroup, name: t.slice(at + 1) };
      }),
      false,
    );
  const entries = new Set(plan.pictures.map((p) => p.entry));
  const stamp = await stampCopies(
    plan.album,
    next.files.filter((f) => entries.has(String(f.n))),
    place,
    job,
    // Only what the copies say needs them stamped: a release, say, leaves them as they are.
    (f) => {
      const was = (now as MediaRecord).files.find((x) => x.n === f.n);
      return was === undefined || publishedOf(was) !== publishedOf(f);
    },
  );
  // Stamping a film can take minutes: a record changed meanwhile isn't written over.
  if (JSON.stringify(readRecord(plan.album)) !== plan.was)
    throw new InputError(
      `${plan.album}'s record changed while its copies were stamped: preview it again`,
    );
  writeRecord(
    plan.album,
    withRun(
      withVersions(next, stamp.versions),
      byOf(job, "cloud edit"),
      plan.pictures.map((p) => `${p.name}: ${andList(p.changes.map((c) => c.field))}`),
    ),
  );
  return { ...done(stamp.stamped, stamp.failed), unstamped: stamp.unstamped };
};

/**
 * The version of a file's stamped copies: from the version they were made with, which names the
 * file and the way its copies were made, and what they say now. It is never one a sync gives, so
 * a sync from the file's folder makes its copies afresh, the way copies are made then.
 */
export const stampedVersion = (f: RecordFile): string =>
  versionFor(f.version, `stamped\n${publishedOf(f)}`);

/** A record with some files' versions changed. */
const withVersions = (record: MediaRecord, versions: ReadonlyMap<number, string>): MediaRecord => ({
  ...record,
  files: record.files.map((f) => {
    const version = versions.get(f.n);
    return version === undefined ? f : { ...f, version };
  }),
});

/** What stamping some files' web copies did. */
interface Stamped {
  stamped: number;
  readonly failed: string[];
  /** The files whose copies keep their old facts, by entry. */
  readonly unstamped: string[];
  /** The new version of each file whose copies were all stamped, by number. */
  readonly versions: Map<number, string>;
}

/**
 * Stamps files' facts into their web copies. A copy's name carries its version and the host keeps
 * it as never changing, so stamped copies go up under a new version ({@link stampedVersion}; the
 * old ones stay till host upkeep cleans them); a file takes its new version only once every copy
 * is up. Stop leaves the rest unstamped, said as such, so a run never stops half told.
 *
 * @param needs Whether a file's copies need stamping: every file named, unless told.
 */
const stampCopies = async (
  path: string,
  files: readonly RecordFile[],
  place: CloudPlace,
  job: Job,
  needs: (f: RecordFile) => boolean = () => true,
): Promise<Stamped> => {
  const out: Stamped = { stamped: 0, failed: [], unstamped: [], versions: new Map() };
  const storage = stoppable(place.media(), job.signal);
  const dir = mkdtempSync(join(tmpdir(), "media-stamp-"));
  try {
    for (const f of files) {
      const from = copiesOf(path, f);
      if (!from.length || !needs(f)) continue;
      const version = stampedVersion(f);
      const to = copiesOf(path, { ...f, version });
      const args = restampArgs(f);
      let whole = true;
      for (const [i, copy] of from.entries()) {
        if (job.signal?.aborted) {
          out.failed.push(`${copy.key}: stopped before it was stamped`);
          whole = false;
          continue;
        }
        /* oxlint-disable no-await-in-loop -- one copy at a time: films are large */
        try {
          const bytes = await storage.bytes(copy.key);
          if (!bytes) throw new Error("it isn't on the host");
          const file = join(dir, basename(copy.key));
          writeFileSync(file, bytes);
          const { err } = await place.tool.run(["-q", "-m", "-overwrite_original", ...args, file]);
          if (/^Error/m.test(err)) throw new Error(err.trim());
          const target = to[i] as { key: string; type: string };
          await storage.put(target.key, { path: file }, target.type);
          out.stamped += 1;
        } catch (error) {
          out.failed.push(`${copy.key}: ${(error as Error).message}`);
          whole = false;
        }
      }
      const key = fileKey(path, f.n);
      if (whole && f.kind === "video" && job.signal?.aborted) {
        // The new version is whole only with its poster: without it the record keeps the old.
        out.failed.push(`${posterFile(key, f.version)}: stopped before it was moved`);
        whole = false;
      } else if (whole && f.kind === "video") {
        // A film's poster carries no facts: it moves to the new version as it is.
        try {
          const bytes = await storage.bytes(posterFile(key, f.version));
          if (!bytes) throw new Error("it isn't on the host");
          const file = join(dir, `poster-${f.n}.jpg`);
          writeFileSync(file, bytes);
          await storage.put(posterFile(key, version), { path: file }, "image/jpeg");
        } catch (error) {
          out.failed.push(`${posterFile(key, f.version)}: ${(error as Error).message}`);
          whole = false;
        }
      }
      /* oxlint-enable no-await-in-loop */
      if (whole) out.versions.set(f.n, version);
      else out.unstamped.push(String(f.n));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
};

/**
 * Stamps again the copies of a record's files that still say what they said before a cloud edit.
 *
 * @param entries The files, by number: those a cloud edit couldn't stamp.
 */
export const stampAgain = async (
  album: AlbumId,
  entries: readonly string[],
  place: CloudPlace,
  job: Job = {},
): Promise<CloudWritten> => {
  const record = readRecord(album);
  if (!record) throw new InputError(`${album} isn't on the site yet`);
  const files = record.files.filter((f) => entries.includes(String(f.n)));
  const was = JSON.stringify(record);
  const stamp = await stampCopies(album, files, place, job);
  // Stamping a film can take minutes: a record changed meanwhile isn't written over.
  if (JSON.stringify(readRecord(album)) !== was)
    throw new InputError(
      `${album}'s record changed while its copies were stamped: stamp them again`,
    );
  if (stamp.versions.size)
    writeRecord(
      album,
      withRun(withVersions(record, stamp.versions), byOf(job, "cloud edit"), [
        `stamped ${stamp.versions.size} ${stamp.versions.size === 1 ? "file" : "files"} again`,
      ]),
    );
  return {
    album,
    written: stamp.versions.size,
    stamped: stamp.stamped,
    failed: stamp.failed,
    unstamped: stamp.unstamped,
  };
};
