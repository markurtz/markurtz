// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog new <kind> [path] --from <folder>`: makes an item, filled from its files: its
 * title from the folder's name, its dates and towns from the files, its camera and lenses, and the
 * tags its files share. It shows everything and asks once. An album or a project gets a new file
 * of its own, with each fact it can't know marked for Mark to write before the release; every
 * other kind is written by hand first, and gets only its record here.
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
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { goAhead } from "../shared/ask.ts";
import { andList, count, EXIT } from "../shared/output.ts";
import { paths, text, withExifTool } from "../shared/run.ts";
import { contentDir } from "../shared/site.ts";
import { cameraOf } from "../sync/record.ts";
import { recordName } from "./gear.ts";
import { itemFileOf, lastOrder, writeItemFile } from "./items.ts";
import { emptyRecord, readRecord, recordPath, withRun, writeRecord } from "./records.ts";

const HINT = "media catalog new --help";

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
    for (const t of new Set([...r.facts.subject, ...r.facts.people, ...r.facts.theme]))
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
): Record<string, unknown> => ({
  order: order + 1,
  title,
  desc: "[confirm desc]",
  year: f?.first ? Number(f.first.slice(0, 4)) : new Date().getFullYear(),
  tags: [...tags],
  build: {},
});

/** The tag lists the site allows, from its labels file. */
const projectTags = (): string[] => {
  const labels = parse(readFileSync(join(contentDir(), "labels.yaml"), "utf8")) as {
    projects?: { tag?: string[] };
  };
  return labels.projects?.tag ?? [];
};

/** The short name a command's words give an item of a kind, or the folder's. */
const slugFor = (kind: ItemKind, word: string | undefined, title: string): string => {
  if (word !== undefined) {
    const at = parseItemPath(word);
    if (at && at.kind !== kind)
      throw new UsageError(`${word} is a ${at.kind}'s page path, not a ${kind}'s`, HINT);
    const slug = at?.slug ?? word;
    if (!SLUG.test(slug))
      throw new UsageError(`"${word}" is not a short name such as burning-man`, HINT);
    return slug;
  }
  const slug = slugOf(title);
  if (!slug) throw new UsageError("name the item, or give --from a folder to name it after", HINT);
  return slug;
};

/** Reads the files of `--from`. */
const readFolder = async (folder: string): Promise<FolderFacts> => {
  const files = gather([folder]).filter((f) => kindOf(f) !== "raw");
  const { reads } = await withExifTool((tool) => readFiles(tool, files));
  return folderFacts(folder, reads);
};

const run = async (ctx: Context): Promise<number> => {
  const { output, flags, words } = ctx;
  const [kindWord, pathWord, ...extra] = words;
  if (extra.length) throw new UsageError(`one item at a time, not ${extra.join(" ")}`, HINT);
  const kind = ITEM_KINDS.find((k) => k === kindWord);
  if (!kind)
    throw new UsageError(
      `name the kind first: ${ITEM_KINDS.filter((k) => k !== "gallery" && k !== "experiment").join(", ")}`,
      HINT,
    );
  if (kind === "gallery")
    throw new UsageError("client galleries are made by sync, with --to gallery", HINT);
  if (kind === "experiment") throw new UsageError("Lab experiments have no pages yet", HINT);
  const from = text(flags, "from");
  const folder = from === undefined ? undefined : (paths([from], HINT, "folder")[0] as string);
  const facts = folder ? await readFolder(folder) : undefined;
  const title = text(flags, "title") ?? facts?.title ?? "";
  const slug = slugFor(kind, pathWord, title);
  const path = itemPath(kind, slug);
  if (readRecord(path))
    throw new Error(`${path} has a record already: change it with media catalog set ${path}`);
  const tags = (text(flags, "tags") ?? "")
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const file = itemFileOf({ kind, slug });
  const makes = (kind === "album" || kind === "project") && file && !existsSync(file);
  if (!makes && (!file || !existsSync(file)))
    throw new Error(
      `${path} has no ${kind} yet: write ${file ?? `its folder in posts/ (<yyyy-mm>-${slug}/index.mdx)`} first, then run this again`,
    );
  if (kind === "album" && !facts)
    throw new UsageError("a new album needs --from <folder>, to fill its facts", HINT);
  if (makes && kind === "album" && !facts?.first)
    throw new Error(
      `the files in ${from} have no capture times, which an album's dates come from: fix them with media meta fix ${from}`,
    );
  if (tags.length && kind !== "project")
    throw new UsageError(`--tags is for projects; a ${kind}'s tags come from its files`, HINT);
  const allowed = kind === "project" ? projectTags() : [];
  const unknown = tags.filter((t) => !allowed.includes(t));
  if (unknown.length)
    throw new UsageError(
      `unknown project tag ${unknown.map((t) => `"${t}"`).join(", ")}: use ${allowed.join(", ")}`,
      HINT,
    );
  const draft = flags["draft"] === true;
  const itemFacts =
    !makes || !file
      ? undefined
      : kind === "album"
        ? albumFacts(slug, title, facts as FolderFacts, lastOrder("album"))
        : projectFacts(title || slug, facts, tags, lastOrder("project"));

  output.line(`${path}${draft ? " (draft)" : ""}`);
  output.line(`  record  ${recordPath(path)} (new)`);
  output.line(`  item    ${file} (${itemFacts ? "new" : "kept as it is"})`);
  for (const [k, v] of Object.entries(itemFacts ?? {}))
    output.line(`    ${k}: ${Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}`);
  if (facts) {
    output.line(
      `  from    ${count(facts.files, "file")}${facts.cover ? `, cover ${facts.cover}` : ""}${
        facts.towns.length ? `, ${count(facts.towns.length, "town")}` : ""
      }`,
    );
    if (facts.tags.length)
      output.line(
        `  tags    ${facts.tags
          .slice(0, 8)
          .map(([t, n]) => `${t} (${n})`)
          .join(", ")}`,
      );
  }
  const result = { path, draft, record: recordPath(path), item: file, facts: itemFacts };
  if (!(await goAhead(ctx, `Make ${path}?`))) {
    output.summary(flags["dry-run"] === true ? "Dry run: nothing was written." : "Nothing made.");
    output.result({ ...result, made: false });
    return EXIT.ok;
  }
  if (itemFacts && file)
    writeItemFile(
      file,
      itemFacts,
      kind === "project" ? "[confirm what I built and how]" : undefined,
    );
  writeRecord(
    path,
    withRun(emptyRecord(kind, draft), ctx.line ?? "media catalog new", [
      `made${draft ? " as a draft" : ""}`,
    ]),
  );
  output.summary(
    `Made ${path}${draft ? " as a draft" : ""}. Its files go up with: media sync ${from ?? "<folder>"} --to ${path}`,
  );
  output.result({ ...result, made: true });
  return EXIT.ok;
};

export const newCommand: Command = {
  name: "new",
  summary: "Make an item, filled from its files, and ask once",
  usage: "<kind> [path] --from <folder>",
  flags: {
    from: { value: "folder", help: "The files it is made from: title, dates, places and camera" },
    title: { help: "Its title; the folder's name otherwise", value: "words" },
    tags: { value: "tags", help: "A project's tags, split by commas" },
    draft: { help: "Keep it off every page until `media catalog live`" },
  },
  more: [
    "Kinds: album, project, recipe, talk, paper, post. An album or a project gets a new file;",
    "a recipe, talk, paper or post is written by hand first and gets its record here.",
    "",
    "Example:",
    "  media catalog new album --from ~/Pictures/2025-08\\ Burning\\ Man",
  ],
  run,
};
