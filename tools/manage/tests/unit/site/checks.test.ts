// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The checks the panel runs after each write, each on the row it is about: the kind's schema,
// the format's checks against the pictures, pointers to no page, GPS and serial numbers, and held
// marks, which only warn.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { checksOf, pageCheck, rowAt } from "../../../src/site/checks.ts";
import { readPage } from "../../../src/site/document.ts";
import { scratch } from "../../helpers/media.ts";
import { SITE } from "../../helpers/site.ts";

let site: string;
let content: string;

/** Writes these files into the content folder, by path. */
const put = (files: Record<string, string>): void => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(content, path, ".."), { recursive: true });
    writeFileSync(join(content, path), text);
  }
};

const FOLDERS = [
  "",
  "studio",
  "studio/albums/drake",
  "professional/software",
  "blog/posts/2023-03-a-post",
];

beforeEach(() => {
  site = scratch();
  content = join(site, "src/content");
  mkdirSync(content, { recursive: true });
  cpSync(join(SITE, "src/content/site.yaml"), join(content, "site.yaml"));
  vi.stubEnv("MANAGE_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** An album's page with every key its kind needs, then these lines. */
const album = (...more: string[]): string =>
  [
    "title: The Drake",
    "summary: Rough seas.",
    "date: 2024-12-23",
    "tags: [photo]",
    "facts:",
    "  region: Polar",
    "  place: The Drake Passage",
    "  camera: Canon EOS R8",
    "  editor: Lightroom",
    ...more,
    "",
  ].join("\n");

const RECORD = `kind: album
next: 2
files:
  - n: 1
    kind: image
    name: a.jpg
    fingerprint: ${"f".repeat(64)}
    version: 0a1b2c3d
    width: 960
    height: 640
    widths: [480, 960]
    place: { town: Ushuaia, country: Argentina }
runs: []
`;

describe("checks", { tags: ["smoke"] }, () => {
  test("a page that passes has none; a folder with no page has none", () => {
    put({
      "studio/albums/drake/page.yaml": album(
        "covers: [1]",
        "body:",
        "  - section: Ushuaia",
        "    places: [Ushuaia]",
      ),
      "studio/albums/drake/media.yaml": RECORD,
    });
    expect(checksOf(content, "studio/albums/drake", FOLDERS)).toEqual([]);
    expect(checksOf(content, "studio/albums/none", FOLDERS)).toEqual([]);
  });

  test("the schema's problems go on their rows, unknown keys named where they are written", () => {
    put({
      "studio/albums/drake/page.yaml":
        "title: The Drake\nwhat: no\nfacts:\n  boat: Ortelius\nbody:\n  - text: Swells.\n  - media: nine\n",
    });
    const found = checksOf(content, "studio/albums/drake", FOLDERS);
    expect(found).toEqual(
      expect.arrayContaining([
        { row: "details", message: expect.stringMatching(/^what: "what" is not a page key/) },
        { row: "facts", message: 'facts.boat: "boat" is not one of its keys' },
        { row: "body.1", message: expect.stringMatching(/^body\.1/) },
        { row: "details", message: expect.stringMatching(/^date: /) },
      ]),
    );
    expect(found.every((f) => f.warn === undefined)).toBe(true);
  });

  test("the format's checks against the pictures: covers, rows and rules", () => {
    put({
      "studio/albums/drake/page.yaml": album(
        "covers: [7]",
        "body:",
        "  - text: Swells.",
        "    after: 9",
        "  - section: Neko",
        "    places: [Neko Harbour]",
      ),
      "studio/albums/drake/media.yaml": RECORD,
    });
    expect(checksOf(content, "studio/albums/drake", FOLDERS)).toEqual([
      { row: "pictures", message: "top.covers: media.yaml has no item 7" },
      { row: "body.1", message: 'section "neko": no picture or film was taken in "Neko Harbour"' },
      {
        row: "body.0",
        message: expect.stringMatching(/^block "[^"]+": media.yaml has no item 9$/),
      },
    ]);
  });

  test("links and picked cards to no page; a link to the dev site; a broken file", () => {
    put({
      "page.yaml": [
        "title: Mark Kurtz",
        "body:",
        "  - text: See [the album](/studio/albums/drake/) and [old](/studio/albums/gone).",
        "  - cards:",
        "      - /studio/albums/drake",
        "      - /blog/posts/2023-03-a-post",
        "      - /blog/a-post",
        "      - /studio/albums/gone: Gone.",
        "  - text: The [dev site](https://dev.markurtz.com/).",
        "",
      ].join("\n"),
    });
    expect(checksOf(content, "", FOLDERS)).toEqual([
      { row: "body.0", message: expect.stringContaining("/studio/albums/gone goes to no page") },
      { row: "body.2", message: expect.stringContaining("goes to the dev site") },
      { row: "body.1", message: "body.1.cards: /studio/albums/gone is no page of the site" },
    ]);
    put({ "studio/page.yaml": "title: [unclosed\n" });
    expect(checksOf(content, "studio", FOLDERS)).toEqual([
      { row: "details", message: expect.any(String) },
    ]);
  });

  test("a role's built list points at pages; a GPS position or serial number is refused", () => {
    put({
      "professional/experience/acme/page.yaml":
        "title: Acme\ndate: 2020\nfacts:\n  titles: [Engineer]\n  built: [/professional/software, /professional/software/none]\n",
      "studio/albums/drake/page.yaml": "title: The Drake\ndate: 2024-12-23\nlatitude: 1\n",
      "studio/albums/drake/media.yaml": RECORD.replace("runs: []", "runs: []\nSerialNumber: 9"),
    });
    expect(checksOf(content, "professional/experience/acme", FOLDERS)).toContainEqual({
      row: "facts",
      message: "facts.built: /professional/software/none is no page of the site",
    });
    const found = checksOf(content, "studio/albums/drake", FOLDERS);
    expect(found).toContainEqual({
      row: "details",
      message: "page.yaml holds latitude: take it out",
    });
    expect(found).toContainEqual({
      row: "pictures",
      message: "media.yaml holds SerialNumber: take it out",
    });
    // Words that name one are words: only a key is refused.
    put({
      "studio/albums/drake/page.yaml":
        "title: The Drake\nsummary: 'Set it like the serial: 9600 baud, at lat: 0'\nbody:\n  - text: 'gps: off'\n",
      "studio/albums/drake/media.yaml": "files:\n  - n: 1\n    exif: [{ LensSerialNumber: 9 }]\n",
    });
    const words = checksOf(content, "studio/albums/drake", FOLDERS);
    expect(words.filter((f) => f.message.includes("take it out"))).toEqual([
      { row: "pictures", message: "media.yaml holds LensSerialNumber: take it out" },
    ]);
    put({ "studio/albums/drake/media.yaml": "files: [\n" });
    expect(checksOf(content, "studio/albums/drake", FOLDERS)).toContainEqual({
      row: "pictures",
      message: expect.stringMatching(/^media\.yaml: /),
    });
  });

  test("gear by Toolkit's names, as the site reads them; any name with no Toolkit page", () => {
    put({
      "lab/projects/table/page.yaml":
        "title: Table\nfacts:\n  gear: [DeWalt DW735X thickness planer, No such saw]\n",
    });
    const gear = () =>
      checksOf(content, "lab/projects/table", ["lab/projects/table"]).filter((f) =>
        f.message.startsWith("gear:"),
      );
    // No Toolkit page here: nothing to read the names against.
    expect(gear()).toEqual([]);
    mkdirSync(join(content, "toolkit"));
    cpSync(join(SITE, "src/content/toolkit/page.yaml"), join(content, "toolkit/page.yaml"));
    expect(gear()).toEqual([
      {
        row: rowAt(["facts", "gear", 1]),
        message: `gear: "No such saw" isn't in Toolkit; use its name there`,
      },
    ]);
  });

  test("a recipe's steps use recipes beside it", () => {
    const recipes = ["lab/recipes/stew", "lab/recipes/biscuits"];
    put({
      "lab/recipes/stew/page.yaml": "title: Stew\nbody:\n  - text: Warm.\n  - cook: Steps\n",
      "lab/recipes/stew/recipe.cook":
        "Serve with @./biscuits{2} and @./no-such{}.\nAdd @salt{1%tsp} and @./biscuits{}.\n",
    });
    const found = checksOf(content, "lab/recipes/stew", recipes).filter((f) =>
      f.message.startsWith("recipe.cook"),
    );
    expect(found).toEqual([
      { row: "body.1", message: "recipe.cook: @./no-such is no recipe beside this one" },
    ]);
    put({ "lab/recipes/stew/page.yaml": "title: Stew\n" });
    expect(
      checksOf(content, "lab/recipes/stew", ["lab/recipes/stew"]).filter((f) =>
        f.message.startsWith("recipe.cook"),
      ),
    ).toEqual([
      { row: "details", message: "recipe.cook: @./biscuits is no recipe beside this one" },
      { row: "details", message: "recipe.cook: @./no-such is no recipe beside this one" },
    ]);
  });

  test("held marks warn, by line", () => {
    put({
      "about/page.yaml":
        "title: About\nsummary: I build ⟦guessed words⟧.\nbody:\n  - text: Since 2012 [confirm year].\n",
    });
    expect(checksOf(content, "about", FOLDERS)).toEqual([
      { row: "details", message: "line 2: ⟦guessed words⟧ is held", warn: true },
      { row: "details", message: "line 4: [confirm year] is held", warn: true },
    ]);
  });

  test("a mark held in a page's Cooklang file warns too, by its file and line", () => {
    put({
      "lab/recipes/rolls/page.yaml": "title: Rolls\n",
      "lab/recipes/rolls/recipe.cook": "---\nservings: 4\n---\n\n[confirm the steps]\n",
    });
    expect(checksOf(content, "lab/recipes/rolls", FOLDERS).filter((c) => c.warn)).toEqual([
      { row: "details", message: "recipe.cook line 5: [confirm the steps] is held", warn: true },
    ]);
  });

  test("a fact New left to confirm says so in words, once: to fill in, or a guess", () => {
    put({
      "about/page.yaml":
        "title: About # [confirm the region]\ndraft: true\nsummary: '[confirm the course]'\n",
    });
    expect(checksOf(content, "about", FOLDERS)).toEqual([
      { row: "details", message: "Region is still a guess", warn: true, fill: true },
      { row: "details", message: "Course is still to fill in", warn: true, fill: true },
    ]);
  });

  test("the page as the panel reads it carries its failed checks, each on a row it lists", () => {
    put({
      "studio/albums/drake/page.yaml": "title: The Drake\nfacts:\n  boat: Ortelius\n",
    });
    const page = readPage(content, "/studio/albums/drake/");
    expect("failed" in page && page.failed).toEqual(
      expect.arrayContaining([
        { row: "facts", message: 'facts.boat: "boat" is not one of its keys' },
      ]),
    );
  });
});

describe("where a check goes", { tags: ["smoke"] }, () => {
  test("by its place in page.yaml", () => {
    expect(rowAt(["body", 3, "text"])).toBe("body.3");
    expect(rowAt(["facts", "venue"])).toBe("facts");
    expect(rowAt(["title"])).toBe("details");
    expect(rowAt([])).toBe("details");
  });

  test("a path under a part no page holds isn't the content's to check", () => {
    const exists = pageCheck(FOLDERS);
    expect(exists("/")).toBe(true);
    expect(exists("/studio/albums/drake/3")).toBe(true);
    expect(exists("/studio/nothing")).toBe(false);
    expect(exists("/search")).toBe(true);
  });
});
