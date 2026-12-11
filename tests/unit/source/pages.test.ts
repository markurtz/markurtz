// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Rules every page keeps (pages map rows 1 to 3 and 12, 0.1.0 N-138 and N-139): each page file has
// its own test file; every route renders with one h1, a title and a description; links to its pages
// and fixed-address files are relative; and no raw held mark shows.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { labels } from "../../../src/lib/content";
import { hasHeld } from "../../../src/lib/held";
import { PAGE_FILES, type Rendered, render, routesOf } from "../../helpers/pages";

const ROUTES = await routesOf();
const rendered = new Map<string, Rendered>();

beforeAll(async () => {
  const all = await Promise.all(ROUTES.map(render));
  ROUTES.forEach((r, i) => rendered.set(r.name, all[i] as Rendered));
}, 120_000);

const page = (name: string): Rendered => rendered.get(name) as Rendered;

/**
 * The raw held marks a reader would meet in a page's body: in its visible text, or in an attribute
 * such as an alt or a label. A missing fact shown as its marker on purpose doesn't count, nor does
 * a script's source.
 */
const rawHeld = (doc: Document): string[] => {
  const body = doc.body.cloneNode(true) as HTMLElement;
  for (const el of body.querySelectorAll("script, style, .tbd--ask")) el.remove();
  const attrs = [body, ...body.querySelectorAll("*")].flatMap((el) =>
    [...el.attributes].map((a) => a.value),
  );
  return [body.textContent ?? "", ...attrs].filter(hasHeld);
};

/** An address Astro gave a bundled file: /_astro/ in a build, the source file in the container. */
const BUNDLED = /^\/(?:_astro\/|_image\/|@fs\/)|\?astro&type=script/;

const SITE = ROUTES.filter((r) => !r.file.startsWith("embed/")).map((r) => r.name);
const ALL = ROUTES.map((r) => r.name);
/**
 * The 404 page is served at any depth, so its links start at the site's root instead
 * (tests/unit/pages/404.test.ts checks them).
 */
const RELATIVE = ROUTES.filter((r) => r.file !== "404.astro").map((r) => r.name);

describe("every page file", { tags: ["smoke"] }, () => {
  test("there is a route for every kind of page", () => {
    expect(ROUTES.length).toBeGreaterThan(50);
  });

  test.each(PAGE_FILES)("%s has its own test file", (file) => {
    expect(existsSync(`tests/unit/pages/${file.replace(/\.astro$/, ".test.ts")}`)).toBe(true);
  });
});

describe("every page", { tags: ["smoke"] }, () => {
  test.each(SITE)("%s has one h1, a title and a description", (name) => {
    const { head, body } = page(name);
    expect(body.match(/<h1\b/g)?.length).toBe(1);
    expect(head).toMatch(/<title>[^<]+<\/title>/);
    expect(head).toMatch(/<meta name="description" content="[^"]+"/);
  });

  test.each(RELATIVE)("%s links its pages and fixed-address files relatively", (name) => {
    const absolute = [...page(name).body.matchAll(/\s(?:href|src|srcset)="([^"]*)"/g)]
      .map((m) => m[1] ?? "")
      .filter((u) => u.startsWith("/") && !BUNDLED.test(u));
    expect(absolute).toEqual([]);
  });

  test.each(ALL)("%s shows no raw held mark", (name) => {
    const { head, doc } = page(name);
    expect(head).not.toMatch(/⟦|\[confirm/);
    expect(rawHeld(doc)).toEqual([]);
  });

  test("the page counts beacon stays out of every non-production build", () => {
    for (const name of SITE) expect(page(name).html).not.toContain("cloudflareinsights");
  });
});

/** Every page, layout and component source file, by path. */
const SOURCES: readonly string[] = ["src/pages", "src/layouts", "src/components"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(astro|ts)$/.test(f))
    .map((f) => join(dir, f))
    .toSorted(),
);

/**
 * A file read at build time: the file system module, or a `?raw` import. Pages and components take
 * what they show from modules (src/lib, the generated src/lib/tokens.ts), never by reading a source
 * file and picking it apart with a pattern, which breaks silently when that file's format changes.
 */
const FILE_READ =
  /\bfrom\s+["'](?:node:)?fs(?:\/promises)?["']|\brequire\(\s*["'](?:node:)?fs|\?raw["']/;

/** The `sub` each blog strip on a page asks for. */
const stripSubs = (source: string): string[] =>
  [...source.matchAll(/<PostStrip\b[^>]*\bsub="([^"]*)"/g)].map((m) => m[1] ?? "");

/** A page with the given body. */
const docOf = (body: string): Document =>
  new DOMParser().parseFromString(`<!doctype html><body>${body}</body>`, "text/html");

describe("the raw held mark check", { tags: ["regression"] }, () => {
  test.each([
    ["a guess in the text", "<p>Built in ⟦2019⟧.</p>"],
    ["a missing fact in the text", "<p>Built in [confirm year].</p>"],
    ["a mark in an attribute", '<img alt="A ⟦table⟧" src="x.webp">'],
  ])("catches %s", (_name, body) => {
    expect(rawHeld(docOf(body))).not.toEqual([]);
  });

  test("passes marks shown as markers, and a script's own text", () => {
    const body =
      '<p>Built in <span class="tbd" title="Held">2019</span>.</p>' +
      '<p>Year <span class="tbd tbd--ask">[confirm year]</span></p>' +
      '<script>const s = "[confirm x] ⟦y⟧";</script>';
    expect(rawHeld(docOf(body))).toEqual([]);
  });
});

describe("page and component source", { tags: ["sanity"] }, () => {
  test.each(SOURCES)("%s reads no file from disk", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(FILE_READ);
  });

  test.each([
    ['import { readFileSync } from "node:fs";'],
    ["import { readFile } from 'fs/promises';"],
    ['const fs = require("fs");'],
    ['import css from "../styles/tokens.css?raw";'],
  ])("the file-read rule catches %s", (line) => {
    expect(line).toMatch(FILE_READ);
  });

  test.each(SOURCES)("%s asks each blog strip for a post sub-section that exists", (file) => {
    for (const sub of stripSubs(readFileSync(file, "utf8")))
      expect(labels.posts.sub as readonly string[]).toContain(sub);
  });

  test("the strip rule reads the sub a page passes", () => {
    expect(stripSubs('<PostStrip section="professional" sub="speaking" />')).toEqual(["speaking"]);
  });
});
