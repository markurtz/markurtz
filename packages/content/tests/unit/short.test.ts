// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The short form: page.yaml as written, read into the model, and the model written back.
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { anyPageSchema, pageSchema, type Block, type Section } from "../../src/schema";
import {
  headingId,
  problemsOf,
  readPage,
  rowWord,
  safeId,
  writePage,
  type ModelPage,
  type PageShape,
} from "../../src/short";

const time: PageShape = { flow: "time", intro: true };
const written: PageShape = { flow: "written", intro: false };
const story: PageShape = { flow: "written", intro: true };

/** The album of the format's own example, as page.yaml writes it. */
const ALBUM = {
  title: "Silence at the Bottom of the World",
  summary: "Kayaking with penguins…",
  date: "2024-12-23",
  until: "2025-01-03",
  priority: 3,
  tags: ["photo", "travel"],
  facts: { region: "Polar", place: "The Antarctic Peninsula", camera: "Canon EOS R8" },
  covers: [1, 14],
  body: [
    { text: "Ending 2024 in Antarctica was…" },
    { section: "The Drake Passage", from: "2024-12-24", to: "2024-12-25" },
    { text: "Forty-foot swells the first night.", after: 6 },
    { section: "Neko Harbour", places: ["Neko Harbour"] },
  ],
};

/** A page read, and its problems as `path: message`. */
const issues = (raw: unknown, shape: PageShape = written): string[] =>
  readPage(raw, shape).issues.map((i) => `${i.path.join(".")}: ${i.message}`);

/** A page of one section and one text row, with what the row adds. */
const oneRow = (row: Record<string, unknown>) => ({
  body: [
    { section: "A", from: "2024-12-24" },
    { text: "Hi", ...row },
  ],
});

describe("readPage", { tags: ["smoke"] }, () => {
  test("the format's album reads as the model: own keys beside the shared ones, then its layout", () => {
    const { page, issues: found } = readPage(ALBUM, time);
    expect(found).toEqual([]);
    expect(page).toEqual({
      title: ALBUM.title,
      summary: ALBUM.summary,
      date: "2024-12-23",
      until: "2025-01-03",
      priority: 3,
      tags: ["photo", "travel"],
      region: "Polar",
      place: "The Antarctic Peninsula",
      camera: "Canon EOS R8",
      top: { covers: [1, 14] },
      flow: "time",
      intro: "Ending 2024 in Antarctica was…",
      sections: [
        {
          id: "the-drake-passage",
          title: "The Drake Passage",
          rule: { from: "2024-12-24", to: "2024-12-25" },
        },
        { id: "neko-harbour", title: "Neko Harbour", rule: { places: ["Neko Harbour"] } },
      ],
      blocks: [
        {
          id: "the-drake-passage-b1",
          type: "text",
          text: "Forty-foot swells the first night.",
          at: { after: 6 },
        },
      ],
    });
    const schema = pageSchema({ region: z.string(), place: z.string(), camera: z.string() });
    expect(schema.safeParse(page).success).toBe(true);
  });

  test("a written page's rows sit in order: before any section they lead it, after one they end it", () => {
    const { page } = readPage(
      {
        title: "A post",
        body: [
          { text: "First." },
          { section: "Part one" },
          { text: "Inside." },
          { note: "A tip.", width: 2 },
          { media: [1, 2], caption: "Two." },
          { section: "Part one" },
          { section: "Lead" },
        ],
      },
      written,
    );
    const { sections, blocks } = page as { sections: Section[]; blocks: Block[] };
    // A part's and the lead's names are the layout's own, so those headings take a word more.
    expect(sections.map((s) => s.id)).toEqual([
      "section-part-one",
      "section-part-one-1",
      "section-lead",
    ]);
    expect(blocks).toEqual([
      { id: "words-b1", type: "text", text: "First." },
      { id: "section-part-one-b1", type: "text", text: "Inside.", at: { end: "section-part-one" } },
      {
        id: "section-part-one-b2",
        type: "note",
        text: "A tip.",
        width: 2,
        at: { end: "section-part-one" },
      },
      {
        id: "section-part-one-b3",
        type: "media",
        items: [1, 2],
        caption: "Two.",
        at: { end: "section-part-one" },
      },
    ]);
    // The page has no date, and the schema says so where it is.
    const refused = anyPageSchema.safeParse(page);
    expect(refused.error?.issues.map((i) => `${i.path.join(".")}: ${i.message}`)).toEqual([
      expect.stringMatching(/^date: /),
    ]);
  });

  test("a page laid out by time puts a row under a section at its start, or its end when asked", () => {
    const { page } = readPage(
      {
        body: [
          { section: "Day one", from: "2024-12-24" },
          { text: "Top." },
          { place: "nearby", look: "map-card", end: true },
          { note: "At nine.", time: "2024-12-24T09:00" },
        ],
      },
      time,
    );
    expect((page as { blocks: Block[] }).blocks).toEqual([
      { id: "day-one-b1", type: "text", text: "Top.", at: { start: "day-one" } },
      {
        id: "day-one-b2",
        type: "place",
        places: "nearby",
        look: "map-card",
        at: { end: "day-one" },
      },
      { id: "day-one-b3", type: "note", text: "At nine.", at: { time: "2024-12-24T09:00" } },
    ]);
  });

  test("a leading text row is the intro only where the kind has one, and only when plain", () => {
    expect(readPage({ body: [{ text: "Hi." }] }, story).page).toMatchObject({
      intro: "Hi.",
      blocks: [],
    });
    expect(readPage({ body: [{ text: "Hi." }] }, written).page).not.toHaveProperty("intro");
    expect(readPage({ body: [{ text: "Hi.", width: 2 }] }, story).page).not.toHaveProperty("intro");
    expect(readPage({ body: [{ text: "Hi.", id: "hi" }] }, story).page).toMatchObject({
      blocks: [{ id: "hi", type: "text", text: "Hi." }],
    });
  });

  test("cards, gear and cook rows read as their blocks", () => {
    const { page, issues: found } = readPage(
      {
        title: "Home",
        top: "plain",
        body: [
          { cards: ["/professional", { "/studio": "Photos and films." }], more: "[More](/studio)" },
          {
            cards: "software",
            filters: ["lang", "status"],
            where: { status: "Active" },
            limit: 12,
          },
          {
            gear: "Cameras",
            summary: "Canon bodies.",
            groups: {
              "Canon bodies": ["EOS R8 Mark II"],
              "Carry and store": [
                { Memory: "SanDisk SD." },
                { "Adobe Lightroom": { exif: ["Adobe Photoshop Lightroom"] } },
                { Bare: null },
              ],
            },
            past: ["EOS R8", { GoPro: "My first." }],
            hidden: true,
          },
          { cook: "recipe" },
        ],
      },
      written,
    );
    expect(found).toEqual([]);
    expect(page["top"]).toEqual({ layout: "plain" });
    expect((page as { blocks: Block[] }).blocks).toEqual([
      {
        id: "words-b1",
        type: "cards",
        pick: [{ path: "/professional" }, { path: "/studio", text: "Photos and films." }],
        more: "[More](/studio)",
      },
      {
        id: "words-b2",
        type: "cards",
        from: "software",
        filters: ["lang", "status"],
        where: { status: "Active" },
        limit: 12,
      },
      {
        id: "words-b3",
        type: "gear",
        name: "Cameras",
        summary: "Canon bodies.",
        hidden: true,
        groups: [
          { name: "Canon bodies", items: [{ name: "EOS R8 Mark II" }] },
          {
            name: "Carry and store",
            items: [
              { name: "Memory", why: "SanDisk SD." },
              { name: "Adobe Lightroom", exif: ["Adobe Photoshop Lightroom"] },
              { name: "Bare" },
            ],
          },
        ],
        past: [{ name: "EOS R8" }, { name: "GoPro", why: "My first." }],
      },
      { id: "words-b4", type: "cook", file: "recipe" },
    ]);
    expect(anyPageSchema.safeParse({ ...page, date: "2024" }).success).toBe(true);
  });

  test("a section with no title keeps its own id, or takes one", () => {
    const { page } = readPage({ body: [{ section: null, id: "quiet" }, { section: "" }] }, written);
    expect((page as { sections: Section[] }).sections).toEqual([
      { id: "quiet" },
      { id: "section" },
    ]);
  });

  test("keys and rows the format doesn't know are named where they are", () => {
    expect(issues("just words")).toEqual([": a page is a list of keys, such as title"]);
    expect(
      issues({
        title: "T",
        course: "main",
        facts: { title: "again", body: [] },
        body: [
          "words",
          {},
          { text: "a", note: "b" },
          { text: "a", caption: "c" },
          { section: "S", width: 2 },
        ],
      }),
    ).toEqual([
      `course: "course" is not a page key: a kind's own keys go under facts`,
      `facts.title: "title" is a page key, not a fact: write it beside title`,
      `facts.body: "body" is a page key, not a fact: write it beside title`,
      "body.0: a row is a word and its content, such as - text: …",
      "body.1: a row starts with one of: section, text, note, media, place, cards, gear, cook",
      "body.2: a row has one word, not text and note",
      "body.3.caption: a text row takes id, width, after, before, time, end, not caption",
      "body.4.width: a section row takes id, from, to, places, who, what, scene, camera, kind, items, look, not width",
    ]);
    expect(issues({ facts: [1], body: { text: "x" } })).toEqual([
      "facts: facts is a list of the kind's own keys",
      "body: body is a list of rows, such as - text: …",
    ]);
  });

  test("a gear row's odd shapes are left for the schema to name", () => {
    const { page } = readPage(
      {
        body: [
          { gear: "G", summary: "S", groups: ["x"], past: "y" },
          { gear: "H", groups: { A: "z" }, past: [3, { a: 1, b: 2 }, { c: 4 }] },
        ],
      },
      written,
    );
    const [g, h] = (page as { blocks: Record<string, unknown>[] }).blocks;
    expect(g).toMatchObject({ groups: ["x"], past: "y" });
    expect(h).toMatchObject({
      groups: [{ name: "A", items: "z" }],
      past: [3, { a: 1, b: 2 }, { c: 4 }],
    });
    const { page: odd } = readPage({ body: [{ cards: [3, { a: 1, b: 2 }] }] }, written);
    expect((odd as { blocks: Record<string, unknown>[] }).blocks[0]).toMatchObject({
      pick: [3, { a: 1, b: 2 }],
    });
  });

  test("the schema's paths point into page.yaml", () => {
    const schema = pageSchema({ region: z.string() });
    const raw = {
      title: "T",
      date: "2024",
      covers: [1, 1],
      top: "sideways",
      body: [
        { text: "Intro." },
        { section: "S", from: "2024-13-01" },
        { text: "", after: "x" },
        { place: [{ name: "Nowhere" }], look: "map-card" },
        { gear: "G", summary: "S", groups: { Bodies: [{ name: "" }] } },
        { note: 3 },
        { cards: "x", limit: 0 },
        { media: "x" },
      ],
    };
    const read = readPage(raw, time);
    const result = schema.safeParse(read.page);
    expect(result.success).toBe(false);
    const where = result.success
      ? []
      : result.error.issues.map((i) => read.where(i.path).join("."));
    expect(where).toEqual(
      expect.arrayContaining([
        "facts.region",
        "top",
        "body.1.from",
        "body.2.text",
        "body.4.groups.Bodies.0.name",
        "body.6.limit",
        "body.5.note",
        "body.7.media",
      ]),
    );
    expect(read.where(["intro"])).toEqual(["body", 0, "text"]);
    expect(read.where(["blocks", 0])).toEqual(["body", 2]);
    expect(read.where(["sections", 0])).toEqual(["body", 1]);
    expect(read.where(["sections", 0, "title"])).toEqual(["body", 1, "section"]);
    expect(read.where(["sections", 0, "id"])).toEqual(["body", 1, "id"]);
    expect(read.where(["blocks", 0, "type"])).toEqual(["body", 2, "text"]);
    expect(read.where(["blocks", 0, "at"])).toEqual(["body", 2, "after"]);
    expect(read.where(["blocks", 4, "pick"])).toEqual(["body", 6, "cards"]);
    expect(read.where(["blocks", 9, "x"])).toEqual(["body", 9, "x"]);
    expect(read.where(["sections", 9])).toEqual(["body", 9]);
    expect(read.where(["top", "covers", 1])).toEqual(["covers", 1]);
    expect(read.where(["date"])).toEqual(["date"]);
    expect(read.where([])).toEqual([]);
  });

  test("a block's at under a section is named as the section it sits in", () => {
    const read = readPage({ body: [{ section: "S" }, { text: "x" }] }, written);
    expect(read.where(["blocks", 0, "at"])).toEqual(["body", 1, "section"]);
    expect(read.where(["blocks", 0, "type"])).toEqual(["body", 1, "text"]);
    const odd = readPage({ body: [{ note: "x" }, { cook: "guide" }] }, written);
    expect(odd.where(["blocks", 0, "text"])).toEqual(["body", 0, "note"]);
    expect(odd.where(["blocks", 1, "file"])).toEqual(["body", 1, "cook"]);
    expect(odd.where(["blocks", 1, "at"])).toEqual(["body", 1, "section"]);
  });
});

describe("headingId", { tags: ["smoke"] }, () => {
  test("a heading's id is its words in lower case joined by hyphens", () => {
    expect(headingId("The Drake Passage!")).toBe("the-drake-passage");
    expect(headingId("  Día 3 -- Ushuaia ")).toBe("dia-3-ushuaia");
    expect(headingId("Jökulsárlón")).toBe("jokulsarlon");
    expect(headingId("東京")).toBe("section");
    expect(headingId("???")).toBe("section");
  });
});

describe("writePage", { tags: ["smoke"] }, () => {
  const own = ["region", "place", "camera"];

  test("the album reads and writes back as written", () => {
    const { page } = readPage(ALBUM, time);
    expect(writePage(page as ModelPage, time, own)).toEqual(ALBUM);
  });

  test("a section's look and a hidden Everything else read and write back as written", () => {
    const shown = {
      title: "T",
      date: "2024",
      body: [{ section: "Kayaks", scene: ["Kayak"], items: [3], look: "row" }],
      rest: "hidden",
    };
    const { page, issues: none } = readPage(shown, time);
    expect(none).toEqual([]);
    expect(page["rest"]).toBe("hidden");
    expect(page["sections"]).toEqual([
      { id: "kayaks", title: "Kayaks", rule: { scene: ["Kayak"], items: [3] }, look: "row" },
    ]);
    expect(Object.keys(writePage(page as ModelPage, time, []))).toEqual([
      "title",
      "date",
      "body",
      "rest",
    ]);
    expect(writePage(page as ModelPage, time, [])).toEqual(shown);
    expect(readPage({ ...shown, rest: "gone" }, time).where(["rest"])).toEqual(["rest"]);
  });

  test("ids the reader wouldn't make are written, and only those", () => {
    const page: ModelPage = {
      title: "T",
      flow: "written",
      sections: [{ id: "s", title: "Same" }, { id: "plain-words" }],
      blocks: [
        { id: "lead", type: "text", text: "First." },
        { id: "words-b2", type: "note", text: "Second." },
        { id: "s-b1", type: "media", items: [1], at: { start: "s" } },
        { id: "mine", type: "text", text: "End.", at: { end: "s" } },
        { id: "plain-words-b1", type: "cook", file: "guide", width: 2, at: { end: "plain-words" } },
      ],
    };
    const out = writePage(page, written, []);
    expect(out).toEqual({
      title: "T",
      body: [
        { text: "First.", id: "lead" },
        { note: "Second." },
        { section: "Same", id: "s" },
        { media: [1] },
        { text: "End.", id: "mine" },
        { section: null, id: "plain-words" },
        { cook: "guide", width: 2 },
      ],
    });
    // A block's id of the reader's own pattern is its place: it follows the row, never written.
    const back = readPage(out, written).page as ModelPage;
    expect(back.blocks.map((b) => b.id)).toEqual([
      "lead",
      "words-b1",
      "s-b1",
      "mine",
      "plain-words-b1",
    ]);
  });

  test("a time page writes picture-tied rows first and a section's end rows with end", () => {
    const page: ModelPage = {
      flow: "time",
      top: { layout: "side" },
      sections: [{ id: "day-one", title: "Day one", text: "Words.", rule: { from: "2024-12-24" } }],
      blocks: [
        { id: "x", type: "note", text: "Before.", at: { before: 2 } },
        { id: "y", type: "text", text: "Timed.", at: { time: "2024-12-24T09:00" } },
        { id: "day-one-b1", type: "place", places: "nearby", look: "line", at: { end: "day-one" } },
      ],
    };
    expect(writePage(page, time, [])).toEqual({
      top: "side",
      body: [
        { note: "Before.", before: 2, id: "x" },
        { text: "Timed.", time: "2024-12-24T09:00", id: "y" },
        { section: "Day one", from: "2024-12-24" },
        { text: "Words." },
        { place: "nearby", end: true },
      ],
    });
  });

  test("a plain text row leading a page with an intro but none keeps its id, so it stays a block", () => {
    const page: ModelPage = {
      flow: "written",
      sections: [],
      blocks: [{ id: "words-b1", type: "text", text: "Hi." }],
    };
    const out = writePage(page, story, []);
    expect(out).toEqual({ body: [{ text: "Hi.", id: "words-b1" }] });
    expect(readPage(out, story).page).not.toHaveProperty("intro");
  });

  test("cards and gear write their shortest forms back", () => {
    const raw = {
      title: "Toolkit",
      facts: { updated: "December 2026" },
      body: [
        { cards: ["/a", { "/b": "Bee." }], more: "[More](/a)" },
        { cards: "software", filters: ["lang"], where: { status: "Active" }, limit: 3, width: 2 },
        {
          gear: "Cameras",
          summary: "Bodies.",
          hidden: true,
          groups: {
            Bodies: [
              "R8",
              { Memory: "SD." },
              { Lightroom: { why: "Edits.", exif: ["LR"] } },
              { LR: { exif: ["x"] } },
            ],
          },
          past: ["R6"],
        },
        { media: [1], caption: "One." },
        { place: "page", look: "route-map" },
      ],
    };
    const { page } = readPage(raw, written);
    expect(writePage(page as ModelPage, written, ["updated"])).toEqual(raw);
  });

  test("an intro on a kind with none can't be written", () => {
    const page: ModelPage = { intro: "Hi.", flow: "written", sections: [], blocks: [] };
    expect(() => writePage(page, written, [])).toThrow(/no intro/);
  });
});

/** The ids the reader makes for a body: its sections', then its blocks'. */
const ids = (body: unknown[], shape = written) => {
  const { page } = readPage({ title: "T", body }, shape);
  const { sections, blocks } = page as { sections: Section[]; blocks: Block[] };
  return [...sections.map((s) => s.id), ...blocks.map((b) => b.id)];
};

describe("ids the reader makes", { tags: ["smoke"] }, () => {
  test("never repeat one, never take the layout's own, and always fit the id rule", () => {
    // Two sections titled Day: day-1 is the layout's, so the second takes a word in front.
    expect(ids([{ section: "Day" }, { section: "Day" }])).toEqual(["day", "section-day-1"]);
    // A section titled Words beside the rows leading the page.
    expect(ids([{ text: "Lead." }, { section: "Words" }, { text: "In it." }])).toEqual([
      "words",
      "words-b1",
      "words-b2",
    ]);
    // A section titled like a block's id.
    expect(ids([{ section: "A" }, { text: "One." }, { section: "A b1" }])).toEqual([
      "a",
      "a-b1-1",
      "a-b1",
    ]);
    // An id written by hand is taken before any is made.
    expect(ids([{ text: "One." }, { text: "Two.", id: "words-b1" }])).toEqual([
      "words-b2",
      "words-b1",
    ]);
    expect(ids([{ section: "Jökulsárlón" }])).toEqual(["jokulsarlon"]);
  });
});

describe("writePage keeps order and writes no made-up ids", { tags: ["smoke"] }, () => {
  test("a block put in at a section's start renumbers the rows after it, with no ids written", () => {
    const was = { body: [{ section: "A" }, { text: "one" }, { text: "two" }] };
    const { page } = readPage(was, written);
    const model = page as ModelPage;
    const next: ModelPage = {
      ...model,
      blocks: [{ id: "new", type: "text", text: "zero", at: { end: "a" } }, ...model.blocks],
    };
    expect(writePage(next, written, [], was).body).toEqual([
      { section: "A" },
      { text: "zero", id: "new" },
      { text: "one" },
      { text: "two" },
    ]);
  });

  test("a row tied to a picture stays under the section it was written under", () => {
    const was = {
      body: [{ section: "A" }, { section: "B" }, { text: "Swells.", after: 3, id: "swells" }],
    };
    const { page } = readPage(was, time);
    expect(writePage(page as ModelPage, time, [], was).body).toEqual(was.body);
    // With nothing to go by, it follows the block before it.
    const loose: ModelPage = {
      flow: "time",
      sections: [{ id: "a", title: "A" }],
      blocks: [
        { id: "a-b1", type: "note", text: "In A.", at: { start: "a" } },
        { id: "x", type: "note", text: "Tied.", at: { after: 2 } },
      ],
    };
    expect(writePage(loose, time, []).body).toEqual([
      { section: "A" },
      { note: "In A." },
      { note: "Tied.", after: 2, id: "x" },
    ]);
  });
});

describe("writePage keeps hand ids", { tags: ["smoke"] }, () => {
  test("a hand id of the reader's own shape is written again", () => {
    const was = { body: [{ section: "Plan" }, { text: "x" }, { text: "y", id: "plan-b2" }] };
    const { page } = readPage(was, written);
    expect(writePage(page as ModelPage, written, [], was).body).toEqual(was.body);
  });

  test("a later row's hand id is reserved first, so earlier rows need none", () => {
    const was = { body: [{ section: "Day" }, { section: "Day" }, { section: "Z", id: "day" }] };
    const { page } = readPage(was, written);
    expect(writePage(page as ModelPage, written, [], was).body).toEqual(was.body);
    // With no old page, a section's id its title wouldn't give is a hand id too.
    expect(writePage(page as ModelPage, written, []).body).toEqual(was.body);
    const kept = { body: [{ section: "Day 1" }, { section: "Day 1" }] };
    const read = readPage(kept, written).page as ModelPage;
    expect(read.sections.map((x) => x.id)).toEqual(["section-day-1", "day-1-1"]);
    expect(writePage(read, written, []).body).toEqual(kept.body);
  });
});

describe("end: true", { tags: ["smoke"] }, () => {
  test("is refused where it would do nothing", () => {
    const messages = (body: unknown[], shape: typeof written) =>
      readPage({ title: "T", body }, shape).issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    expect(messages([{ section: "A" }, { text: "x", end: true }], written)).toEqual([
      "body.1.end: end: true is for a page laid out by time; on this page a row sits where it is written",
    ]);
    expect(messages([{ text: "x", end: true }], time)).toEqual([
      "body.0.end: end: true puts a row after its section's pictures: this row is under no section",
    ]);
    expect(messages([{ section: "A" }, { text: "x", end: true }], time)).toEqual([]);
  });
});

describe("problemsOf", { tags: ["smoke"] }, () => {
  test("names each problem where it is in page.yaml, an unknown fact by its own key", () => {
    const read = readPage({ title: "T", facts: { nope: 1 }, bogus: 2 }, written);
    expect(
      problemsOf(read, [
        { code: "unrecognized_keys", path: [], keys: ["nope"], message: "Unrecognized key" },
        { path: ["title"], message: "too short" },
        { path: [], message: "a project needs a build" },
      ]),
    ).toEqual([
      'bogus: "bogus" is not a page key: a kind\'s own keys go under facts',
      'facts.nope: "nope" is not one of its keys',
      "title: too short",
      "the file: a project needs a build",
    ]);
  });
});

describe("keys under facts", { tags: ["sanity"] }, () => {
  test("a shared key under facts is refused even when the page doesn't write it beside title", () => {
    const { page, issues: found } = readPage(
      { title: "Home", facts: { draft: true, summary: "s", top: "plain" } },
      written,
    );
    expect(found.map((i) => `${i.path.join(".")}: ${i.message}`)).toEqual([
      'facts.draft: "draft" is a page key, not a fact: write it beside title',
      'facts.summary: "summary" is a page key, not a fact: write it beside title',
      'facts.top: "top" is a page key, not a fact: write it beside title',
    ]);
    expect(page).not.toHaveProperty("draft");
    expect(page).not.toHaveProperty("summary");
  });

  test("a key the reader makes from the body is refused under facts, not lifted or replaced", () => {
    const { page, issues: found } = readPage(
      { title: "Home", facts: { intro: "sneaky", flow: "time", sections: "junk", blocks: 123 } },
      written,
    );
    expect(found.map((i) => i.path.join("."))).toEqual([
      "facts.intro",
      "facts.flow",
      "facts.sections",
      "facts.blocks",
    ]);
    expect(found[0]?.message).toBe('"intro" is made from the body, not a fact: leave it out');
    expect(page).not.toHaveProperty("intro");
    expect(page).toMatchObject({ flow: "written", sections: [], blocks: [] });
  });
});

describe("where a row sits", { tags: ["sanity"] }, () => {
  test("a row with two places is told, and keeps the first", () => {
    const read = readPage(
      {
        body: [
          { section: "A", from: "2024-12-24" },
          { text: "Hi", after: 1, before: 2 },
        ],
      },
      time,
    );
    expect(read.issues).toEqual([
      { path: ["body", 1, "before"], message: "a row sits in one place: it has after and before" },
    ]);
    expect((read.page["blocks"] as Block[])[0]?.at).toEqual({ after: 1 });
  });

  test("end takes true alone, and counts as a place", () => {
    expect(readPage(oneRow({ end: "no" }), time).issues).toEqual([
      {
        path: ["body", 1, "end"],
        message: "end takes true alone: leave it out for a row that leads its section",
      },
    ]);
    expect(readPage(oneRow({ end: false }), time).issues).toHaveLength(1);
    expect(readPage(oneRow({ end: true }), time).issues).toEqual([]);
    expect(readPage(oneRow({ end: true, time: "2024-12-24T10:00" }), time).issues).toEqual([
      { path: ["body", 1, "end"], message: "a row sits in one place: it has time and end" },
    ]);
  });
});

describe("a page written over the page it was", { tags: ["sanity"] }, () => {
  test("a block tied to a picture under a section that is gone leads the page, with those after it", () => {
    const was = {
      body: [
        { section: "Old", from: "2024-12-24" },
        { text: "Swells.", after: 6, id: "swells" },
      ],
    };
    const page: ModelPage = {
      flow: "time",
      sections: [],
      blocks: [
        { id: "swells", type: "text", text: "Swells.", at: { after: 6 } },
        { id: "b2", type: "text", text: "Another", at: { after: 7 } },
      ],
    };
    expect(writePage(page, { flow: "time", intro: false }, [], was)).toEqual({
      body: [
        { text: "Swells.", after: 6, id: "swells" },
        { text: "Another", after: 7, id: "b2" },
      ],
    });
  });

  test("a block stays under the section it was written under while the section is still there", () => {
    const was = {
      body: [
        { section: "Kept", from: "2024-12-24" },
        { text: "Swells.", after: 6, id: "swells" },
      ],
    };
    const { page } = readPage(was, { flow: "time", intro: false });
    expect(writePage(page as ModelPage, { flow: "time", intro: false }, [], was)).toEqual(was);
  });
});

describe("the reader's small parts", { tags: ["smoke"] }, () => {
  test("a row's word is the one word among its keys", () => {
    expect(rowWord({ id: "a", note: "n" })).toBe("note");
    expect(rowWord({ id: "a" })).toBeUndefined();
    expect(rowWord({ text: "a", cook: "recipe" })).toBeUndefined();
    expect(rowWord(["text"])).toBeUndefined();
  });

  test("an id the layout keeps for its own rows takes section- in front, as a heading's anchor does", () => {
    expect(["day-1", "lead", "rest", "part-one"].map((id) => safeId(headingId(id)))).toEqual([
      "section-day-1",
      "section-lead",
      "section-rest",
      "section-part-one",
    ]);
    expect(safeId(headingId("What's next"))).toBe("whats-next");
  });

  test("a problem in a block the page doesn't have is placed by its number, without throwing", () => {
    const read = readPage({ body: [] }, written);
    expect(read.where(["blocks", 3, "groups", 0, "name"])).toEqual(["body", 3, "groups", "0"]);
  });
});
