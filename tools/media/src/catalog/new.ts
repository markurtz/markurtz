// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Making items, filled from their files.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse } from "yaml";
import {
  ITEM_KINDS,
  itemPath,
  parseItemPath,
  SLUG,
  type ItemKind,
} from "@markurtz/media-contract/records";
import { gather, kindOf } from "../meta/files.ts";
import { readFiles } from "../meta/engine.ts";
import type { Read } from "../meta/facts.ts";
import { byOf, InputError, type Job } from "../shared/job.ts";
import { andList } from "../shared/words.ts";
import { existing, withExifTool } from "../shared/run.ts";
import { contentDir } from "../shared/site.ts";
import { cameraOf } from "../sync/record.ts";
import { recordName } from "./gear.ts";
import { itemFileOf, lastOrder, writeItemFile } from "./items.ts";
import { emptyRecord, readRecord, recordPath, withRun, writeRecord } from "./records.ts";

/** What a folder's files say about the item they make. */
export interface FolderFacts {
  /** The folder's name, as its title. */
  readonly title: string;
  readonly files: number;
  /** The first and last capture times, `YYYY-MM-DD HH:MM:SS`. */
  readonly first?: string | undefined;
  readonly last?: string | undefined;
  /** Each town, in the order the files reach it, with its country and code. */
  readonly towns: readonly { town: string; country?: string; code?: string }[];
  readonly cameras: readonly string[];
  readonly lenses: readonly string[];
  readonly videos: number;
  /** The first picture by time, by its file name. */
  readonly cover?: string | undefined;
  /** The tags the files carry, most used first, with how many carry each. */
  readonly tags: readonly (readonly [tag: string, files: number])[];
}

/**
 * The words of a folder's name that name its item: a leading date is skipped, and the name stops
 * at the next date, dash or underscore (`2025-08 Burning Man` is `Burning Man`).
 */
export const folderTitle = (name: string): string =>
  name
    .replace(/^\d{4}(?:[-_. ]?\d{2}){0,2}[\s_.-]*/, "")
    .split(/\s*(?:[-_–—]|\b\d{4}\b)\s*/)[0]
    ?.trim() ?? "";

/** Letters that accents don't come off of. */
const LETTERS: Readonly<Record<string, string>> = {
  ð: "d",
  þ: "th",
  æ: "ae",
  ø: "o",
  ß: "ss",
  ł: "l",
};

/** A short name from a title: lower case, words joined by hyphens. */
export const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[ðþæøßł]/g, (c) => LETTERS[c] as string)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Each distinct value, in the order first seen. */
const distinct = (values: readonly (string | undefined)[]): string[] => [
  ...new Set(values.filter((v): v is string => Boolean(v))),
];

/** Whether two facts are both known and not the same. */
const differs = (a?: string, b?: string): boolean => a !== undefined && b !== undefined && a !== b;

/** What a folder's files say, from their reads. */
export const folderFacts = (folder: string, reads: readonly Read[]): FolderFacts => {
  const timed = reads
    .filter((r) => r.facts.taken)
    .toSorted((a, b) => (a.facts.taken as string).localeCompare(b.facts.taken as string));
  const towns = new Map<string, { town: string; country?: string; code?: string }>();
  // A town keeps its first place in the list, and takes its country and code from whichever file
  // names them: one file may have the town without them. A file that places a same-named town in
  // another country adds nothing, so a country and a code never come from two places.
  for (const r of timed.length ? timed : reads) {
    if (!r.facts.town) continue;
    const had = towns.get(r.facts.town);
    if (differs(had?.country, r.facts.country) || differs(had?.code, r.facts.countryCode)) continue;
    const country = had?.country ?? r.facts.country;
    const code = had?.code ?? r.facts.countryCode;
    towns.set(r.facts.town, {
      town: r.facts.town,
      ...(country ? { country } : {}),
      ...(code ? { code } : {}),
    });
  }
  const tagCount = new Map<string, number>();
  for (const r of reads)
    for (const t of new Set([...r.facts.who, ...r.facts.what, ...r.facts.scene]))
      tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const cover = (timed.length ? timed : reads).find((r) => r.info.kind !== "video");
  return {
    title: folderTitle(basename(folder)),
    files: reads.length,
    first: timed[0]?.facts.taken,
    last: timed.at(-1)?.facts.taken,
    towns: [...towns.values()],
    cameras: distinct(reads.map((r) => recordName(cameraOf(r.info)))),
    lenses: distinct(reads.map((r) => recordName(r.info.lens))),
    videos: reads.filter((r) => r.info.kind === "video").length,
    cover: cover ? basename(cover.info.file) : undefined,
    tags: [...tagCount].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  };
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day as `Dec 23, 2024`, and its parts. */
const day = (taken: string): { y: string; m: string; d: number } => ({
  y: taken.slice(0, 4),
  m: MONTHS[Number(taken.slice(5, 7)) - 1] as string,
  d: Number(taken.slice(8, 10)),
});

/** A span of days as the site writes them: `Jan 4–5, 2025`, `Aug 31–Sep 7, 2026`. */
export const datesText = (first: string, last: string): string => {
  const [a, b] = [day(first), day(last)];
  if (a.y !== b.y) return `${a.m} ${a.d}, ${a.y}–${b.m} ${b.d}, ${b.y}`;
  if (a.m !== b.m) return `${a.m} ${a.d}–${b.m} ${b.d}, ${a.y}`;
  return a.d === b.d ? `${a.m} ${a.d}, ${a.y}` : `${a.m} ${a.d}–${b.d}, ${a.y}`;
};

/**
 * Which part of the world a country is in, for Studio's region filter: its countries' two-letter
 * codes run together, read two letters at a time.
 */
const REGIONS: readonly [region: string, codes: string][] = [
  ["Polar", "AQGLSJ"],
  [
    "Europe",
    "ADALATBABEBGBYCHCYCZDEDKEEESFIFOFRGBGIGRHRHUIEIMISITLILTLULVMCMDMEMKMTNLNOPLPTRORSSESISKSMTRUAVAXK",
  ],
  ["Africa and Middle East", "AEBHDZEGILIQJOKEKWLBMAOMPSQASASNTNTZZA"],
];

/** The region a country code is in; the Americas for any other. */
export const regionOf = (code: string | undefined): string =>
  REGIONS.find(([, codes]) => code !== undefined && codes.match(/../g)?.includes(code))?.[0] ??
  "Americas";

/**
 * A new album's facts: what the files say, and a mark on each fact they can't, which a release
 * won't pass until Mark writes it.
 */
export const albumFacts = (
  slug: string,
  title: string,
  f: FolderFacts,
  order: number,
): Record<string, unknown> => {
  // Only an album whose files have capture times is made, so these are there.
  const first = f.first as string;
  const last = f.last as string;
  const countries = distinct(f.towns.map((t) => t.country));
  return {
    slug,
    region: regionOf(f.towns.find((t) => t.code !== undefined)?.code),
    title,
    place: f.towns.length
      ? andList(f.towns.map((t) => t.town)) +
        (countries.length === 1 ? `, ${countries[0] as string}` : "")
      : "[confirm place]",
    year: Number(first.slice(0, 4)),
    ...(first.slice(0, 4) !== last.slice(0, 4)
      ? { shown: `${first.slice(0, 4)}–${last.slice(2, 4)}` }
      : {}),
    dates: datesText(first, last),
    camera: f.cameras.length ? andList(f.cameras) : "[confirm camera]",
    ...(f.lenses.length ? { lenses: andList(f.lenses) } : {}),
    editor: "⟦Adobe Lightroom⟧",
    moment: "[confirm moment]",
    story: "[confirm story]",
    kinds: f.videos ? (f.videos === f.files ? ["video"] : ["photo", "video"]) : ["photo"],
    order: order + 1,
  };
};

/** A new project's facts, with a mark on each the files can't tell. */
export const projectFacts = (
  title: string,
  f: FolderFacts | undefined,
  tags: readonly string[],
  order: number,
  type: string,
): Record<string, unknown> => ({
  order: order + 1,
  title,
  desc: "[confirm desc]",
  year: f?.first ? Number(f.first.slice(0, 4)) : new Date().getFullYear(),
  type,
  tags: [...tags],
  build: {},
});

/** What the site's labels file allows a project. */
const projectLabels = (): { tag?: string[]; type?: string[] } =>
  (
    parse(readFileSync(join(contentDir(), "labels.yaml"), "utf8")) as {
      projects?: { tag?: string[]; type?: string[] };
    }
  ).projects ?? {};

/** The tags the site allows a project, from its labels file. */
const projectTags = (): string[] => projectLabels().tag ?? [];

/** The kinds of making a project can be (its type), from the site's labels file. */
export const projectTypes = (): string[] => projectLabels().type ?? [];

/** The short name an item gets: the one given (or a page path's), or its title's. */
const slugFor = (kind: ItemKind, word: string | undefined, title: string): string => {
  if (word !== undefined) {
    const at = parseItemPath(word);
    if (at && at.kind !== kind)
      throw new InputError(`${word} is a ${at.kind}'s page path, not a ${kind}'s`);
    const slug = at?.slug ?? word;
    if (!SLUG.test(slug)) throw new InputError(`"${word}" is not a short name such as burning-man`);
    return slug;
  }
  const slug = slugOf(title);
  if (!slug) throw new InputError("name the item, or give a folder to name it after");
  return slug;
};

/** Reads a folder's files, RAWs left out, for what they say about their item. */
const readFolder = async (folder: string): Promise<FolderFacts> => {
  const files = gather([folder]).filter((f) => kindOf(f) !== "raw");
  const { reads } = await withExifTool((tool) => readFiles(tool, files));
  return folderFacts(folder, reads);
};

/** The kinds an item can be made as: galleries come from a sync, and experiments have no pages. */
export const NEW_KINDS = ITEM_KINDS.filter((k) => k !== "gallery" && k !== "experiment");

/** An item to make. */
export interface NewInput {
  readonly kind: string;
  /** Its short name or page path; the folder's or title's otherwise. */
  readonly name?: string;
  /** The folder its files are in: its title, dates, places and camera come from them. */
  readonly from?: string;
  /** Its title; the folder's name otherwise. */
  readonly title?: string;
  /** A project's tags. */
  readonly tags?: readonly string[];
  /** A new project's kind of making, one of the site's project types: the site needs one. */
  readonly type?: string;
  /** Keep it off every page until it is switched live. */
  readonly draft?: boolean;
}

/** An item made, or with `dryRun` to be made. */
export interface Made {
  readonly path: string;
  readonly draft: boolean;
  /** Its record's file. */
  readonly record: string;
  /** Its own file, made or kept. */
  readonly item: string | undefined;
  /** The new file's facts, for an album or project made here. */
  readonly facts: Record<string, unknown> | undefined;
  /** What its folder's files say. */
  readonly folder: FolderFacts | undefined;
  readonly made: boolean;
}

/**
 * Makes an item, filled from its files: its title from the folder's name, its dates and towns
 * from the files, its camera and lenses, and the tags its files share. An album or a project gets
 * a new file of its own, with each fact it can't know marked for Mark to write before the release;
 * every other kind is written by hand first, and gets only its record here.
 *
 * @throws InputError for an item that can't be made as asked.
 */
export const newItem = async (input: NewInput, job: Job = {}): Promise<Made> => {
  const kind = NEW_KINDS.find((k) => k === input.kind);
  if (!kind) throw new InputError(`the kinds an item can be made as are ${NEW_KINDS.join(", ")}`);
  const folder =
    input.from === undefined ? undefined : (existing([input.from], "folder")[0] as string);
  const facts = folder ? await readFolder(folder) : undefined;
  const title = input.title ?? facts?.title ?? "";
  const slug = slugFor(kind, input.name, title);
  const path = itemPath(kind, slug);
  if (readRecord(path)) throw new InputError(`${path} has a record already`);
  const tags = input.tags ?? [];
  const file = itemFileOf({ kind, slug });
  const makes = (kind === "album" || kind === "project") && file && !existsSync(file);
  if (!makes && (!file || !existsSync(file)))
    throw new InputError(
      `${path} has no ${kind} yet: write ${file ?? `its folder in posts/ (<yyyy-mm>-${slug}/index.mdx)`} first`,
    );
  if (kind === "album" && !facts)
    throw new InputError("a new album needs the folder its files are in, to fill its facts");
  if (makes && kind === "album" && !facts?.first)
    throw new InputError(
      `the files in ${input.from} have no capture times, which an album's dates come from: fix their times first`,
    );
  if (tags.length && kind !== "project")
    throw new InputError(`tags are given for projects; a ${kind}'s tags come from its files`);
  const allowed = kind === "project" ? projectTags() : [];
  const unknown = tags.filter((t) => !allowed.includes(t));
  if (unknown.length)
    throw new InputError(
      `unknown project tag ${unknown.map((t) => `"${t}"`).join(", ")}: use ${allowed.join(", ")}`,
    );
  if (input.type !== undefined && kind !== "project")
    throw new InputError(`a type is given for projects, not a ${kind}`);
  const types = makes && kind === "project" ? projectTypes() : [];
  if (makes && kind === "project" && !types.includes(input.type ?? ""))
    throw new InputError(
      `${input.type === undefined ? "a new project needs its type" : `"${input.type}" isn't a project type`}: ${andList(types)}`,
    );
  const draft = input.draft === true;
  const itemFacts =
    !makes || !file
      ? undefined
      : kind === "album"
        ? albumFacts(slug, title, facts as FolderFacts, lastOrder("album"))
        : projectFacts(title || slug, facts, tags, lastOrder("project"), input.type as string);
  const made = (done: boolean): Made => ({
    path,
    draft,
    record: recordPath(path),
    item: file,
    facts: itemFacts,
    folder: facts,
    made: done,
  });
  if (job.dryRun === true) return made(false);
  if (itemFacts && file)
    writeItemFile(
      file,
      itemFacts,
      kind === "project" ? "[confirm what I built and how]" : undefined,
    );
  writeRecord(
    path,
    withRun(emptyRecord(kind, draft), byOf(job, "new"), [`made${draft ? " as a draft" : ""}`]),
  );
  return made(true);
};
