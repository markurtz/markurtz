// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's page document: read for the Page view, and written by a Sync with the edits made
// there, keeping Mark's own comments, ids and formatting; refused when the file changed since or
// the page it makes fails the build's checks.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { MediaRecord } from "@markurtz/media-contract/records";
import type { PageEdit } from "../../../../src/app/page/edits.ts";
import { planPage, readPage, writePage } from "../../../../src/app/page/file.ts";
import { imageEntry, siteCopy } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
let site = "";
let file = "";

/** A page document as Mark writes one: comments, one-line lists, keys of his own. */
const HAND = `# The Antarctica trip.
title: Silence at the Bottom of the World
summary: Kayaking with penguins.
date: 2024-12-23
until: 2025-01-03
tags: [photo]
top: behind # over the photo
covers: [3, 1]
facts:
  region: Polar # the album's own key
  place: The Antarctic Peninsula
  camera: Canon EOS R8
  editor: Adobe Lightroom
body:
  - text: Ending 2024 in Antarctica.
  - note: Hello.
    id: hello
    before: 1 # by the first
  # The days on the water.
  - section: At sea # two days
    id: at-sea
    from: 2024-12-24
    to: 2024-12-25
  - place: { section: at-sea }
    id: map
    look: map-card
    end: true
  - section:
    id: ice
    what: [Ice]
`;

/** The facts an album's page needs, and nothing else. */
const BARE = `title: A
summary: B.
date: 2024-12-23
tags: [photo]
facts:
  region: Polar
  place: Here
  camera: Canon EOS R8
  editor: Adobe Lightroom
`;

/** The album's record: four pictures, one of them of ice. */
const RECORD = {
  kind: "album",
  next: 5,
  files: [1, 2, 3, 4].map((n) => imageEntry(n, n === 2 ? { tags: { what: ["Ice"] } } : {})),
  runs: [],
} as unknown as MediaRecord;

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  file = join(site, "src/content", ANT, "page.yaml");
  writeFileSync(file, HAND);
  return () => vi.unstubAllEnvs();
});

/** The page's stamp now. */
const stamp = (): string => readPage(ANT).stamp;

describe("reading a page", { tags: ["smoke"] }, () => {
  test("its layout, its head, and a stamp of the file", () => {
    const read = readPage(ANT);
    expect(read).toMatchObject({
      kind: "page",
      file: `src/content/${ANT}/page.yaml`,
      head: { title: "Silence at the Bottom of the World", date: "2024-12-23" },
      problems: [],
    });
    expect(read.stamp).toMatch(/^[0-9a-f]{16}$/);
    expect(read.layout).toMatchObject({
      flow: "time",
      top: { layout: "behind", covers: [3, 1] },
      intro: "Ending 2024 in Antarctica.",
    });
    expect(read.layout.sections.map((s) => s.id)).toEqual(["at-sea", "ice"]);
    expect(read.layout.blocks.map((b) => [b.id, b.at])).toEqual([
      ["hello", { before: 1 }],
      ["map", { end: "at-sea" }],
    ]);
    expect(read.head).toMatchObject({ summary: "Kayaking with penguins." });
  });

  test("a talk has no page; a page missing, unreadable or wrong says why", () => {
    expect(readPage("professional/speaking/what-survives-compression")).toMatchObject({
      kind: "none",
      stamp: "none",
    });
    writeFileSync(file, "title: [unclosed\n");
    expect(readPage(ANT).problems[0]).toContain("page.yaml");
    // A problem is named where it is in page.yaml: a row, or a fact.
    writeFileSync(file, `${BARE}body:\n  - note: 3\n`);
    expect(readPage(ANT).problems.join("\n")).toContain("body.0.note");
    writeFileSync(file, BARE.replace("  region: Polar\n", ""));
    expect(readPage(ANT).problems.join("\n")).toContain("facts.region");
    writeFileSync(file, `${BARE}sections: []\n`);
    expect(readPage(ANT).problems.join("\n")).toContain("sections");
    rmSync(file);
    expect(readPage(ANT)).toMatchObject({
      kind: "page",
      stamp: "none",
      problems: [`src/content/${ANT}/page.yaml isn't there`],
    });
  });

  test("a page's head has its title, summary and date", () => {
    writeFileSync(file, BARE);
    expect(readPage(ANT).head).toEqual({ title: "A", summary: "B.", date: "2024-12-23" });
    const talk = readPage("professional/speaking/what-survives-compression");
    expect(talk.kind).toBe("none");
  });
});

describe("writing a page's edits", { tags: ["smoke"] }, () => {
  test("only what changed is written: comments, ids and one-line lists stay", () => {
    const edits: PageEdit[] = [
      { op: "top", title: "Covers", covers: [2, 3] },
      { op: "intro", title: "Intro", text: "Ending 2024 at the bottom of the world." },
      {
        op: "add-section",
        title: "Add Land",
        section: { id: "land", title: "Land", rule: { items: [4] } },
      },
      { op: "move-section", title: "Move Ice", id: "ice", index: 0 },
      { op: "section", title: "Retitle", id: "at-sea", set: { title: "On the water" } },
      {
        op: "add-block",
        title: "Add a note",
        block: { id: "note-1", type: "note", text: "Windy.", at: { after: 2 }, width: 2 },
      },
      { op: "block", title: "Wider", id: "map", set: { width: 2 } },
      { op: "move-block", title: "Move", id: "map", index: 0 },
    ];
    const done = writePage(ANT, { base: stamp(), edits }, RECORD);
    expect(done).toEqual({
      file: `src/content/${ANT}/page.yaml`,
      edits: edits.map((e) => e.title),
      written: true,
    });
    expect(readFileSync(file, "utf8")).toBe(`# The Antarctica trip.
title: Silence at the Bottom of the World
summary: Kayaking with penguins.
date: 2024-12-23
until: 2025-01-03
tags: [photo]
top: behind # over the photo
covers: [2, 3]
facts:
  region: Polar # the album's own key
  place: The Antarctic Peninsula
  camera: Canon EOS R8
  editor: Adobe Lightroom
body:
  - text: Ending 2024 at the bottom of the world.
  - note: Hello.
    id: hello
    before: 1 # by the first
  - note: Windy.
    id: note-1
    width: 2
    after: 2
  - section:
    id: ice
    what: [Ice]
  # The days on the water.
  - section: On the water # two days
    id: at-sea
    from: 2024-12-24
    to: 2024-12-25
  - place: { section: at-sea }
    id: map
    look: map-card
    end: true
    width: 2
  - section: Land
    items: [4]
`);
  });

  test("a rule changed part by part keeps its map, swapping the parts that changed", () => {
    writePage(
      ANT,
      {
        base: stamp(),
        edits: [
          {
            op: "section",
            title: "Ice photos",
            id: "ice",
            set: { rule: { what: ["Ice"], kind: "photo" } },
          },
          { op: "block", title: "By the second", id: "hello", set: { at: { after: 2 } } },
        ],
      },
      RECORD,
    );
    const text = readFileSync(file, "utf8");
    expect(text).toContain("    id: ice\n    what: [Ice]\n    kind: photo\n");
    expect(text).toContain("  - note: Hello.\n    id: hello\n    after: 2\n");
  });

  test("lines the edits don't touch stay as written; an edit that changes nothing writes nothing", () => {
    const spaced = HAND;
    writeFileSync(file, spaced);
    writePage(
      ANT,
      { base: stamp(), edits: [{ op: "intro", title: "Intro", text: "New." }] },
      RECORD,
    );
    expect(readFileSync(file, "utf8")).toBe(
      spaced.replace("text: Ending 2024 in Antarctica.", "text: New."),
    );
    writeFileSync(file, spaced);
    writePage(
      ANT,
      {
        base: stamp(),
        edits: [{ op: "intro", title: "Intro", text: "Ending 2024 in Antarctica." }],
      },
      RECORD,
    );
    expect(readFileSync(file, "utf8")).toBe(spaced);
  });

  test("taking things out: the top's keys, the intro, every section and block", () => {
    const edits: PageEdit[] = [
      { op: "top", title: "No top", layout: null, covers: null },
      { op: "intro", title: "No intro", text: null },
      { op: "remove-section", title: "Sea", id: "at-sea" },
      { op: "remove-section", title: "Ice", id: "ice" },
      { op: "remove-block", title: "Hello", id: "hello" },
    ];
    writePage(ANT, { base: stamp(), edits }, RECORD);
    expect(readFileSync(file, "utf8")).toBe(`# The Antarctica trip.
title: Silence at the Bottom of the World
summary: Kayaking with penguins.
date: 2024-12-23
until: 2025-01-03
tags: [photo]
facts:
  region: Polar # the album's own key
  place: The Antarctic Peninsula
  camera: Canon EOS R8
  editor: Adobe Lightroom
`);
  });

  test("a key the page hadn't goes to its place among the others", () => {
    writeFileSync(file, BARE);
    writePage(
      ANT,
      { base: stamp(), edits: [{ op: "top", title: "Covers", covers: [2, 1] }] },
      RECORD,
    );
    const text = readFileSync(file, "utf8");
    expect(text).toMatch(/covers:\s*\[\s*2,\s*1\s*\]/);
    expect(text.indexOf("covers")).toBeLessThan(text.indexOf("facts:"));
  });

  test("a page with no sections or blocks gets its first ones", () => {
    writeFileSync(file, BARE);
    writePage(
      ANT,
      {
        base: stamp(),
        edits: [
          { op: "add-section", title: "Ice", section: { id: "ice", rule: { what: ["Ice"] } } },
          {
            op: "add-block",
            title: "Hello",
            block: { id: "hi", type: "text", text: "Hi.", at: { start: "ice" } },
          },
        ],
      },
      RECORD,
    );
    expect(readFileSync(file, "utf8")).toBe(`${BARE}body:
  - section:
    id: ice
    what: [Ice]
  - text: Hi.
    id: hi
`);
  });

  test("refused: a file changed since, an edit that no longer fits, a page that fails a check", () => {
    const base = stamp();
    const edits: PageEdit[] = [{ op: "intro", title: "Intro", text: "New." }];
    // The title, a cover or a comment changed by hand leave the edits fresh; the layout doesn't.
    writeFileSync(
      file,
      `${HAND.replace("title: Silence", "title: Quiet").replace("covers: [3, 1]", "covers: [1]")}# mine\n`,
    );
    expect(stamp()).toBe(base);
    writeFileSync(file, HAND.replace("note: Hello.", "note: Hello there."));
    expect(() => writePage(ANT, { base, edits }, RECORD)).toThrow(
      `src/content/${ANT}/page.yaml changed since these page edits were made`,
    );
    expect(() =>
      planPage(
        ANT,
        { base: stamp(), edits: [{ op: "remove-block", title: "Gone", id: "x" }] },
        RECORD,
      ),
    ).toThrow('Gone: the page has no "x" now');
    expect(() =>
      planPage(
        ANT,
        { base: stamp(), edits: [{ op: "top", title: "Covers", covers: [9] }] },
        RECORD,
      ),
    ).toThrow("top.covers: media.yaml has no item 9");
    expect(() =>
      planPage(
        ANT,
        {
          base: stamp(),
          edits: [
            {
              op: "add-section",
              title: "No rule",
              section: { id: "bare", title: "Bare" },
            },
          ],
        },
        undefined,
      ),
    ).toThrow("needs each section's rule");
    writeFileSync(file, "title: [unclosed\n");
    expect(() => planPage(ANT, { base: "x", edits }, RECORD)).toThrow(
      `src/content/${ANT}/page.yaml:`,
    );
    expect(() => planPage("professional/speaking/a", { base: "x", edits }, RECORD)).toThrow(
      "professional/speaking/a changed since",
    );
    // A kind whose page has no intro writes its words as text rows.
    const POST = "blog/posts/2022-state-of-competitive-ml-the-downfall-of-tensorflow";
    const post = readPage(POST);
    expect(post.problems).toEqual([]);
    expect(() =>
      planPage(
        POST,
        { base: post.stamp, edits: [{ op: "intro", title: "Intro", text: "Hi." }] },
        undefined,
      ),
    ).toThrow("intro: a post page has no intro; its words are text rows");
  });
});

describe("a client gallery's page", { tags: ["smoke"] }, () => {
  const LEE = "studio/clients/lee";

  test("its sections and blocks change in place, comments and all", () => {
    const folder = join(site, "Lee party");
    mkdirSync(folder);
    const yaml = join(folder, "gallery.yaml");
    writeFileSync(
      yaml,
      "sections:\n  # The cake.\n  - id: cake\n    rule: {scene: [Cake]}\nblocks:\n  - id: hi\n    type: note\n    text: Hi.\n    at: {after: p1} # first\n",
    );
    const edit = (edits: PageEdit[]) =>
      writePage(LEE, { base: readPage(LEE, folder).stamp, edits }, undefined, folder);
    edit([
      { op: "top", title: "Top", layout: "behind", covers: ["p1"] },
      { op: "block", title: "Later", id: "hi", set: { at: { after: "p2" } } },
      {
        op: "add-section",
        title: "Dance",
        section: { id: "dance", rule: { scene: ["Dance"] } },
      },
    ]);
    expect(readFileSync(yaml, "utf8")).toBe(
      "sections:\n  # The cake.\n  - id: cake\n    rule: {scene: [Cake]}\n  - id: dance\n    rule:\n      scene: [Dance]\nblocks:\n  - id: hi\n    type: note\n    text: Hi.\n    at: {after: p2} # first\ntop:\n  layout: behind\n  covers: [p1]\n",
    );
    edit([
      { op: "remove-section", title: "Cake", id: "cake" },
      { op: "remove-section", title: "Dance", id: "dance" },
    ]);
    expect(readFileSync(yaml, "utf8")).not.toContain("sections");
  });

  test("lives in its folder's gallery.yaml, which an edit makes when it has none", () => {
    const folder = join(site, "Lee party");
    mkdirSync(folder);
    expect(readPage(LEE)).toMatchObject({ kind: "none" });
    const none = readPage(LEE, folder);
    expect(none).toMatchObject({ kind: "page", head: { title: "Lee party" }, problems: [] });
    writePage(
      LEE,
      { base: none.stamp, edits: [{ op: "intro", title: "Welcome", text: "Welcome!" }] },
      undefined,
      folder,
    );
    const yaml = join(folder, "gallery.yaml");
    expect(readFileSync(yaml, "utf8")).toBe("intro: Welcome!\n");
    writeFileSync(yaml, "title: Lee turns 30 # the party\ndate: 2026-06-14\nintro: Welcome!\n");
    const read = readPage(LEE, folder);
    expect(read).toMatchObject({
      head: { title: "Lee turns 30", date: "2026-06-14" },
      layout: { intro: "Welcome!", flow: "time", sections: [], blocks: [] },
    });
    writePage(
      LEE,
      {
        base: read.stamp,
        edits: [
          {
            op: "add-block",
            title: "Note",
            block: { id: "hi", type: "note", text: "Hi.", at: { after: "p1" } },
          },
        ],
      },
      undefined,
      folder,
    );
    expect(readFileSync(yaml, "utf8")).toBe(
      "title: Lee turns 30 # the party\ndate: 2026-06-14\nintro: Welcome!\nblocks:\n  - id: hi\n    type: note\n    at: {after: p1}\n    text: Hi.\n",
    );
    // Its photos are checked when the gallery's Sync plans them; its own shape here.
    expect(() =>
      planPage(
        LEE,
        {
          base: readPage(LEE, folder).stamp,
          edits: [{ op: "top", title: "Film", layout: "nope" as never }],
        },
        undefined,
        folder,
      ),
    ).toThrow(/gallery\.yaml: top\.layout/);
    writeFileSync(yaml, "title: [unclosed\n");
    expect(readPage(LEE, folder).problems[0]).toMatch(/./);
    writeFileSync(yaml, "intro: 3\n");
    expect(readPage(LEE, folder)).toMatchObject({
      head: { title: "Lee party" },
      problems: [expect.stringMatching(/^intro:/)],
    });
  });
});
