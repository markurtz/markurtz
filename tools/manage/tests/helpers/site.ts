// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A copy of the tests' content in a scratch folder, for the catalog to change: MANAGE_SITE points
// the Site manager at it.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { Document, parse, parseDocument } from "yaml";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { localDir, quoteAmbiguous } from "../../src/catalog/records.ts";
import { tempFolder } from "./temp.ts";

/** The real site: its code. */
const SITE = resolve(import.meta.dirname, "../../../../apps/web");

/**
 * The content the tests work on: a small site of its own in the real one's layout, so an edit to
 * the real content never changes what a test reads.
 */
export const CONTENT = resolve(import.meta.dirname, "../fixtures/content");

/** Whether a file is the real site's content, which no copy takes. */
const isLive = (from: string): boolean =>
  relative(SITE, from).split(sep).slice(0, 2).join("/") === "src/content";

/**
 * A scratch site with a copy of the tests' content and no records; returns its folder.
 *
 * @param readable Keep every record but Studio's and Lab's (which the tests sync into), so the
 *   site can read the copy: a talk with only slides, Home's portrait and a post's figure name
 *   theirs by number.
 */
export const siteCopy = (readable = false): string => {
  const dir = tempFolder("manage-site-");
  const synced = [join(CONTENT, "studio", ""), join(CONTENT, "lab", "")];
  cpSync(CONTENT, join(dir, "src/content"), {
    recursive: true,
    filter: (from) =>
      basename(from) !== RECORD_NAME || (readable && !synced.some((d) => from.startsWith(d))),
  });
  return dir;
};

/** The caches the site's dev server keeps in its node_modules. */
const CACHES = new Set([".vite", ".astro"]);

/** What the site builds, installs, tests with or reports into, which a copy to run leaves out. */
const BUILT = new Set([
  "node_modules",
  "dist",
  ".astro",
  ".lighthouseci",
  "coverage",
  "test-results",
  "tests",
  "tmp",
]);

/**
 * A scratch copy of the whole site, for the Site manager to run its dev server on, with the real
 * site's packages and the tests' content, with no records for Studio (nothing sent yet) and the rest kept
 * (a talk with only slides needs its record, to build); returns its folder. It sits in this
 * package's ignored tmp folder: inside the repo, so the dev server may serve the packages it links
 * to, and not under test-results, which the dev server does not watch (edits would not redraw).
 */
export const siteToRun = (): string => {
  const scratch = resolve(import.meta.dirname, "../../tmp");
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, "site-"));
  cpSync(SITE, dir, {
    recursive: true,
    filter: (from) => {
      const [top] = relative(SITE, from).split(sep);
      return !BUILT.has(top ?? "") && !isLive(from);
    },
  });
  const studio = join(CONTENT, "studio", "");
  cpSync(CONTENT, join(dir, "src/content"), {
    recursive: true,
    filter: (from) => !(basename(from) === RECORD_NAME && from.startsWith(studio)),
  });
  // Its own node_modules of links to the site's packages: Vite and Astro keep their caches in it,
  // and copies that shared the site's would undo each other's (a page then fails to load).
  const modules = join(SITE, "node_modules");
  mkdirSync(join(dir, "node_modules"));
  for (const name of readdirSync(modules))
    if (!CACHES.has(name)) symlinkSync(join(modules, name), join(dir, "node_modules", name));
  return dir;
};

/** A picture's record entry, ready for the site. */
export const imageEntry = (n: number, extra: Record<string, unknown> = {}) => ({
  n,
  kind: "image",
  name: `IMG_${String(n).padStart(4, "0")}.jpg`,
  fingerprint: "a".repeat(64),
  version: "0123abcd",
  width: 1600,
  height: 1067,
  widths: [480, 960, 1600],
  preview: "data:image/webp;base64,UklGRg==",
  alt: "A penguin on a rock",
  license: "CC BY-NC 4.0",
  ...extra,
});

/**
 * Writes a record into a scratch site, in its item's page folder, its times quoted as the Site manager
 * writes them.
 */
export const putRecord = (site: string, path: string, record: Record<string, unknown>): string => {
  const file = join(site, "src/content", path, RECORD_NAME);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, quoteAmbiguous(new Document(record)).toString());
  return file;
};

/** Changes a record in a scratch site as a person's edit would: read, changed, written back. */
export const editRecord = (
  site: string,
  path: string,
  change: (record: Record<string, unknown> & { files: Record<string, unknown>[] }) => void,
): void => {
  const record = parse(readFileSync(join(site, "src/content", path, RECORD_NAME), "utf8")) as {
    files: Record<string, unknown>[];
  };
  change(record);
  putRecord(site, path, record);
};

/** Changes some of one file's words in a record, by its number. */
export const editFile = (
  site: string,
  path: string,
  n: number,
  words: Record<string, unknown>,
): void =>
  editRecord(site, path, (record) => {
    Object.assign(record.files.find((f) => f["n"] === n) as object, words);
  });

/**
 * Puts tags on a scratch site's lists in site.yaml, as accepting them does, so a picture's file
 * may bring them onto its record.
 */
export const listTags = (
  site: string,
  lists: Partial<Record<"who" | "what" | "scene", string[]>>,
) => {
  const file = join(site, "src/content/site.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  for (const [group, names] of Object.entries(lists))
    doc.setIn(["labels", "media", group], doc.createNode(names));
  writeFileSync(file, doc.toString());
};

/** A file in the scratch site's content, as text. */
export const content = (site: string, file: string): string =>
  readFileSync(join(site, "src/content", file), "utf8");

/**
 * How the end-to-end tests start Chromium: kept on this machine. Every other host goes through a
 * proxy that isn't there (Chromium never proxies this machine's own addresses), so the dev site's
 * pictures from the media host and a talk's video stills fail at once, as offline, rather than
 * reach the internet, which CI's firewall shuts on main.
 */
export const OFFLINE: { args: string[] } = {
  args: ["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=127.0.0.1;localhost"],
};

/** What this machine keeps of syncs under way, by its files' ending: their journals, by default. */
export const syncNotes = (end = ".jsonl"): string[] => {
  const dir = join(localDir(), "sync");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(end))
    .map((f) => join(dir, f));
};

/** An item's run log on this machine, oldest first. */
export const runLog = (path: string): Record<string, unknown>[] => {
  const dir = join(localDir(), "history", "runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .flatMap((f) => readFileSync(join(dir, f), "utf8").trim().split("\n"))
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((run) => run["item"] === path);
};
