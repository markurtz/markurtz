// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The facts meta keeps in a file, read from exiftool's answer, each with the tag it came from.
 *
 * Lists (tags) are always arrays; any other fact is missing when the file has none.
 *
 * @module
 */

import {
  RELEASES,
  TAG_GROUPS,
  type Release,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { basename } from "node:path";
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
  /** A named place, with no town needed, such as "Neko Harbor": IPTC's sublocation. */
  location?: string;
  town?: string;
  state?: string;
  country?: string;
  countryCode?: string;
  title?: string;
  /** A short title for cards and link previews. */
  headline?: string;
  caption?: string;
  alt?: string;
  /** Who took it. */
  creator?: string;
  /** Who to credit, where it isn't the creator alone. */
  credit?: string;
  /** Its copyright notice. */
  copyright?: string;
  /** Whether the people it names have signed a model release: unlimited, limited, not needed, none. */
  release?: Release;
  /** Tags: each the path under its group of the keyword tree, such as `Animals|Birds|Penguin`. */
  who: string[];
  what: string[];
  scene: string[];
  /** Keywords outside the who, what and scene tree. */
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
  "location",
  "town",
  "state",
  "country",
  "countryCode",
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
  "release",
  "who",
  "what",
  "scene",
  "keywords",
  "rating",
  "label",
];

export { RELEASES, TAG_GROUPS };
export type { Release, TagGroup };

/**
 * Model release statuses as Lightroom writes them (the PLUS vocabulary, maybe as a full address):
 * MR-UMR unlimited, MR-LMR limited, MR-NAP not applicable, MR-NON none.
 */
export const RELEASE_CODES: Readonly<Record<Release, string>> = {
  unlimited: "MR-UMR",
  limited: "MR-LMR",
  "not needed": "MR-NAP",
  none: "MR-NON",
};

/** A release status from its code, or nothing for one that isn't. */
export const releaseOf = (code: string): Release | undefined =>
  (Object.keys(RELEASE_CODES) as Release[]).find((r) => code.endsWith(RELEASE_CODES[r]));

/** A release status as people type it, any case, or nothing for one that isn't. */
export const parseRelease = (word: string): Release | undefined =>
  RELEASES.find((r) => r === word.trim().toLowerCase());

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
  /** The people Lightroom named in the picture's face regions. */
  readonly faces?: readonly string[];
  /**
   * A picture's dynamic range, when it is HDR: `hdr` for a JPEG with a gain map, which keeps its
   * HDR on the site; `lost` for any other HDR picture (a HEIC, AVIF or JPEG XL with a gain map or
   * a PQ or HLG curve), which goes up as SDR. None for an SDR picture.
   */
  readonly range?: DynamicRange;
  /** How many bits a picture's channel has: 8, or 16 for a 16-bit TIFF. */
  readonly bits?: number;
  /** The capture time in UTC, for a video that keeps only that. */
  readonly utc?: string;
  /** Apple's id tying a Live Photo's still to its video. */
  readonly contentId?: string;
  readonly orientation?: number;
  /** Its size in pixels as it is shown: turned the way its orientation says. */
  readonly width?: number;
  readonly height?: number;
  readonly colorSpace?: number;
  /** A picture's color profile, by its own name; none for a picture with no profile. */
  readonly profile?: string;
  readonly author?: string;
  /** The software it was last edited with, as the file names it. */
  readonly software?: string;
  /** A RAW file's Lightroom sidecar, whose facts were read over the file's. */
  readonly sidecar?: string;
  /** Lightroom's keyword tree as the file has it: `What|Animals|Birds|Penguin`. */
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

/** Where a file names its camera's model: its EXIF, else a video's own keys and atoms. */
const MODEL_TAGS = [
  "IFD0:Model",
  "Keys:Model",
  "Keys:AndroidModel",
  "UserData:Model",
  "GoPro:Model",
];

/** Where a file names its camera's maker. */
const MAKE_TAGS = ["IFD0:Make", "Keys:Make", "Keys:AndroidMake", "UserData:Make"];

/**
 * The maker of a model that a video names alone, as that maker's photos name it, so a phone's
 * videos join its photos: a Pixel's videos keep only "Pixel 8 Pro", a GoPro's only "HERO12 Black".
 */
export const makerOf = (model: string): string | undefined =>
  /^Pixel\b/.test(model) ? "Google" : /^HERO\d/.test(model) ? "GoPro" : undefined;

/** How long before a video's end, as its container kept it, its name may put its start. */
const NAME_START_MS = 12 * 3_600_000;

/**
 * When a video started, in UTC: a Pixel names its files by it (`PXL_20241222_210841882.mp4`),
 * while the time its container keeps is the recording's end. The name's time is taken only when
 * it is at or a little before the container's; any other file keeps the container's.
 */
export const startOf = (file: string, utc: string): string => {
  const m = /^PXL_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})\d{3}/.exec(basename(file));
  if (!m) return utc;
  const named = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
  const before = wallMs(utc) - wallMs(named);
  return before >= 0 && before <= NAME_START_MS ? named : utc;
};

/** One row of `exiftool -j -n -G1`. */
export type Row = Readonly<Record<string, unknown>>;

/** The tags meta asks for. */
export const READ_TAGS = [
  "-File:FileType",
  "-File:FileTypeExtension",
  "-IFD0:Make",
  "-IFD0:Model",
  "-IFD0:Orientation",
  "-Composite:ImageSize",
  "-Composite:Rotation",
  "-IFD0:ImageDescription",
  "-ExifIFD:DateTimeOriginal",
  "-ExifIFD:SubSecTimeOriginal",
  "-ExifIFD:OffsetTimeOriginal",
  // Read only to be moved with the time taken: a file's times agree once written.
  "-ExifIFD:CreateDate",
  "-ExifIFD:SubSecTimeDigitized",
  "-ExifIFD:OffsetTimeDigitized",
  "-XMP-xmp:CreateDate",
  "-ExifIFD:ColorSpace",
  "-ExifIFD:LensModel",
  "-ExifIFD:SerialNumber",
  "-ExifIFD:BodySerialNumber",
  "-MakerNotes:SerialNumber",
  "-MakerNotes:InternalSerialNumber",
  "-Composite:GPSLatitude",
  "-Composite:GPSLongitude",
  "-XMP-exif:GPSLatitude",
  "-XMP-exif:GPSLongitude",
  "-ICC_Profile:ProfileDescription",
  "-IPTC:Sub-location",
  "-IPTC:City",
  "-IPTC:Province-State",
  "-IPTC:Country-PrimaryLocationName",
  "-IPTC:Country-PrimaryLocationCode",
  "-IPTC:ObjectName",
  "-IPTC:Caption-Abstract",
  "-IPTC:Keywords",
  "-XMP-exif:DateTimeOriginal",
  "-XMP-photoshop:DateCreated",
  "-XMP-iptcCore:Location",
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
  "-XMP-photoshop:Headline",
  "-IPTC:Headline",
  "-XMP-dc:Creator",
  "-IPTC:By-line",
  "-IFD0:Artist",
  "-XMP-photoshop:Credit",
  "-IPTC:Credit",
  "-XMP-dc:Rights",
  "-IPTC:CopyrightNotice",
  "-IFD0:Copyright",
  "-XMP-plus:ModelReleaseStatus",
  "-XMP-xmp:CreatorTool",
  "-XMP-xmp:Label",
  "-XMP-mwg-rs:RegionInfo",
  "-Keys:CreationDate",
  "-Keys:ContentIdentifier",
  "-Apple:ContentIdentifier",
  "-QuickTime:CreateDate",
  // A video's camera, where it has no EXIF: an iPhone's and an Android phone's keys, the
  // maker's own atoms, and a GoPro's.
  "-Keys:Make",
  "-Keys:Model",
  "-Keys:AndroidMake",
  "-Keys:AndroidModel",
  "-UserData:Make",
  "-UserData:Model",
  "-GoPro:Model",
  "-ItemList:Title",
  "-ItemList:Description",
  "-PDF:Title",
  "-PDF:Subject",
  "-PDF:Keywords",
  "-PDF:Author",
  // Whether a picture is HDR: an ISO 21496-1 or Adobe gain map (a JPEG's second picture), Apple's
  // gain map, or a PQ or HLG curve.
  "-APP2:UniformResourceName",
  "-MPF0:NumberOfImages",
  "-XMP-hdrgm:Version",
  "-XMP-HDRGainMap:HDRGainMapVersion",
  "-QuickTime:TransferCharacteristics",
  // A picture's bits a channel.
  "-File:BitsPerSample",
  "-IFD0:BitsPerSample",
];

/** An HDR picture's dynamic range: kept on the site, or lost in its copies (see {@link FileInfo}). */
export type DynamicRange = "hdr" | "lost";

/** The transfer curves of HDR pictures, as exiftool numbers them (-n): PQ and HLG. */
const HDR_CURVES = new Set([16, 18]);

/**
 * A picture's dynamic range from what exiftool read of it: a JPEG with a gain map keeps its HDR;
 * any other picture with a gain map or an HDR curve loses it; anything else is SDR (none).
 */
export const rangeOf = (row: Row, type: string | undefined): DynamicRange | undefined => {
  const iso = /21496/.test(String(row["APP2:UniformResourceName"] ?? ""));
  const adobe = row["XMP-hdrgm:Version"] !== undefined;
  const map = iso || adobe || row["XMP-HDRGainMap:HDRGainMapVersion"] !== undefined;
  const curve = HDR_CURVES.has(Number(row["QuickTime:TransferCharacteristics"]));
  if (type === "JPEG")
    return (iso || adobe) && Number(row["MPF0:NumberOfImages"]) >= 2 ? "hdr" : undefined;
  return map || curve ? "lost" : undefined;
};

/** A picture's bits a channel: its first channel's, as a TIFF lists one per channel. */
export const bitsOf = (row: Row): number | undefined => {
  const n = Number(
    String(row["IFD0:BitsPerSample"] ?? row["File:BitsPerSample"] ?? "").split(" ")[0],
  );
  return n > 0 ? n : undefined;
};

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

/** Whether a fact is one of the tag groups. */
export const isTagGroup = (fact: string): fact is TagGroup =>
  (TAG_GROUPS as readonly string[]).includes(fact);

/** A tag's group in the keyword tree, matched without case; nothing for a flat keyword. */
const groupOf = (name: string): TagGroup | undefined =>
  TAG_GROUPS.find((g) => g === name.toLowerCase());

/** Adds an item to a list unless it has it, ignoring case. */
const addTo = (items: string[], item: string): void => {
  if (!items.some((i) => i.toLowerCase() === item.toLowerCase())) items.push(item);
};

/** Empty facts. */
export const noFacts = (): Facts => ({ who: [], what: [], scene: [], keywords: [] });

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
    if (stamp) utc = startOf(file, stamp.local);
  }

  const num = (tag: string): number | undefined => {
    const v = row[tag];
    return typeof v === "number" ? v : undefined;
  };
  // A sidecar keeps its place in XMP alone, which the composite doesn't read.
  const [latTag, lonTag] =
    num("Composite:GPSLatitude") === undefined
      ? (["XMP-exif:GPSLatitude", "XMP-exif:GPSLongitude"] as const)
      : (["Composite:GPSLatitude", "Composite:GPSLongitude"] as const);
  const lat = num(latTag);
  const lon = num(lonTag);
  // 0, 0 is what a camera writes with no GPS fix: no place at all.
  if (lat !== undefined && lon !== undefined && !(lat === 0 && lon === 0)) {
    set("lat", lat, latTag);
    set("lon", lon, lonTag);
  }

  const textFact = (fact: Fact, tags: readonly string[]): void => {
    const got = first(row, tags);
    if (got) set(fact, got[0] as never, got[1]);
  };
  textFact("location", ["XMP-iptcCore:Location", "IPTC:Sub-location"]);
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
  textFact("headline", ["XMP-photoshop:Headline", "IPTC:Headline"]);
  textFact("creator", ["XMP-dc:Creator", "IPTC:By-line", "IFD0:Artist"]);
  textFact("credit", ["XMP-photoshop:Credit", "IPTC:Credit"]);
  textFact("copyright", ["XMP-dc:Rights", "IPTC:CopyrightNotice", "IFD0:Copyright"]);
  const release = first(row, ["XMP-plus:ModelReleaseStatus"]);
  const status = release && releaseOf(release[0]);
  if (release && status) set("release", status, release[1]);
  textFact("label", ["XMP-xmp:Label"]);
  const rating = num("XMP-xmp:Rating");
  if (rating !== undefined) set("rating", rating, "XMP-xmp:Rating");

  // Tags: the tree's who|, what| and scene| paths, each kept whole under its group, then the
  // keywords outside the tree.
  const tree = list(row["XMP-lr:HierarchicalSubject"]);
  const leaves = new Set<string>();
  for (const path of tree) {
    const [top = "", ...rest] = path.split("|").map((p) => p.trim());
    const group = groupOf(top);
    if (group && rest.length && rest.every(Boolean)) {
      addTo(facts[group], rest.join("|"));
      sources[group] = "XMP-lr:HierarchicalSubject";
    }
    for (const part of path.split("|")) leaves.add(part.trim().toLowerCase());
  }
  // Lightroom writes each keyword's parents as paths of their own (What|Animals beside
  // What|Animals|Penguins): a path another one goes on from is that one's parent, not a tag.
  for (const group of TAG_GROUPS)
    facts[group] = facts[group].filter(
      (t) => !facts[group].some((o) => o.toLowerCase().startsWith(`${t.toLowerCase()}|`)),
    );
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
  const model = first(row, MODEL_TAGS)?.[0];
  const make = first(row, MAKE_TAGS)?.[0] ?? (model ? makerOf(model) : undefined);
  const info: FileInfo = {
    file,
    kind: kindOf(file),
    present,
    tree,
    ...opt("type", text(row["File:FileType"])),
    ...opt("typeExt", text(row["File:FileTypeExtension"])),
    ...opt("make", make),
    ...opt("model", model),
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
    ...shownSize(
      text(row["Composite:ImageSize"]),
      num("IFD0:Orientation"),
      num("Composite:Rotation"),
    ),
    ...opt("colorSpace", num("ExifIFD:ColorSpace")),
    ...opt("profile", text(row["ICC_Profile:ProfileDescription"])),
    ...opt("author", text(row["PDF:Author"])),
    ...opt("software", first(row, ["XMP-xmp:CreatorTool"])?.[0]),
    ...opt("faces", facesOf(row)),
    ...opt(
      "range",
      kindOf(file) === "image" ? rangeOf(row, text(row["File:FileType"])) : undefined,
    ),
    ...opt("bits", kindOf(file) === "image" ? bitsOf(row) : undefined),
  };
  return { info, facts, sources };
};

/**
 * A picture's or film's size as it is shown, from exiftool's "width height": a picture's
 * orientation of 5 to 8, or a film's track turned 90 or 270 degrees, turns it a quarter, so its
 * sides swap. None for a file with no size.
 */
export const shownSize = (
  size: string | undefined,
  orientation: number | undefined,
  rotation?: number | undefined,
): { width?: number; height?: number } => {
  const [w, h] = (size ?? "").split(/[ x]/).map(Number);
  if (!w || !h) return {};
  const turned = (orientation ?? 1) >= 5 || rotation === 90 || rotation === 270;
  return turned ? { width: h, height: w } : { width: w, height: h };
};

/** A region as exiftool reads Lightroom's region list, read whole so each name keeps its type. */
interface Region {
  readonly Name?: unknown;
  readonly Type?: unknown;
}

/** The names of a picture's face regions, as Lightroom keeps them; none for a picture with none. */
const facesOf = (row: Row): string[] | undefined => {
  const info = row["XMP-mwg-rs:RegionInfo"] as { RegionList?: readonly Region[] } | undefined;
  const faces = [
    ...new Set(
      (info?.RegionList ?? []).flatMap((r) =>
        typeof r.Name === "string" && r.Name.trim() && (r.Type ?? "Face") === "Face"
          ? [r.Name.trim()]
          : [],
      ),
    ),
  ];
  return faces.length ? faces : undefined;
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
