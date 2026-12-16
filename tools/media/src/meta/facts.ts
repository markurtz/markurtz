// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The facts meta keeps in a file, read from exiftool's answer, each with the tag it came from.
 *
 * Lists (tags) are always arrays; any other fact is missing when the file has none.
 *
 * @module
 */

import { kindOf, type Kind } from "./files.ts";
import { parseStamp, zoneMinutes, wallMs, wallText } from "./times.ts";

/** The facts meta fixes and the sheet edits. */
export interface Facts {
  /** Local capture time, `YYYY-MM-DD HH:MM:SS[.ss]`. */
  taken?: string;
  /** The capture time's zone, `±HH:MM`. */
  zone?: string;
  lat?: number;
  lon?: number;
  town?: string;
  state?: string;
  country?: string;
  countryCode?: string;
  title?: string;
  caption?: string;
  alt?: string;
  subject: string[];
  people: string[];
  theme: string[];
  /** Keywords outside the subject, people and theme tree. */
  keywords: string[];
  rating?: number;
  label?: string;
}

/** The name of one fact. */
export type Fact = keyof Facts;

/** Every fact, in the order they are shown. */
export const FACT_NAMES: readonly Fact[] = [
  "taken",
  "zone",
  "lat",
  "lon",
  "town",
  "state",
  "country",
  "countryCode",
  "title",
  "caption",
  "alt",
  "subject",
  "people",
  "theme",
  "keywords",
  "rating",
  "label",
];

/** The tag groups of the keyword tree. */
export const TAG_GROUPS = ["subject", "people", "theme"] as const;

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

/** What a file says about itself besides its facts. */
export interface FileInfo {
  readonly file: string;
  readonly kind: Kind;
  /** exiftool's name for what the file really is, such as JPEG or MP4. */
  readonly type?: string;
  /** The extensions that type takes, as exiftool says. */
  readonly typeExt?: string;
  readonly make?: string;
  readonly model?: string;
  readonly lens?: string;
  readonly serial?: string;
  /** The capture time in UTC, for a video that keeps only that. */
  readonly utc?: string;
  /** Apple's id tying a Live Photo's still to its video. */
  readonly contentId?: string;
  readonly orientation?: number;
  readonly colorSpace?: number;
  readonly profile?: string;
  readonly author?: string;
  /** A RAW file's Lightroom sidecar, whose facts were read over the file's. */
  readonly sidecar?: string;
  /** Lightroom's keyword tree as the file has it: `Subject|Birds|Penguin`. */
  readonly tree: readonly string[];
  /** Tags the file already carries, by exiftool's group:name, so writes keep them in step. */
  readonly present: ReadonlySet<string>;
}

/** A file's facts, where each came from, and the rest exiftool said. */
export interface Read {
  readonly info: FileInfo;
  readonly facts: Facts;
  readonly sources: Partial<Record<Fact, string>>;
}

/** One row of `exiftool -j -n -G1`. */
export type Row = Readonly<Record<string, unknown>>;

/** The tags meta asks for. */
export const READ_TAGS = [
  "-File:FileType",
  "-File:FileTypeExtension",
  "-IFD0:Make",
  "-IFD0:Model",
  "-IFD0:Orientation",
  "-IFD0:ImageDescription",
  "-ExifIFD:DateTimeOriginal",
  "-ExifIFD:SubSecTimeOriginal",
  "-ExifIFD:OffsetTimeOriginal",
  "-ExifIFD:ColorSpace",
  "-ExifIFD:LensModel",
  "-ExifIFD:SerialNumber",
  "-ExifIFD:BodySerialNumber",
  "-MakerNotes:SerialNumber",
  "-MakerNotes:InternalSerialNumber",
  "-Composite:GPSLatitude",
  "-Composite:GPSLongitude",
  "-ICC_Profile:ProfileDescription",
  "-IPTC:City",
  "-IPTC:Province-State",
  "-IPTC:Country-PrimaryLocationName",
  "-IPTC:Country-PrimaryLocationCode",
  "-IPTC:ObjectName",
  "-IPTC:Caption-Abstract",
  "-IPTC:Keywords",
  "-XMP-exif:DateTimeOriginal",
  "-XMP-photoshop:DateCreated",
  "-XMP-photoshop:City",
  "-XMP-photoshop:State",
  "-XMP-photoshop:Country",
  "-XMP-iptcCore:CountryCode",
  "-XMP-dc:Title",
  "-XMP-dc:Description",
  "-XMP-dc:Subject",
  "-XMP-iptcCore:AltTextAccessibility",
  "-XMP-lr:HierarchicalSubject",
  "-XMP-xmp:Rating",
  "-XMP-xmp:Label",
  "-Keys:CreationDate",
  "-Keys:ContentIdentifier",
  "-Apple:ContentIdentifier",
  "-QuickTime:CreateDate",
  "-ItemList:Title",
  "-ItemList:Description",
  "-PDF:Title",
  "-PDF:Subject",
  "-PDF:Keywords",
  "-PDF:Author",
];

/** A text value, or nothing when it is empty. */
const text = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s === "" ? undefined : s;
};

/** A list value: exiftool gives one item as a plain value. */
export const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
    .map((x) => String(x).trim())
    .filter((x) => x !== "");

/** A tag's group in the keyword tree, matched without case; nothing for a flat keyword. */
const groupOf = (name: string): TagGroup | undefined =>
  TAG_GROUPS.find((g) => g === name.toLowerCase());

/** Adds an item to a list unless it has it, ignoring case. */
const addTo = (items: string[], item: string): void => {
  if (!items.some((i) => i.toLowerCase() === item.toLowerCase())) items.push(item);
};

/** Empty facts. */
export const noFacts = (): Facts => ({ subject: [], people: [], theme: [], keywords: [] });

/** Reads the first tag that has a value, recording which. */
const first = (row: Row, tags: readonly string[]): [string, string] | undefined => {
  for (const tag of tags) {
    const v = text(row[tag]);
    if (v !== undefined) return [v, tag];
  }
  return undefined;
};

/** One file's facts from its exiftool row. */
export const readRow = (row: Row): Read => {
  const file = String(row["SourceFile"]);
  const facts = noFacts();
  const sources: Partial<Record<Fact, string>> = {};
  const set = <K extends Fact>(fact: K, value: Facts[K], source: string): void => {
    facts[fact] = value;
    sources[fact] = source;
  };

  // Times: the EXIF original first, then XMP, then a video's own (with its zone, or in UTC).
  const sub = text(row["ExifIFD:SubSecTimeOriginal"]);
  let utc: string | undefined;
  for (const tag of [
    "ExifIFD:DateTimeOriginal",
    "XMP-exif:DateTimeOriginal",
    "XMP-photoshop:DateCreated",
    "Keys:CreationDate",
  ]) {
    const stamp = parseStamp(text(row[tag]) ?? "", tag.startsWith("ExifIFD") ? sub : undefined);
    if (!stamp) continue;
    set("taken", stamp.local, tag);
    if (stamp.zone) set("zone", stamp.zone, tag);
    break;
  }
  const offset = first(row, ["ExifIFD:OffsetTimeOriginal"]);
  if (offset && facts.zone === undefined) {
    const z = parseStamp(`2000:01:01 00:00:00${offset[0]}`)?.zone;
    if (z) set("zone", z, offset[1]);
  }
  if (facts.taken === undefined) {
    const stamp = parseStamp(text(row["QuickTime:CreateDate"]) ?? "");
    if (stamp) utc = stamp.local;
  }

  const num = (tag: string): number | undefined => {
    const v = row[tag];
    return typeof v === "number" ? v : undefined;
  };
  const lat = num("Composite:GPSLatitude");
  const lon = num("Composite:GPSLongitude");
  if (lat !== undefined && lon !== undefined) {
    set("lat", lat, "Composite:GPSLatitude");
    set("lon", lon, "Composite:GPSLongitude");
  }

  const textFact = (fact: Fact, tags: readonly string[]): void => {
    const got = first(row, tags);
    if (got) set(fact, got[0] as never, got[1]);
  };
  textFact("town", ["XMP-photoshop:City", "IPTC:City"]);
  textFact("state", ["XMP-photoshop:State", "IPTC:Province-State"]);
  textFact("country", ["XMP-photoshop:Country", "IPTC:Country-PrimaryLocationName"]);
  textFact("countryCode", ["XMP-iptcCore:CountryCode", "IPTC:Country-PrimaryLocationCode"]);
  textFact("title", ["XMP-dc:Title", "IPTC:ObjectName", "ItemList:Title", "PDF:Title"]);
  textFact("caption", [
    "XMP-dc:Description",
    "IPTC:Caption-Abstract",
    "IFD0:ImageDescription",
    "ItemList:Description",
    "PDF:Subject",
  ]);
  textFact("alt", ["XMP-iptcCore:AltTextAccessibility"]);
  textFact("label", ["XMP-xmp:Label"]);
  const rating = num("XMP-xmp:Rating");
  if (rating !== undefined) set("rating", rating, "XMP-xmp:Rating");

  // Tags: the tree's subject|, people| and theme| paths, then the keywords outside it.
  const tree = list(row["XMP-lr:HierarchicalSubject"]);
  const leaves = new Set<string>();
  for (const path of tree) {
    const [top = "", ...rest] = path.split("|").map((p) => p.trim());
    const group = groupOf(top);
    const leaf = rest.at(-1);
    if (group && leaf) {
      addTo(facts[group], leaf);
      sources[group] = "XMP-lr:HierarchicalSubject";
    }
    for (const part of path.split("|")) leaves.add(part.trim().toLowerCase());
  }
  const flatTag = ["XMP-dc:Subject", "IPTC:Keywords", "PDF:Keywords"].find(
    (t) => list(row[t]).length > 0,
  );
  if (flatTag) {
    const flat =
      flatTag === "PDF:Keywords"
        ? list(row[flatTag]).flatMap((k) => k.split(/[,;]/).map((x) => x.trim()))
        : list(row[flatTag]);
    for (const k of flat)
      if (k && !leaves.has(k.toLowerCase())) {
        addTo(facts.keywords, k);
        sources.keywords = flatTag;
      }
  }

  const present = new Set(
    Object.keys(row).filter((k) => k !== "SourceFile" && text(row[k]) !== undefined),
  );
  const info: FileInfo = {
    file,
    kind: kindOf(file),
    present,
    tree,
    ...opt("type", text(row["File:FileType"])),
    ...opt("typeExt", text(row["File:FileTypeExtension"])),
    ...opt("make", text(row["IFD0:Make"])),
    ...opt("model", text(row["IFD0:Model"])),
    ...opt("lens", text(row["ExifIFD:LensModel"])),
    ...opt(
      "serial",
      first(row, [
        "ExifIFD:BodySerialNumber",
        "ExifIFD:SerialNumber",
        "MakerNotes:SerialNumber",
        "MakerNotes:InternalSerialNumber",
      ])?.[0],
    ),
    ...opt("utc", utc),
    ...opt("contentId", first(row, ["Apple:ContentIdentifier", "Keys:ContentIdentifier"])?.[0]),
    ...opt("orientation", num("IFD0:Orientation")),
    ...opt("colorSpace", num("ExifIFD:ColorSpace")),
    ...opt("profile", text(row["ICC_Profile:ProfileDescription"])),
    ...opt("author", text(row["PDF:Author"])),
  };
  return { info, facts, sources };
};

/** `{ key: value }`, or nothing when the value is missing (for optional fields). */
export const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]: V });

/** Sets one fact, whichever it is. */
export const setFact = (facts: Facts, fact: Fact, value: unknown): void => {
  (facts as unknown as Record<string, unknown>)[fact] = value;
};

/** Whether a fact has a value: a list with items, or anything set. */
export const has = (facts: Facts, fact: Fact): boolean => {
  const v = facts[fact];
  return Array.isArray(v) ? v.length > 0 : v !== undefined;
};

/** A list as one key that ignores order and case. */
const listKey = (x: unknown): string =>
  (Array.isArray(x) ? (x as string[]) : [])
    .map((s) => s.toLowerCase())
    .toSorted()
    .join("\u0000");

/** Whether two values of a fact are the same (lists ignore order and case). */
export const same = (a: Facts[Fact], b: Facts[Fact]): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) {
    return listKey(a) === listKey(b);
  }
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 5e-7;
  return a === b;
};

/** A fact's value as one line of text: lists joined by `; `, nothing as "". */
export const factText = (facts: Facts, fact: Fact): string => {
  const v = facts[fact];
  if (Array.isArray(v)) return v.join("; ");
  return v === undefined ? "" : String(v);
};

/** The local time of a UTC time in a zone (a video that kept only UTC). */
export const fromUtc = (utc: string, zone: string): string =>
  wallText(wallMs(utc) + zoneMinutes(zone) * 60_000, utc.includes("."));
