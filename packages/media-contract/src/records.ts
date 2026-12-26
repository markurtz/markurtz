// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The media record of one item: an album, project, recipe, talk and so on, named by its page path
 * (`studio/albums/antarctica`). Each record is `media.yaml` in the item's folder in the site
 * (`src/content/<page folder>/`), beside its page document (`page.yaml`), holding the item's
 * files (number, fingerprint, sizes, facts, preview) and its runs, newest first. The Site manager
 * writes records and the site reads them, so both check them with this schema.
 *
 * A file's address is its item's page path and its number (`studio/albums/antarctica/01`); it is
 * also its folder on the media host. Numbers are never given out twice. Home's own pictures (the
 * site's, such as the portrait) are an item too: its folder is the content folder itself, and its
 * page path in a file's address is `home` (`home/01`).
 *
 * @module
 */

import { z } from "zod";
import { FILM_COPIES, MEDIA_VERSION, PREVIEW_MAX_BYTES } from "./files.ts";
import { RELEASES } from "./tags.ts";
import { HM, realDay, SS, YMD } from "./time.ts";

/** Where the items' folders live, from the site's folder (apps/web). */
export const CONTENT_DIR = "src/content";

/** A record's file name in its item's folder. */
export const RECORD_NAME = "media.yaml";

/** A page document's file name in its item's folder. */
export const PAGE_NAME = "page.yaml";

/** The kinds of item that hold files. */
export const ITEM_KINDS = [
  "home",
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
const FILE_KINDS = ["image", "video", "pdf", "file"] as const;

/** A kind of file: a picture, a film, a PDF, or any other download (3D, CAD, data). */
export type FileKind = (typeof FILE_KINDS)[number];

/**
 * Each kind of item: the folder its page paths sit in, and the kinds of file it takes. A kind that
 * takes none has no media record: packages/content's kinds say so too (`media: false`).
 */
export const ITEMS: Readonly<
  Record<ItemKind, { readonly folder: string; readonly takes: readonly FileKind[] }>
> = {
  home: { folder: "", takes: ["image", "video", "pdf", "file"] },
  album: { folder: "studio/albums", takes: ["image", "video"] },
  gallery: { folder: "studio/clients", takes: ["image", "video"] },
  project: { folder: "lab/projects", takes: ["image", "video", "pdf", "file"] },
  recipe: { folder: "lab/recipes", takes: ["image", "video"] },
  experiment: { folder: "lab/experiments", takes: ["image", "video"] },
  talk: { folder: "professional/speaking", takes: ["image", "video", "pdf"] },
  paper: { folder: "professional/research", takes: ["pdf"] },
  post: { folder: "blog/posts", takes: ["image", "video", "pdf", "file"] },
};

/** Home's page path in its files' addresses: its folder is the content folder itself. */
export const HOME = "home";

/** An item's short name, the last part of its page path: lower case, words joined by hyphens. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A path without the slashes at either end: `/lab/recipes/` is `lab/recipes`. */
export const trimSlashes = (path: string): string => {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start++;
  while (end > start && path[end - 1] === "/") end--;
  return path.slice(start, end);
};

/**
 * The kind and short name a page path names.
 *
 * @param path A page path, such as `studio/albums/antarctica`; slashes at either end are ignored.
 * @returns Its kind and short name, or undefined when it names no item.
 */
export const parseItemPath = (path: string): { kind: ItemKind; slug: string } | undefined => {
  const clean = trimSlashes(path);
  if (clean === HOME) return { kind: "home", slug: HOME };
  const at = clean.lastIndexOf("/");
  const folder = clean.slice(0, Math.max(at, 0));
  const slug = clean.slice(at + 1);
  const kind = ITEM_KINDS.find((k) => k !== "home" && ITEMS[k].folder === folder);
  return kind && SLUG.test(slug) ? { kind, slug } : undefined;
};

/** An item's page path, such as `studio/albums/antarctica`. */
export const itemPath = (kind: ItemKind, slug: string): string =>
  kind === "home" ? HOME : `${ITEMS[kind].folder}/${slug}`;

/** A hosted post's folder, which adds the month it ran to its slug: `blog/posts/2023-03-<slug>`. */
export const POST_FOLDER = /^(blog\/posts\/)(\d{4}-\d{2})-(.+)$/;

/**
 * The page path an item's folder names: the folder itself, but for a post, whose folder starts
 * with its month (`blog/posts/2023-03-a-post` is `blog/posts/a-post`), and Home's, the content
 * folder itself (`` is `home`).
 */
export const pathOfFolder = (folder: string): string =>
  folder === "" ? HOME : folder.replace(POST_FOLDER, "$1$3");

/**
 * The item folder a record's file names, from the content folder: `studio/albums/a/media.yaml` is
 * `studio/albums/a`, and `media.yaml` alone is Home's (``); undefined for any other file.
 */
export const folderOfRecord = (file: string): string | undefined =>
  file === RECORD_NAME
    ? ""
    : file.endsWith(`/${RECORD_NAME}`)
      ? file.slice(0, -RECORD_NAME.length - 1)
      : undefined;

/** A file in an item's folder, from the site's folder; Home's folder is the content folder. */
const inFolder = (folder: string, name: string): string =>
  [CONTENT_DIR, folder, name].filter(Boolean).join("/");

/**
 * A record's file, from the site's folder: `src/content/<folder>/media.yaml`.
 *
 * @param folder The item's folder in the content folder: its page path, but for a post, whose
 *   folder starts with its month (see {@link pathOfFolder}).
 */
export const recordFile = (folder: string): string => inFolder(folder, RECORD_NAME);

/** A page document's file, from the site's folder: `src/content/<folder>/page.yaml`. */
export const pageFile = (folder: string): string => inFolder(folder, PAGE_NAME);

/** The kinds whose page folder holds a page document, and so its covers; talks and papers have none. */
export const PAGE_KINDS: readonly ItemKind[] = [
  "home",
  "album",
  "project",
  "recipe",
  "experiment",
  "post",
];

/** Whether an item's page has covers to set: its page path names a kind with a page document. */
export const hasCovers = (path: string): boolean => {
  const kind = parseItemPath(path)?.kind;
  return kind !== undefined && PAGE_KINDS.includes(kind);
};

/** A file's number as it shows in addresses: two digits at least (`01`, `112`). */
export const fileNumber = (n: number): string => String(n).padStart(2, "0");

/** A file's address, which is also its folder on the media host: `studio/albums/antarctica/01`. */
export const fileKey = (path: string, n: number): string => `${path}/${fileNumber(n)}`;

/** How a run turned out for one file. */
const OUTCOMES = [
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

export { RELEASES, TAG_GROUPS, tagLeaf, type Release, type TagGroup } from "./tags.ts";

const text = z.string().trim().min(1);

/** A capture time: local time, with its offset when the file records one. */
export const TAKEN = new RegExp(`^${YMD}T${HM}:${SS}(?:Z|[+-]${HM})?$`);

/** The bytes a base64 string decodes to. */
const base64Bytes = (b64: string): number =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/** A picture's blurred preview: a tiny WebP as a data URI, shown while the picture loads. */
export const preview = z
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

/** Where a file was taken, at town level or by a named place: never its own spot. */
const place = z.strictObject({
  /** A named place, such as a harbour or an island, which needs no town. */
  name: text.optional(),
  town: text.optional(),
  state: text.optional(),
  country: text.optional(),
  /** The country's two-letter code. */
  code: z
    .string()
    .regex(/^[A-Z]{2}$/, "a two-letter country code")
    .optional(),
  /** The town's or the named place's center, as latitude and longitude, for the map. */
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
  /**
   * Set for a picture exported with HDR (a JPEG with a gain map): each of its widths has an HDR
   * copy too, which HDR screens get in the large views.
   */
  hdr: z.literal(true).optional(),
  /** A film's copies, by their short side in pixels: 1080, and 2160 for a 4K film. */
  copies: z.array(z.literal(FILM_COPIES)).min(1).optional(),
  /** A film's length, as m:ss. */
  duration: z
    .string()
    .regex(/^\d+:[0-5]\d$/, "a length as m:ss")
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
    // One message for one fault: a time of the wrong shape is not also told its day is unreal.
    .refine((value) => !TAKEN.test(value) || realDay(value), {
      error: "a day the calendar has, such as 2024-02-29",
    })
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

/** One run of the Site manager that changed the record. */
const runSchema = z.strictObject({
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
          message: `${/^[aeiou]/.test(r.kind) ? "an" : "a"} ${r.kind} takes no ${f.kind} files`,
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

/**
 * A capture time as milliseconds, reading a time with no offset as UTC; 0 for none, and for text
 * that is no time, so an order by it never compares with NaN.
 */
const instantOf = (taken: string | undefined): number => {
  if (!taken) return 0;
  const at = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(taken) ? taken : `${taken}Z`);
  return Number.isNaN(at) ? 0 : at;
};

/**
 * The file an item's card shows: its first cover that is a shown picture, else its first shown
 * picture.
 *
 * @param covers Its page's covers (`top.covers` in its page document), by number.
 */
export const coverFile = (
  r: MediaRecord,
  covers: readonly (number | string)[] = [],
): RecordFile | undefined => {
  const shown = shownFiles(r).filter((f) => f.kind === "image");
  return covers.map((n) => shown.find((f) => f.n === n)).find(Boolean) ?? shown[0];
};
