// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The media record of one item: an album, project, recipe, talk and so on, named by its page path
 * (`studio/albums/antarctica`). Each record is one YAML file at `src/content/media/<page path>.yaml`
 * in the site, holding the item's files (number, fingerprint, sizes, facts, preview) and its runs,
 * newest first. The media command writes records and the site reads them, so both check them with
 * this schema.
 *
 * A file's address is its item's page path and its number (`studio/albums/antarctica/01`); it is
 * also its folder on the media host. Numbers are never given out twice.
 *
 * @module
 */

import { z } from "zod";
import { FILM_COPIES, MEDIA_VERSION, PREVIEW_MAX_BYTES } from "./files.ts";

/** Where the records live, from the site's folder (apps/web). */
export const RECORDS_DIR = "src/content/media";

/** The kinds of item that hold files. */
export const ITEM_KINDS = [
  "album",
  "gallery",
  "project",
  "recipe",
  "experiment",
  "talk",
  "paper",
  "post",
] as const;

/** A kind of item. */
export type ItemKind = (typeof ITEM_KINDS)[number];

/** The kinds of file an item holds. */
export const FILE_KINDS = ["image", "video", "pdf", "file"] as const;

/** A kind of file: a picture, a film, a PDF, or any other download (3D, CAD, data). */
export type FileKind = (typeof FILE_KINDS)[number];

/** Each kind of item: the folder its page paths sit in, and the kinds of file it takes. */
export const ITEMS: Readonly<
  Record<ItemKind, { readonly folder: string; readonly takes: readonly FileKind[] }>
> = {
  album: { folder: "studio/albums", takes: ["image", "video"] },
  gallery: { folder: "studio/clients", takes: ["image", "video"] },
  project: { folder: "lab/projects", takes: ["image", "video", "pdf", "file"] },
  recipe: { folder: "lab/recipes", takes: ["image", "video"] },
  experiment: { folder: "lab/experiments", takes: ["image", "video", "pdf", "file"] },
  talk: { folder: "professional/speaking", takes: ["image", "video", "pdf"] },
  paper: { folder: "professional/research", takes: ["pdf"] },
  post: { folder: "blog/posts", takes: ["image", "video", "pdf", "file"] },
};

/** An item's short name, the last part of its page path: lower case, words joined by hyphens. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The kind and short name a page path names.
 *
 * @param path A page path, such as `studio/albums/antarctica`; slashes at either end are ignored.
 * @returns Its kind and short name, or undefined when it names no item.
 */
export const parseItemPath = (path: string): { kind: ItemKind; slug: string } | undefined => {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start++;
  while (end > start && path[end - 1] === "/") end--;
  const clean = path.slice(start, end);
  const at = clean.lastIndexOf("/");
  const folder = clean.slice(0, Math.max(at, 0));
  const slug = clean.slice(at + 1);
  const kind = ITEM_KINDS.find((k) => ITEMS[k].folder === folder);
  return kind && SLUG.test(slug) ? { kind, slug } : undefined;
};

/** An item's page path, such as `studio/albums/antarctica`. */
export const itemPath = (kind: ItemKind, slug: string): string => `${ITEMS[kind].folder}/${slug}`;

/** A record's file, from the site's folder: `src/content/media/<page path>.yaml`. */
export const recordFile = (path: string): string => `${RECORDS_DIR}/${path}.yaml`;

/** A file's number as it shows in addresses: two digits at least (`01`, `112`). */
export const fileNumber = (n: number): string => String(n).padStart(2, "0");

/** A file's address, which is also its folder on the media host: `studio/albums/antarctica/01`. */
export const fileKey = (path: string, n: number): string => `${path}/${fileNumber(n)}`;

/** How a run turned out for one file. */
export const OUTCOMES = [
  "new",
  "details changed",
  "re-edited",
  "same",
  "renamed",
  "repaired",
  "missing",
  "removed",
] as const;

/** One file's outcome in a run. */
export type Outcome = (typeof OUTCOMES)[number];

/** The ways an item's files can be ordered: by time taken, by file name, or by a list. */
export const ORDERS = ["time", "name", "list"] as const;

/**
 * The tag groups a file's tags fall in, the top-level keywords of Lightroom's tree: who is in it
 * (people and pets), what it shows, and the scene (a trip's theme, or a part of a wedding day).
 */
export const TAG_GROUPS = ["who", "what", "scene"] as const;

/**
 * A tag is its path under its group, levels split by `|` as Lightroom writes them, such as
 * `Animals|Birds|Penguin`; its last level is the tag's name.
 */
export const tagLeaf = (path: string): string => path.split("|").at(-1)?.trim() ?? path;

/** Model release statuses that let a page name a person: a release, a limited one, or none needed. */
export const RELEASES = ["unlimited", "limited", "not needed", "none"] as const;

/** A model release status. */
export type Release = (typeof RELEASES)[number];

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

const text = z.string().trim().min(1);

/** A capture time: local time, with its offset when the file records one. */
export const TAKEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2})?$/;

/** The bytes a base64 string decodes to. */
const base64Bytes = (b64: string): number =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/** A picture's blurred preview: a tiny WebP as a data URI, shown while the picture loads. */
const preview = z
  .string()
  .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/, "a WebP data URI")
  .refine((uri) => base64Bytes(uri.slice(uri.indexOf(",") + 1)) <= PREVIEW_MAX_BYTES, {
    message: `at most ${PREVIEW_MAX_BYTES} bytes`,
  });

/** A file's tags, by group, each its path under the group (see {@link tagLeaf}). */
const tags = z.strictObject({
  who: z.array(text).optional(),
  what: z.array(text).optional(),
  scene: z.array(text).optional(),
});

/** Where a file was taken, at town level: never its own spot. */
const place = z.strictObject({
  town: text.optional(),
  state: text.optional(),
  country: text.optional(),
  /** The country's two-letter code. */
  code: z
    .string()
    .regex(/^[A-Z]{2}$/, "a two-letter country code")
    .optional(),
  /** The town's center, as latitude and longitude, for the map. */
  pin: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
});

/** The settings a picture was taken with. */
const exposure = z.strictObject({
  focal: z.number().positive().optional(),
  aperture: z.number().positive().optional(),
  shutter: z
    .string()
    .regex(/^(?:1\/\d+|\d+(?:\.\d+)?s)$/, "a shutter time, such as 1/500 or 2s")
    .optional(),
  iso: z.number().int().positive().optional(),
});

/** One file of an item. */
export const recordFileSchema = z.strictObject({
  /** Its number, the last part of its address. */
  n: z.number().int().positive(),
  kind: z.enum(FILE_KINDS),
  /** The original's file name, as sync last saw it. */
  name: text,
  /** A sha256 of its pixels (pictures and films) or of the whole file (anything else), in hex. */
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/, "a sha256 in hex"),
  /** 8 hex characters in every web copy's name, so a re-edited file gets new addresses. */
  version: z.string().regex(MEDIA_VERSION, "8 hex characters"),
  /** Left out of every page while set. */
  draft: z.literal(true).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  /** The widths of its web copies. */
  widths: z.array(z.number().int().positive()).min(1).optional(),
  /** A film's copies, by their short side in pixels: 1080, and 2160 for a 4K film. */
  copies: z.array(z.literal(FILM_COPIES)).min(1).optional(),
  /** A film's length, as m:ss. */
  duration: z
    .string()
    .regex(/^\d+:\d{2}$/, "a length as m:ss")
    .optional(),
  /** A PDF's page count. */
  pages: z.number().int().positive().optional(),
  /** Its size in bytes, for a PDF or other download. */
  bytes: z.number().int().positive().optional(),
  /** A download's media type, such as `model/3mf`. */
  type: z
    .string()
    .regex(/^[a-z]+\/[a-z0-9.+-]+$/, "a media type, such as model/3mf")
    .optional(),
  /** When it was taken: local time with its offset, such as 2024-12-28T09:25:01-03:00. */
  taken: z
    .string()
    .regex(TAKEN, "local time with its offset, such as 2024-12-28T09:25:01-03:00")
    .optional(),
  place: place.optional(),
  camera: text.optional(),
  lens: text.optional(),
  exposure: exposure.optional(),
  title: text.optional(),
  caption: text.optional(),
  alt: text.optional(),
  /** A short title for cards and link previews; the title when left out. */
  headline: text.optional(),
  tags: tags.optional(),
  /** Who took it. */
  creator: text.optional(),
  /** Who to credit, where it isn't the creator alone: "Photo by Jane Doe". */
  credit: text.optional(),
  /** Its copyright notice, such as "© 2024 Mark Kurtz". */
  copyright: text.optional(),
  license: text.optional(),
  /** Whether the people it names have signed a model release. */
  release: z.enum(RELEASES).optional(),
  /** The software it was edited with, as Toolkit names it. */
  software: text.optional(),
  preview: preview.optional(),
  /**
   * How large a picture shows in its album's grid of three columns: 1 (the default) one column, 2
   * two, 3 the whole row. A portrait picture is at most two columns wide.
   */
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});

/** One run of the media command that changed the record. */
export const runSchema = z.strictObject({
  /** When it ran, in UTC. */
  at: z.iso.datetime(),
  /** The command, as typed, such as `catalog set --title …`. */
  command: text,
  /** How many files had each outcome. */
  counts: z.partialRecord(z.enum(OUTCOMES), z.number().int().positive()).optional(),
  /** Each file's outcome, by number. */
  files: z.record(z.string().regex(/^\d+$/), z.enum(OUTCOMES)).optional(),
  /** What else changed, one line each. */
  notes: z.array(text).optional(),
});

/** What each kind of file needs before a page shows it. */
const NEEDS = {
  image: ["width", "height", "widths", "preview", "alt", "license"],
  video: ["width", "height", "copies", "duration", "preview", "alt", "license"],
  pdf: ["width", "height", "widths", "preview", "pages", "bytes"],
  file: ["bytes", "type"],
} as const satisfies Record<FileKind, readonly (keyof z.output<typeof recordFileSchema>)[]>;

/** Each kind of file in words. */
const NAMES: Readonly<Record<FileKind, string>> = {
  image: "picture",
  video: "film",
  pdf: "PDF",
  file: "download",
};

/** One item's media record. */
export const recordSchema = z
  .strictObject({
    kind: z.enum(ITEM_KINDS),
    /** Left out of pages, search, the sitemap and feeds while set. */
    draft: z.literal(true).optional(),
    /** The number of the file its card and share picture show; the first file otherwise. */
    cover: z.number().int().positive().optional(),
    /** How its page orders the files. */
    order: z.enum(ORDERS).default("time"),
    /** The file numbers in page order, for `order: list`. */
    list: z.array(z.number().int().positive()).optional(),
    /** Which files sync sends, overriding the default rule, such as `4+ stars, not private`. */
    select: text.optional(),
    /** Earlier page paths, which redirect here. */
    names: z.array(text).optional(),
    /** The next free file number: numbers are never given out twice. */
    next: z.number().int().positive().default(1),
    files: z.array(recordFileSchema).default([]),
    /** The runs that changed it, newest first. */
    runs: z.array(runSchema).default([]),
  })
  .superRefine((r, ctx) => {
    const seen = new Set<number>();
    r.files.forEach((f, i) => {
      if (seen.has(f.n))
        ctx.addIssue({ code: "custom", path: ["files", i, "n"], message: `${f.n} is used twice` });
      seen.add(f.n);
      if (f.n >= r.next)
        ctx.addIssue({
          code: "custom",
          path: ["files", i, "n"],
          message: `${f.n} is not below next (${r.next})`,
        });
      if (!ITEMS[r.kind].takes.includes(f.kind))
        ctx.addIssue({
          code: "custom",
          path: ["files", i, "kind"],
          message: `a ${r.kind} takes no ${f.kind} files`,
        });
      if (!f.draft)
        for (const key of NEEDS[f.kind])
          if (f[key] === undefined)
            ctx.addIssue({
              code: "custom",
              path: ["files", i, key],
              message: `every ${NAMES[f.kind]} that is not a draft needs its ${key}`,
            });
    });
    if (r.cover !== undefined && !seen.has(r.cover))
      ctx.addIssue({ code: "custom", path: ["cover"], message: `no file ${r.cover}` });
    for (const n of r.list ?? [])
      if (!seen.has(n)) ctx.addIssue({ code: "custom", path: ["list"], message: `no file ${n}` });
    if (r.order === "list" && !r.list)
      ctx.addIssue({ code: "custom", path: ["list"], message: "order: list needs a list" });
  });

/** One item's media record, as written. */
export type MediaRecordInput = z.input<typeof recordSchema>;
/** One item's media record, checked. */
export type MediaRecord = z.output<typeof recordSchema>;
/** One file in a record. */
export type RecordFile = z.output<typeof recordFileSchema>;
/** One run in a record. */
export type Run = z.output<typeof runSchema>;

/**
 * An item's files as its page shows them: drafts left out, in the record's order. Files with no
 * time sort after those with one; equal times fall back to the number.
 */
export const shownFiles = (r: MediaRecord): RecordFile[] => {
  const live = r.files.filter((f) => !f.draft);
  if (r.order === "list") {
    const at = new Map((r.list ?? []).map((n, i) => [n, i]));
    return live.toSorted(
      (a, b) => (at.get(a.n) ?? Infinity) - (at.get(b.n) ?? Infinity) || a.n - b.n,
    );
  }
  if (r.order === "name") return live.toSorted((a, b) => a.name.localeCompare(b.name) || a.n - b.n);
  return live.toSorted(
    (a, b) =>
      Number(!a.taken) - Number(!b.taken) || instantOf(a.taken) - instantOf(b.taken) || a.n - b.n,
  );
};

/** A capture time as milliseconds, reading a time with no offset as UTC. */
const instantOf = (taken: string | undefined): number =>
  taken ? Date.parse(/[+-]\d{2}:\d{2}$/.test(taken) ? taken : `${taken}Z`) : 0;

/** The file an item's card shows: its cover, else its first shown picture. */
export const coverFile = (r: MediaRecord): RecordFile | undefined => {
  const shown = shownFiles(r).filter((f) => f.kind === "image");
  return shown.find((f) => f.n === r.cover) ?? shown[0];
};
