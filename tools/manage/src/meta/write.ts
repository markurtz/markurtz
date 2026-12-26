// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The exiftool assignments that write facts into a file, in the fields its kind keeps them in.
 * Where a file also keeps a fact in an older field (IPTC beside XMP, say), that field is written
 * too, so every copy of a fact agrees.
 *
 * @module
 */

import { tagLeaf } from "@markurtz/media-contract/records";
import {
  type Fact,
  type Facts,
  type FileInfo,
  RELEASE_CODES,
  TAG_GROUPS,
  type TagGroup,
  groupOf,
} from "./facts.ts";
import { exifDate, hundredthsOf, instant, wallText } from "./times.ts";
import { FIELD_ROWS } from "./fields.ts";

/** One assignment. */
const set = (tag: string, value: string | number | undefined): string => `-${tag}=${value ?? ""}`;

/** A list tag set to exactly these items (or emptied). */
const setList = (tag: string, items: readonly string[]): string[] => [
  `-${tag}=`,
  ...items.map((i) => `-${tag}=${i}`),
];

/** The top of a tag group as the file spells it, else capitalized as Lightroom does. */
const topOf = (tree: readonly string[], group: string): string =>
  tree.map((p) => p.split("|")[0]?.trim() ?? "").find((t) => t.toLowerCase() === group) ??
  `${group[0]?.toUpperCase()}${group.slice(1)}`;

/** The tag group a tree path is under, if any. */
const topGroup = (path: string): TagGroup | undefined => groupOf(path.split("|")[0] ?? "");

/** The path of a tree path under its group, in lower case: `What|Animals|Penguin` is `animals|penguin`. */
const underOf = (path: string): string =>
  path
    .split("|")
    .slice(1)
    .map((p) => p.trim().toLowerCase())
    .join("|");

/**
 * Lightroom's keyword tree with these tags: each tag is its path under its group, written under
 * the group as the file spells it, and paths outside the three groups are left alone.
 */
export const treeFor = (tree: readonly string[], facts: Facts): string[] => {
  // A parent's own path, as Lightroom writes it beside its child's, stays while the child does.
  const parent = (p: string): boolean => {
    const group = topGroup(p);
    const under = underOf(p);
    return (
      group !== undefined &&
      under !== "" &&
      facts[group].some((t) => t.toLowerCase().startsWith(`${under}|`))
    );
  };
  const out = tree.filter((p) => !topGroup(p) || parent(p));
  for (const group of TAG_GROUPS)
    for (const tag of facts[group]) {
      const kept = tree.find((p) => topGroup(p) === group && underOf(p) === tag.toLowerCase());
      out.push(kept ?? `${topOf(tree, group)}|${tag}`);
    }
  return out;
};

/** The flat keyword list: every tag, the other keywords, and the leaves of other trees. */
export const flatFor = (tree: readonly string[], facts: Facts): string[] => {
  const items = [
    ...TAG_GROUPS.flatMap((g) => facts[g].map(tagLeaf)),
    ...facts.keywords,
    ...tree.filter((p) => !topGroup(p)).map((p) => p.split("|").at(-1)?.trim() ?? ""),
  ].filter((i) => i !== "");
  return items.filter((i, n) => items.findIndex((j) => j.toLowerCase() === i.toLowerCase()) === n);
};

/** What to write into a file and into its Lightroom sidecar for the facts that changed. */
export interface Writes {
  readonly file: string[];
  readonly sidecar: string[];
}

/** The assignments that write the changed facts of a file. */
export const writesFor = (info: FileInfo, facts: Facts, changed: ReadonlySet<Fact>): Writes => {
  const file: string[] = [];
  const side: string[] = [];
  const has = (tag: string): boolean => info.present.has(tag);
  const also = (tag: string, value: string | number | undefined): void => {
    if (has(tag)) file.push(set(tag, value));
  };
  const { kind } = info;
  const video = kind === "video";
  const pdf = kind === "pdf";

  if (!pdf && (changed.has("taken") || changed.has("zone"))) {
    const t = facts.taken;
    const zone = facts.zone;
    const sub = t ? hundredthsOf(t) : undefined;
    const xmpDate = t ? `${exifDate(t)}${sub ? `.${sub}` : ""}${zone ?? ""}` : undefined;
    if (video) {
      file.push(set("Keys:CreationDate", t ? `${exifDate(t)}${zone ?? ""}` : undefined));
      if (t && zone)
        file.push(set("QuickTime:CreateDate", exifDate(wallText(instant(t, zone), false))));
      also("XMP-exif:DateTimeOriginal", xmpDate);
    } else {
      file.push(set("ExifIFD:DateTimeOriginal", t ? exifDate(t) : undefined));
      file.push(set("ExifIFD:OffsetTimeOriginal", zone));
      // A time to the second takes the file's old hundredths off: left there, they would be
      // read back as part of the new time.
      if (sub) file.push(set("ExifIFD:SubSecTimeOriginal", sub));
      else also("ExifIFD:SubSecTimeOriginal", undefined);
      // The time it was made is the time it was taken: a file's own copies move with it.
      also("ExifIFD:CreateDate", t ? exifDate(t) : undefined);
      if (has("ExifIFD:CreateDate") || has("ExifIFD:OffsetTimeDigitized"))
        file.push(set("ExifIFD:OffsetTimeDigitized", zone));
      // The made time's hundredths go with it: set where it has that time, taken off otherwise.
      if (sub && has("ExifIFD:CreateDate")) file.push(set("ExifIFD:SubSecTimeDigitized", sub));
      else also("ExifIFD:SubSecTimeDigitized", sub);
      also("XMP-xmp:CreateDate", xmpDate);
      also("XMP-exif:DateTimeOriginal", xmpDate);
      also("XMP-photoshop:DateCreated", xmpDate);
    }
    side.push(set("XMP-exif:DateTimeOriginal", xmpDate), set("XMP-photoshop:DateCreated", xmpDate));
  }

  if (!pdf && (changed.has("lat") || changed.has("lon"))) {
    const { lat, lon } = facts;
    const placed = lat !== undefined && lon !== undefined;
    if (video) {
      file.push(set("Keys:GPSCoordinates", placed ? `${lat}, ${lon}` : undefined));
    } else {
      file.push(
        set("GPS:GPSLatitude", placed ? Math.abs(lat) : undefined),
        set("GPS:GPSLatitudeRef", placed ? (lat < 0 ? "S" : "N") : undefined),
        set("GPS:GPSLongitude", placed ? Math.abs(lon) : undefined),
        set("GPS:GPSLongitudeRef", placed ? (lon < 0 ? "W" : "E") : undefined),
      );
    }
    const xmpLat = placed ? lat : undefined;
    const xmpLon = placed ? lon : undefined;
    also("XMP-exif:GPSLatitude", xmpLat);
    also("XMP-exif:GPSLongitude", xmpLon);
    side.push(set("XMP-exif:GPSLatitude", xmpLat), set("XMP-exif:GPSLongitude", xmpLon));
  }

  for (const field of FIELD_ROWS) {
    if (!changed.has(field.fact) || (pdf && field.place)) continue;
    const v = facts[field.fact];
    file.push(set(field.xmp, v));
    side.push(set(field.xmp, v));
    for (const tag of field.older) also(tag, v);
    if (video && field.film) file.push(set(field.film, v));
    if (pdf && field.pdf) file.push(set(field.pdf, v));
  }

  if (changed.has("release")) {
    const code = facts.release && RELEASE_CODES[facts.release];
    file.push(set("XMP-plus:ModelReleaseStatus#", code));
    side.push(set("XMP-plus:ModelReleaseStatus#", code));
  }

  if ([...TAG_GROUPS, "keywords" as const].some((g) => changed.has(g))) {
    const tree = treeFor(info.tree, facts);
    const flat = flatFor(info.tree, facts);
    file.push(...setList("XMP-lr:HierarchicalSubject", tree), ...setList("XMP-dc:Subject", flat));
    side.push(...setList("XMP-lr:HierarchicalSubject", tree), ...setList("XMP-dc:Subject", flat));
    if (has("IPTC:Keywords")) file.push(...setList("IPTC:Keywords", flat));
    if (pdf) file.push(set("PDF:Keywords", flat.join(", ")));
  }

  if (changed.has("rating")) {
    file.push(set("XMP-xmp:Rating", facts.rating));
    side.push(set("XMP-xmp:Rating", facts.rating));
  }
  return { file, sidecar: side };
};
