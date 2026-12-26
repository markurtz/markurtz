// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A file's entry in its item's record, from its facts. A picture or film keeps its time with its
 * zone, its town (never its own spot), its camera, its words and its tags, and a picture its
 * exposure; a PDF its pages, size and title; any other download its size and media type. The
 * file's words win; where it has none, the record keeps its own (set on the item).
 * Tags join by the run's mode.
 *
 * @module
 */

import {
  TAG_GROUPS,
  type FileKind,
  type ItemKind,
  type RecordFile,
  type MediaRecord,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { publicPaths, unreleased } from "@markurtz/media-contract/tags";
import { OWNER } from "@markurtz/media-contract/files";
import type { Facts, FileInfo } from "../meta/facts.ts";
import { recordName, softwareName } from "../catalog/gear.ts";
import type { Candidate } from "./match.ts";
import type { Probe } from "./make/video.ts";

/** How new tags join a file's own. */
export const TAG_MODES = ["add", "keep", "replace"] as const;

/** One of them. */
export type TagMode = (typeof TAG_MODES)[number];

/**
 * A file's tags with others joined in.
 *
 * @param mode add joins them; keep joins them only to a group the file has none in; replace
 *   makes them the file's tags.
 */
export const joinTags = (
  f: RecordFile,
  tags: readonly { group: TagGroup; name: string }[],
  mode: TagMode,
): RecordFile => {
  const out: Partial<Record<TagGroup, string[]>> = {};
  for (const g of TAG_GROUPS) {
    const own = mode === "replace" ? [] : [...(f.tags?.[g] ?? [])];
    const typed = tags.filter((t) => t.group === g).map((t) => t.name);
    const joined =
      mode === "keep" && own.length
        ? own
        : [...own, ...typed.filter((t) => !own.some((o) => o.toLowerCase() === t.toLowerCase()))];
    if (joined.length) out[g] = joined;
  }
  const { tags: _old, ...rest } = f;
  return Object.keys(out).length ? { ...rest, tags: out } : rest;
};

/** The license public pictures and films carry. */
export const PUBLIC_LICENSE = "CC BY-NC 4.0";

/** Where a public picture's or film's license is set out, written into its web copies. */
export const LICENSE_URLS: Readonly<Record<string, string>> = {
  [PUBLIC_LICENSE]: "https://creativecommons.org/licenses/by-nc/4.0/",
};

/** The license of what is mine alone: a talk's slides and picture, a post's, the site's own. */
const RESERVED_LICENSE = "All rights reserved";

/** The items whose pictures are not public photos: the site's own, a talk's and a post's. */
const RESERVED_ITEMS: ReadonlySet<ItemKind | undefined> = new Set(["home", "talk", "post"]);

/** The items whose pictures are no trip's, so they need no time or place: the same ones. */
const UNPLACED_ITEMS = RESERVED_ITEMS;

/**
 * The license a file starts with: public pictures and films carry CC BY-NC. The site's own
 * pictures (the brand), a talk's slides and picture and a post's pictures (the writing) are all
 * rights reserved. Papers stay as published and Lab downloads carry their project's own, so they
 * start with none.
 */
export const licenseFor = (item: ItemKind | undefined, kind: FileKind): string | undefined =>
  (kind === "image" || kind === "video") && !RESERVED_ITEMS.has(item)
    ? PUBLIC_LICENSE
    : RESERVED_ITEMS.has(item) && kind !== "file"
      ? RESERVED_LICENSE
      : undefined;

/** A file's license: the one its record keeps, else the one it starts with. */
const licenseOf = (
  kind: FileKind,
  before: RecordFile | undefined,
  item?: ItemKind,
): string | undefined => before?.license ?? licenseFor(item, kind);

/** The settings a picture was taken with, as exiftool gives them. */
export interface Exposure {
  readonly focal?: number;
  readonly aperture?: number;
  /** Seconds. */
  readonly seconds?: number;
  readonly iso?: number;
}

/** A file ready to sync: matched by its fingerprint, with all it says about itself. */
export interface Upload extends Candidate {
  readonly kind: FileKind;
  /** Its facts; a download that is neither picture, film nor PDF has none. */
  readonly facts: Facts;
  /** What exiftool said of the file; none for a download. */
  readonly info?: FileInfo | undefined;
  readonly exposure: Exposure;
  /** Its town's center, for the map. */
  readonly pin?: readonly [number, number] | undefined;
  /** What ffprobe said of a film. */
  readonly probe?: Probe | undefined;
  /** A PDF's page count. */
  readonly pages?: number | undefined;
  /** A PDF's or download's size in bytes. */
  readonly bytes?: number | undefined;
  /** A download's media type. */
  readonly type?: string | undefined;
  /** A picture exported with HDR: a JPEG with a gain map, which gets HDR copies too. */
  readonly hdr?: boolean | undefined;
  /**
   * A picture whose profile is wider than Display P3, or another one (Adobe RGB, ProPhoto): its
   * site copies are turned into Display P3.
   */
  readonly wide?: boolean | undefined;
  /** Its print file: a TIFF of the same name beside it, which only a client gallery sends. */
  readonly print?: string | undefined;
}

/** Whether a kind of file is shot with a camera: a picture or a film. */
export const isShot = (kind: FileKind): boolean => kind === "image" || kind === "video";

/** A capture time as the record keeps it: `2024-12-28T09:25:01-03:00`. */
export const takenOf = (facts: Facts): string | undefined =>
  facts.taken ? `${facts.taken.slice(0, 19).replace(" ", "T")}${facts.zone ?? ""}` : undefined;

/** The camera's name: its model, with the maker in front when the model lacks it. */
export const cameraOf = (info: FileInfo | undefined): string | undefined => {
  const { make, model } = info ?? {};
  if (!model) return make;
  return make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model;
};

/** A shutter time as people write it: `1/500`, `1/3`, and `0.5s` or `2s` from 0.4 s up. */
export const shutterText = (seconds: number): string => {
  if (seconds >= 0.4) return `${Math.round(seconds * 10) / 10}s`;
  return `1/${Math.round(1 / seconds)}`;
};

/** A value to one decimal place, or zero when it is none or no number. */
const tenth = (v: number | undefined): number =>
  v && Number.isFinite(v) ? Math.round(v * 10) / 10 : 0;

/** The exposure as the record keeps it, or nothing when the picture has none. */
export const exposureOf = (e: Exposure): RecordFile["exposure"] => {
  // Each as the record keeps it, and only one that is still above zero once rounded.
  const focal = tenth(e.focal);
  const aperture = tenth(e.aperture);
  const iso = e.iso && Number.isFinite(e.iso) ? Math.round(e.iso) : 0;
  const out = {
    ...(focal > 0 ? { focal } : {}),
    ...(aperture > 0 ? { aperture } : {}),
    ...(e.seconds && Number.isFinite(e.seconds) && e.seconds > 0
      ? { shutter: shutterText(e.seconds) }
      : {}),
    ...(iso > 0 ? { iso } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

/**
 * A country's code as the record keeps it: two capital letters. A file's code in another form
 * (an older three-letter one, such as USA) is left out, and the country's name says it.
 */
export const countryCodeOf = (code: string | undefined): string | undefined => {
  const two = code?.trim().toUpperCase();
  return two !== undefined && /^[A-Z]{2}$/.test(two) ? two : undefined;
};

/** Where a picture was taken, at town level or by a named place, or nothing when it doesn't say. */
export const placeOf = (p: Upload): RecordFile["place"] => {
  const f = p.facts;
  const out = {
    ...(f.location ? { name: f.location } : {}),
    ...(f.town ? { town: f.town } : {}),
    ...(f.state ? { state: f.state } : {}),
    ...(f.country ? { country: f.country } : {}),
    ...(countryCodeOf(f.countryCode) ? { code: countryCodeOf(f.countryCode) } : {}),
    ...((f.town || f.location) && p.pin ? { pin: [p.pin[0], p.pin[1]] as [number, number] } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

/** A picture's tags, by group, as they leave the file: without Lightroom's organizing levels. */
export const fileTags = (facts: Facts): { group: TagGroup; name: string }[] =>
  TAG_GROUPS.flatMap((group) => publicPaths(facts[group]).map((name) => ({ group, name })));

/**
 * What a picture or film lacks that the site needs: a time and its zone, a place, and alt text
 * (which the record may have already, set on the item). A PDF or download needs
 * none of them.
 */
export const gapsOf = (p: Upload, before?: RecordFile, item?: ItemKind): string[] =>
  isShot(p.kind) ? shotGaps(p, before, item) : [];

/**
 * The people a public picture or film would name with no model release that covers it: its Who
 * tags as the record will have them (the file's joined with the record's), pets aside.
 */
export const unreleasedIn = (
  p: Upload,
  n: number,
  before: RecordFile | undefined,
  mode: TagMode,
): string[] => (isShot(p.kind) ? unreleased(entryFor(p, n, { version: "" }, before, mode)) : []);

const shotGaps = (p: Upload, before?: RecordFile, item?: ItemKind): string[] => [
  // A trip's pictures need their time; the site's own, a talk's and a post's don't. A place is
  // never needed: a picture goes up with a named place, a region, or none.
  ...(UNPLACED_ITEMS.has(item)
    ? []
    : [
        ...(p.facts.taken ? [] : ["time"]),
        ...(p.facts.taken && !p.facts.zone ? ["time zone"] : []),
      ]),
  ...(p.facts.alt || before?.alt ? [] : ["alt text"]),
];

/**
 * A file's web copies as the record keeps them: a picture's widths, a film's copies and length, a
 * PDF's cover widths, pages and size, a download's size and type.
 */
export interface Made {
  readonly version: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly widths?: readonly number[] | undefined;
  readonly preview?: string | undefined;
  readonly copies?: RecordFile["copies"];
  readonly duration?: string | undefined;
  readonly pages?: number | undefined;
  readonly bytes?: number | undefined;
  readonly type?: string | undefined;
  /** Set when its widths have HDR copies too. */
  readonly hdr?: true | undefined;
}

/** A picture's words, in the order every list of them keeps. */
export const WORD_FIELDS = ["title", "headline", "caption", "alt"] as const;

/** The fields of Made, in the record's order. */
const MADE_FIELDS = [
  "width",
  "height",
  "widths",
  "hdr",
  "copies",
  "duration",
  "pages",
  "bytes",
  "type",
] as const;

/** The fields sync works out for a picture each run; any other field is left as it was. */
const SET_BY_SYNC = new Set<string>([
  ...MADE_FIELDS,
  ...WORD_FIELDS,
  "n",
  "kind",
  "name",
  "fingerprint",
  "version",
  "draft",
  "taken",
  "place",
  "camera",
  "lens",
  "exposure",
  "tags",
  "creator",
  "credit",
  "copyright",
  "license",
  "release",
  "software",
  "preview",
]);

/** A record file's fields that sync doesn't set. */
const kept = (before: RecordFile | undefined): Partial<RecordFile> =>
  Object.fromEntries(Object.entries(before ?? {}).filter(([k]) => !SET_BY_SYNC.has(k)));

/** A field only when it has a value. */
const some = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]: V });

/**
 * Whether a file held back from the site before goes live in this run: it now has alt text, and
 * the item itself isn't a draft.
 */
export const goesLive = (
  u: Upload | undefined,
  before: RecordFile | undefined,
  record: Pick<MediaRecord, "draft">,
): boolean =>
  before?.draft === true &&
  record.draft !== true &&
  u !== undefined &&
  isShot(u.kind) &&
  Boolean(u.facts.alt ?? before.alt);

/**
 * A file's entry in the record.
 *
 * @param p The file.
 * @param n Its number.
 * @param made Its web copies: new ones, or the record's when nothing went up.
 * @param before The record's file before the run, if it had one.
 * @param mode How the file's tags join the record's.
 * @param item The kind of item it goes in, for its license.
 */
export const entryFor = (
  p: Upload,
  n: number,
  made: Made,
  before: RecordFile | undefined,
  mode: TagMode,
  item?: ItemKind,
): RecordFile => {
  const word = (k: (typeof WORD_FIELDS)[number]): string | undefined => p.facts[k] ?? before?.[k];
  const alt = word("alt");
  const shot = isShot(p.kind);
  const taken = shot ? takenOf(p.facts) : undefined;
  const rights = shot ? rightsOf(p.facts, before) : {};
  const license = licenseOf(p.kind, before, item);
  const base: RecordFile = {
    // What sync doesn't set, such as a size set by hand, stays as the record had it.
    ...kept(before),
    n,
    kind: p.kind,
    name: p.name,
    fingerprint: p.fingerprint,
    version: made.version,
    // A picture or film with no alt text stays off the site until it has some: worked out anew
    // each run, so one held back goes live once it has alt text.
    ...(shot && !alt ? { draft: true as const } : {}),
    ...Object.fromEntries(
      MADE_FIELDS.flatMap((k) =>
        made[k] === undefined ? [] : [[k, Array.isArray(made[k]) ? [...made[k]] : made[k]]],
      ),
    ),
    ...some("taken", taken),
    ...some("place", shot ? placeOf(p) : undefined),
    // Toolkit's names, so the site links each to it: "Canon EOS R5m2" is its EOS R5 Mark II.
    ...some("camera", shot ? recordName(cameraOf(p.info)) : undefined),
    ...some("lens", shot ? recordName(p.info?.lens) : undefined),
    ...some("exposure", p.kind === "image" ? exposureOf(p.exposure) : undefined),
    ...some("title", word("title")),
    ...some("headline", word("headline")),
    ...some("caption", word("caption")),
    ...some("alt", alt),
    ...some("tags", before?.tags),
    ...rights,
    ...some("license", license),
    ...some("release", p.facts.release ?? before?.release),
    ...some("software", shot ? softwareName(p.info?.software) : undefined),
    ...some("preview", made.preview),
  };
  return shot ? joinTags(base, fileTags(p.facts), before ? mode : "replace") : base;
};

/** A copyright notice from who took it and the year it was taken: "© 2024 Mark Kurtz". */
export const copyrightOf = (creator: string, taken: string | undefined): string | undefined =>
  taken ? `© ${taken.slice(0, 4)} ${creator}` : undefined;

/** Who took a picture or film, who to credit and its copyright notice. */
export interface Rights {
  readonly creator?: string;
  readonly credit?: string;
  readonly copyright?: string;
}

/**
 * A picture's or film's rights: the file's words, else the record's, else Mark as the creator and
 * a notice from him and the year it was taken. A credit is kept only where it says more than who
 * took it.
 */
export const rightsOf = (facts: Facts, before?: RecordFile): Rights => {
  const creator = facts.creator ?? before?.creator ?? OWNER;
  const credit = facts.credit ?? before?.credit;
  const copyright = facts.copyright ?? before?.copyright ?? copyrightOf(creator, takenOf(facts));
  return {
    creator,
    ...(credit && credit !== creator ? { credit } : {}),
    ...(copyright ? { copyright } : {}),
  };
};

/** A record file's web copies, to keep when nothing goes up. */
export const madeOf = (f: RecordFile): Made => ({
  version: f.version,
  ...Object.fromEntries(MADE_FIELDS.flatMap((k) => (f[k] === undefined ? [] : [[k, f[k]]]))),
  ...some("preview", f.preview),
});
