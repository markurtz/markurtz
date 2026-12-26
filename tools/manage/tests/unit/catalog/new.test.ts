// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The catalog's jobs, on a scratch copy of the site's content.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { newItem } from "../../../src/catalog/new.ts";
import { acceptTag, holdUnlisted, listedTags } from "../../../src/catalog/labels.ts";
import {
  allRecords,
  logRun,
  readRecord,
  recordPath,
  runLogFile,
  writeRecord,
} from "../../../src/catalog/records.ts";
import { setItem, switchItem } from "../../../src/catalog/set.ts";
import { mergeTags, renameTag, retireTags } from "../../../src/catalog/tags.ts";
import { followDev } from "../../../src/shared/dev.ts";
import { InputError } from "../../../src/shared/job.ts";
import { picture, scratch, video } from "../../helpers/media.ts";
import { content, imageEntry, listTags, putRecord, siteCopy } from "../../helpers/site.ts";
import { refused, syncNow, tick, tickAll } from "../../helpers/sync.ts";
import { allItems } from "../../../src/catalog/items.ts";
import { planSync } from "../../../src/sync/send.ts";
import { readTicked } from "../../../src/sync/ticked.ts";

let site = "";

const record = (path: string) =>
  parse(readFileSync(join(site, "src/content", path, "media.yaml"), "utf8")) as Record<
    string,
    unknown
  > & { files: Record<string, unknown>[]; runs: Record<string, unknown>[] };

const ANT = "studio/albums/antarctica";

/** An album record with three pictures and a film. */
const antarctica = (extra: Record<string, unknown> = {}) =>
  putRecord(site, ANT, {
    kind: "album",
    next: 5,
    files: [
      imageEntry(1, {
        taken: "2024-12-24T10:05:00-03:00",
        place: { town: "Ushuaia", country: "Argentina" },
        tags: { what: ["penguin"], scene: ["Wildlife"] },
        release: "unlimited",
      }),
      imageEntry(2, {
        taken: "2024-12-23T10:05:00-03:00",
        tags: { what: ["penguins"] },
        release: "unlimited",
      }),
      imageEntry(3, { tags: { who: ["Mark Kurtz"] }, release: "unlimited" }),
      {
        ...imageEntry(4),
        kind: "video",
        name: "film.mp4",
        fingerprint: "b".repeat(64),
        version: "0123abce",
        widths: undefined,
        copies: [1080],
        duration: "0:12",
      },
    ],
    runs: [{ at: "2026-12-01T10:00:00Z", command: "Site manager: sync", counts: { new: 4 } }],
    ...extra,
  });

/** The message an input error carries, or a failure when the call didn't throw one. */
const refusal = (call: () => unknown): string => {
  try {
    call();
  } catch (error) {
    expect(error).toBeInstanceOf(InputError);
    return (error as Error).message;
  }
  throw new Error("expected an input error");
};

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("catalog records", { tags: ["smoke"] }, () => {
  test("a broken record is named", () => {
    putRecord(site, ANT, { kind: "album", files: [{ n: 1 }] });
    expect(() => allRecords()).toThrow(
      `src/content/${ANT}/media.yaml is not a valid record: files.0`,
    );
  });
});

describe("catalog new", { tags: ["sanity"] }, () => {
  test("makes an album from a folder, after a preview", { timeout: 30_000 }, async () => {
    const d = join(scratch(), "2025-08 Burning Man - edits");
    mkdirSync(d);
    await picture(d, "b.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:08:31 10:00:00",
      "XMP-photoshop:City": "Gerlach",
      "XMP-photoshop:Country": "United States",
      "XMP-iptcCore:CountryCode": "US",
      "XMP-lr:HierarchicalSubject": ["What|dust", "Scene|art"],
      "IFD0:Model": "Canon EOS R8",
    });
    await picture(d, "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:09:07 10:00:00",
      "XMP-photoshop:City": "Reno",
      "XMP-photoshop:Country": "United States",
      "XMP-lr:HierarchicalSubject": ["What|dust"],
    });
    video(d, "c.mp4");
    const preview = await newItem({ kind: "album", from: d }, { dryRun: true });
    expect(preview).toMatchObject({
      path: "studio/albums/burning-man",
      made: false,
      facts: {
        title: "Burning Man",
        place: "Gerlach and Reno, United States",
        date: "2025-08-31",
        until: "2025-09-07",
        tags: ["photo", "video"],
      },
      folder: { cover: expect.stringContaining("b.jpg") },
    });
    expect(existsSync(preview.record)).toBe(false);
    const made = await newItem({ kind: "album", from: d }, { by: "test" });
    expect(made.made).toBe(true);
    const page = content(site, "studio/albums/burning-man/page.yaml");
    expect(parse(page)).toMatchObject({
      title: "Burning Man",
      summary: "[confirm moment]",
      date: "2025-08-31",
      until: "2025-09-07",
      facts: { region: "Americas" },
      body: [{ text: "[confirm story]" }],
    });
    // Quoted, so the site reads a day as text.
    expect(page).toContain('date: "2025-08-31"');
    expect(record("studio/albums/burning-man")).toMatchObject({
      kind: "album",
      files: [],
      runs: [{ command: "test", notes: ["made"] }],
    });
    await expect(newItem({ kind: "album", from: d })).rejects.toThrow("has a record already");
  });

  test("makes a draft project, and records for items written by hand", async () => {
    const dry = await newItem(
      { kind: "project", name: "desk", title: "Desk", tags: ["furniture"], type: "woodworking" },
      { dryRun: true },
    );
    expect(dry).toMatchObject({
      made: false,
      facts: { title: "Desk", tags: ["furniture"], type: "woodworking" },
    });
    const made = await newItem({
      kind: "project",
      name: "lab/projects/desk",
      title: "Desk",
      type: "woodworking",
      draft: true,
    });
    expect(made).toMatchObject({ path: "lab/projects/desk", draft: true, made: true });
    const desk = content(site, "lab/projects/desk/page.yaml");
    expect(desk).toMatch(/^title: Desk\nsummary: "\[confirm desc\]"\ndate: \d{4}\n/);
    expect(desk).toContain('body:\n  - text: "[confirm what I built and how]"');
    expect(desk).not.toMatch(/^order:/m);
    // The site sorts projects by type: a new one has one the site's labels allow.
    expect(desk).toMatch(/^facts:\n(?: .*\n)*  type: woodworking$/m);
    expect(record("lab/projects/desk")).toMatchObject({
      draft: true,
      runs: [{ command: "Site manager: new", notes: ["made as a draft"] }],
    });
    expect((await newItem({ kind: "recipe", name: "chili" })).made).toBe(true);
    expect(record("lab/recipes/chili")).toMatchObject({ kind: "recipe" });
    await expect(newItem({ kind: "recipe", name: "nope" })).rejects.toThrow(
      "lab/recipes/nope has no recipe yet: write",
    );
    await expect(newItem({ kind: "post", name: "nope" })).rejects.toThrow(
      "its folder in blog/posts/ (<yyyy-mm>-nope/page.yaml)",
    );
  });

  test("an experiment written by hand takes pictures: its record is made, and a sync sends them", async () => {
    const path = "lab/experiments/cold-brew";
    await expect(newItem({ kind: "experiment", name: "cold-brew" })).rejects.toThrow(
      `${path} has no experiment yet: write`,
    );
    mkdirSync(join(site, "src/content", path), { recursive: true });
    writeFileSync(
      join(site, "src/content", path, "page.yaml"),
      "title: Cold brew\ndate: 2025-06-01\nfacts:\n  status: Running\n  question: How long?\n  setup: Steeped.\n",
    );
    expect(await newItem({ kind: "experiment", name: "cold-brew" })).toMatchObject({
      path,
      made: true,
    });
    expect(record(path)).toMatchObject({ kind: "experiment", files: [] });
    // It lists among the site's items, by its own file.
    expect(allItems().find((i) => i.item.path === path)).toMatchObject({
      item: { kind: "experiment", slug: "cold-brew" },
    });
    const d = join(scratch(), "Cold brew");
    mkdirSync(d);
    await picture(d, "jar.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:06:01 09:00:00",
      "ExifIFD:OffsetTimeOriginal": "-05:00",
      "XMP-iptcCore:AltTextAccessibility": "A jar of coffee steeping.",
    });
    tickAll(path, d);
    await syncNow([d], { to: path });
    expect(record(path).files).toMatchObject([
      { kind: "image", n: 1, alt: "A jar of coffee steeping." },
    ]);
    // A film too, and nothing else: an experiment takes pictures and films only.
    writeFileSync(join(d, "notes.pdf"), "%PDF-1.4");
    tickAll(path, d);
    const more = await planSync([d], { to: path });
    expect(more.items.map((i) => ("kept" in i ? i.kept.join("\n") : ""))).toEqual([
      expect.stringContaining("notes.pdf"),
    ]);
    expect(record(path).files).toHaveLength(1);
  });

  test("refuses what it can't make", async () => {
    const cases: [Parameters<typeof newItem>[0], string][] = [
      [{ kind: "gallery" }, "the kinds an item can be made as are album, project"],
      [{ kind: "home" }, "the kinds an item can be made as"],
      [{ kind: "album", name: "lab/projects/desk" }, "is a project's page path, not an album's"],
      [{ kind: "album", name: "Not A Slug" }, "is not a short name"],
      [{ kind: "project" }, "name the item, or give a folder"],
      [{ kind: "album", name: "x" }, "a new album needs the folder its files are in"],
      [{ kind: "talk", name: "ai-reality-check", tags: ["x"] }, "tags are given for projects"],
      [{ kind: "project", name: "x", tags: ["nope"] }, 'unknown project tag "nope"'],
      [{ kind: "project", name: "x" }, "a new project needs its type: woodworking, "],
      [{ kind: "project", name: "x", type: "knitting" }, '"knitting" isn\'t a project type'],
      [{ kind: "recipe", name: "chili", type: "woodworking" }, "a type is given for projects"],
      [{ kind: "album", from: "/no/such/folder" }, "no such"],
    ];
    await Promise.all(cases.map(([input, message]) => refused(newItem(input), message)));
    const d = scratch();
    await picture(d, "a.jpg");
    await expect(newItem({ kind: "album", name: "x", from: d })).rejects.toThrow(
      "have no capture times",
    );
  });

  test("an album whose page is written already gets its record with no folder", async () => {
    mkdirSync(join(site, "src/content/studio/albums/by-hand"), { recursive: true });
    writeFileSync(
      join(site, "src/content/studio/albums/by-hand/page.yaml"),
      "title: By hand\nsummary: s\ndate: 2025-01-01\ntags: [photo]\nregion: Polar\nplace: p\ncamera: c\n",
    );
    const made = await newItem({ kind: "album", name: "by-hand" });
    expect(made).toMatchObject({ path: "studio/albums/by-hand", made: true });
    expect(record("studio/albums/by-hand")).toMatchObject({ kind: "album", files: [] });
  });

  test(
    "an album whose pictures name no country asks for its region",
    { timeout: 30_000 },
    async () => {
      const d = join(scratch(), "At sea");
      mkdirSync(d);
      await picture(d, "a.jpg", { "ExifIFD:DateTimeOriginal": "2025:08:31 10:00:00" });
      await expect(newItem({ kind: "album", from: d }, { dryRun: true })).rejects.toThrow(
        "a new album needs its region, which its pictures' country doesn't tell: Polar, Europe, Americas, Africa and Middle East and Asia and Oceania",
      );
      await expect(newItem({ kind: "album", from: d, region: "Atlantis" })).rejects.toThrow(
        '"Atlantis" isn\'t a region: Polar, ',
      );
      await expect(
        newItem({ kind: "project", name: "x", type: "woodworking", region: "Polar" }),
      ).rejects.toThrow("a region is given for albums, not a project");
      const made = await newItem({ kind: "album", from: d, region: "Polar" });
      expect(made.facts).toMatchObject({ region: "Polar" });
      // One taken in Japan is filed there without asking.
      const j = join(scratch(), "Kyoto");
      mkdirSync(j);
      await picture(j, "a.jpg", {
        "ExifIFD:DateTimeOriginal": "2025:08:31 10:00:00",
        "XMP-photoshop:City": "Kyoto",
        "XMP-photoshop:Country": "Japan",
        "XMP-iptcCore:CountryCode": "JP",
      });
      expect((await newItem({ kind: "album", from: j }, { dryRun: true })).facts).toMatchObject({
        region: "Asia and Oceania",
      });
    },
  );
});

describe("catalog set", { tags: ["sanity"] }, () => {
  test("changes words, cover, order, captions, alt and tags, and drops an old select rule", () => {
    antarctica({ select: "4+ stars, not private" });
    const r = setItem(ANT, {
      numbers: [1, 2],
      title: "Ice",
      summary: "Penguins.",
      cover: 2,
      order: "list",
      caption: "On the rocks",
      alt: "Two penguins",
      tags: "seal;scene|Wildlife;who|Ana",
    });
    expect(r).toMatchObject({ path: ANT, written: true });
    expect(r.notes).toContain("title: Ice");
    expect(r.notes).toContain("new tags for the site: what|seal, scene|Wildlife, who|Ana");
    const rec = record(ANT);
    expect(rec).not.toHaveProperty("cover");
    expect(rec).toMatchObject({
      order: "list",
      list: [1, 2],
    });
    expect(rec).not.toHaveProperty("select");
    expect(rec.files[0]).toMatchObject({
      caption: "On the rocks",
      alt: "Two penguins",
      tags: { what: ["penguin", "seal"], scene: ["Wildlife"], who: ["Ana"] },
    });
    expect(rec.files[2]).toMatchObject({ alt: "A penguin on a rock" });
    expect(rec.runs[0]).toMatchObject({ command: "Site manager: set" });
    const album = content(site, "studio/albums/antarctica/page.yaml");
    expect(album).toContain("title: Ice");
    expect(album).toContain("summary: Penguins.");
    expect(parse(album)).toMatchObject({ covers: [2] });
    // A new cover takes the first one's place; a slideshow's others stay, and so do comments
    // and a list written on one line.
    setItem(ANT, { cover: 1 });
    expect(parse(content(site, "studio/albums/antarctica/page.yaml"))).toMatchObject({
      covers: [1],
    });
    const pageAt = join(site, "src/content/studio/albums/antarctica/page.yaml");
    writeFileSync(
      pageAt,
      content(site, "studio/albums/antarctica/page.yaml")
        .replace(/^(?:top|covers):.*\n(?: .*\n)*/gm, "")
        .replace(/^facts:/m, "top: side # keep me\ncovers: [2, 3] # the slideshow\nfacts:"),
    );
    setItem(ANT, { cover: 3 });
    const shown = content(site, "studio/albums/antarctica/page.yaml");
    expect(shown).toContain("top: side # keep me\ncovers: [3] # the slideshow\n");
    writeFileSync(pageAt, shown.replace("covers: [3]", "covers: [2, 3]"));
    setItem(ANT, { cover: 1 });
    expect(content(site, "studio/albums/antarctica/page.yaml")).toContain("covers: [1, 3]");
    // A list written down the page keeps each cover's own comment.
    writeFileSync(
      pageAt,
      content(site, "studio/albums/antarctica/page.yaml").replace(
        "covers: [1, 3] # the slideshow",
        "covers:\n  - 1 # the ship\n  - 3 # the iceberg",
      ),
    );
    setItem(ANT, { cover: 2 });
    expect(content(site, "studio/albums/antarctica/page.yaml")).toContain(
      "covers:\n  - 2\n  - 3 # the iceberg\n",
    );
    expect(parse(content(site, "site.yaml"))).toMatchObject({
      labels: { media: { what: ["seal"], who: ["Ana"], scene: ["Wildlife"] } },
    });

    setItem(ANT, { numbers: [3], tags: "who|Bo", tagsMode: "keep", order: "time" });
    expect(record(ANT).files[2]).toMatchObject({ tags: { who: ["Mark Kurtz"] } });
    expect(record(ANT)).not.toHaveProperty("list");
    setItem(ANT, {
      numbers: [3],
      tags: "scene|ice",
      tagsMode: "replace",
      order: "name",
    });
    expect(record(ANT).files[2]).toMatchObject({ tags: { scene: ["ice"] } });
    expect(record(ANT)).toMatchObject({ order: "name" });
    setItem(ANT, { numbers: [3], tags: "", tagsMode: "replace" });
    expect(record(ANT).files[2]).not.toHaveProperty("tags");
  });

  test("a dry run writes nothing", () => {
    antarctica();
    const before = record(ANT);
    expect(setItem(ANT, { title: "Ice", tags: "seal" }, { dryRun: true })).toMatchObject({
      written: false,
    });
    expect(record(ANT)).toEqual(before);
    expect(content(site, "site.yaml")).not.toContain("seal");
  });

  test("renames an item with no files, and refuses one with files", () => {
    putRecord(site, ANT, { kind: "album" });
    tick(ANT, ["/f/a.jpg"]);
    logRun(ANT, { at: "2026-01-01T00:00:00Z", command: "sync" });
    expect(setItem(ANT, { name: "south-pole" })).toMatchObject({
      path: "studio/albums/south-pole",
      notes: [`renamed from ${ANT}`],
    });
    expect(existsSync(join(site, "src/content", ANT))).toBe(false);
    expect(record("studio/albums/south-pole")).toMatchObject({ names: [ANT] });
    // The pictures ticked for it go with it.
    expect(readTicked("studio/albums/south-pole").ticked).toEqual([
      { name: "a.jpg", file: "/f/a.jpg" },
    ]);
    expect(readTicked(ANT).ticked).toEqual([]);
    // Its run log goes with it too, and nothing of the old address stays on this machine.
    expect(existsSync(runLogFile("studio/albums/south-pole"))).toBe(true);
    expect(existsSync(runLogFile(ANT))).toBe(false);
    // The page folder moves whole, its page document with it.
    expect(content(site, "studio/albums/south-pole/page.yaml")).toContain("title: ");
    putRecord(site, "lab/experiments/a", { kind: "experiment" });
    setItem("lab/experiments/a", { name: "b" });
    expect(record("lab/experiments/b")).toMatchObject({ names: ["lab/experiments/a"] });
    // An item with no page folder of its own leaves no empty folder behind.
    expect(existsSync(join(site, "src/content/lab/experiments/a"))).toBe(false);
    putRecord(site, "lab/experiments/c", { kind: "experiment" });
    expect(refusal(() => setItem("lab/experiments/c", { name: "b" }))).toContain(
      "lab/experiments/b has a record already",
    );
    antarctica();
    expect(refusal(() => setItem(ANT, { name: "x" }))).toContain(
      "rename an item before its files go up",
    );
  });

  test("a change that is refused leaves nothing written", async () => {
    const lists = () => content(site, "site.yaml");
    const before = lists();
    // A page folder already under the new name refuses before the title is written.
    putRecord(site, ANT, { kind: "album" });
    const page = content(site, `${ANT}/page.yaml`);
    mkdirSync(join(site, "src/content/studio/albums/taken"));
    expect(refusal(() => setItem(ANT, { name: "taken", title: "Somewhere else" }))).toContain(
      "taken is there already",
    );
    expect(content(site, `${ANT}/page.yaml`)).toBe(page);
    // A bad name refuses the whole change: its new tag isn't learned.
    antarctica();
    expect(
      refusal(() => setItem(ANT, { numbers: [1], tags: "what|Krill", name: "Bad Name" })),
    ).toContain("is not a short name");
    expect(lists()).toBe(before);
    // With Dev on, a tag isn't learned, a title isn't written, the tag lists stay, no page is made.
    const off = followDev(() => true);
    try {
      expect(refusal(() => setItem(ANT, { numbers: [1], tags: "what|Krill" }))).toContain(
        "Dev is on",
      );
      expect(refusal(() => setItem(ANT, { title: "Somewhere else" }))).toContain("Dev is on");
      expect(refusal(() => renameTag("what|penguin", "Penguin"))).toContain("Dev is on");
      await expect(
        newItem({ kind: "project", name: "desk", title: "Desk", type: "woodworking" }),
      ).rejects.toThrow("Dev is on");
    } finally {
      off();
    }
    expect(lists()).toBe(before);
    expect(content(site, `${ANT}/page.yaml`)).toBe(page);
    expect(existsSync(join(site, "src/content/lab/projects/desk"))).toBe(false);
  });

  test("refuses what it can't change", () => {
    antarctica();
    putRecord(site, "lab/recipes/chili", { kind: "recipe" });
    putRecord(site, "lab/experiments/a", { kind: "experiment" });
    putRecord(site, "professional/speaking/d", { kind: "talk", next: 2, files: [imageEntry(1)] });
    const cases: [string, Parameters<typeof setItem>[1], string][] = [
      [ANT, {}, "say what to change"],
      ["professional/speaking/d", { cover: 1 }, "has no page document to hold its cover"],
      ["lab/projects/none", { title: "x" }, "lab/projects/none has no record"],
      [ANT, { numbers: [9], alt: "x" }, "has no file 9: its files are 01 02 03 04"],
      ["lab/experiments/a", { numbers: [1] }, "its files are none yet"],
      [ANT, { cover: 4 }, "the cover is a picture's number, and 4 isn't one"],
      [ANT, { order: "size" }, 'the order is time, name or list, not "size"'],
      [ANT, { order: "list" }, "an order by list takes the numbers"],
      [ANT, { caption: "x" }, "a caption needs the numbers of its files"],
      [ANT, { tagsMode: "swap" }, "tags join as add, keep or replace"],
      [ANT, { tags: "nope|x|" }, ""],
      [ANT, { name: "No Way" }, "is not a short name"],
      ["lab/recipes/chili", { summary: "x" }, "a recipe has no summary"],
      ["lab/experiments/a", { title: "x" }, "has no file of its own to hold its title"],
    ];
    for (const [path, input, message] of cases)
      expect(refusal(() => setItem(path, input))).toContain(message);
  });
});

describe("catalog live and draft", { tags: ["sanity"] }, () => {
  test("switches an item, or some of its files", () => {
    antarctica();
    expect(switchItem(ANT, true, [2, 3]).notes).toEqual(["files 02 03 draft"]);
    expect(record(ANT).files.map((f) => f["draft"])).toEqual([undefined, true, true, undefined]);
    switchItem(ANT, false, [3]);
    expect(record(ANT).files.map((f) => f["draft"])).toEqual([
      undefined,
      true,
      undefined,
      undefined,
    ]);
    switchItem(ANT, true);
    expect(record(ANT)).toMatchObject({ draft: true });
    expect(switchItem(ANT, false, [], { dryRun: true })).toEqual({
      path: ANT,
      notes: ["the item live"],
      written: false,
    });
    expect(record(ANT)).toMatchObject({ draft: true });
    switchItem(ANT, false);
    expect(record(ANT)).not.toHaveProperty("draft");
    expect(record(ANT).runs).toHaveLength(5);
  });

  test("puts nothing live that names someone with no release, or has no alt text", () => {
    antarctica();
    switchItem(ANT, true, [3]);
    const named = record(ANT);
    Object.assign(named.files.find((f) => f["n"] === 3) as Record<string, unknown>, {
      tags: { who: ["Ana Diaz"] },
      release: "none",
    });
    const unsigned = putRecord(site, ANT, named);
    expect(refusal(() => switchItem(ANT, false, [3], { dryRun: true }))).toBe(
      "file 03 names Ana Diaz with no model release: set the release, or keep it a draft",
    );
    // A whole item going live checks the files that go with it, not those kept drafts.
    switchItem(ANT, true);
    switchItem(ANT, false);
    switchItem(ANT, true);
    const live = record(ANT);
    for (const f of live.files) delete f["draft"];
    putRecord(site, ANT, live);
    expect(refusal(() => switchItem(ANT, false))).toContain("file 03 names Ana Diaz");
    expect(readFileSync(unsigned, "utf8")).toMatch(/^draft: true$/m);
    const altless = record(ANT);
    const third = altless.files.find((f) => f["n"] === 3) as Record<string, unknown>;
    delete third["alt"];
    Object.assign(third, { tags: {}, draft: true });
    putRecord(site, ANT, altless);
    expect(refusal(() => switchItem(ANT, false, [3]))).toBe(
      `${ANT} can't go live: IMG_0003.jpg: every picture that is not a draft needs its alt`,
    );
    // A file already live is no reason to refuse another.
    switchItem(ANT, false, [1]);
  });
});

describe("catalog tags", { tags: ["sanity"] }, () => {
  test("a record keeps a tag the lists lack off its files, unless a file had it", () => {
    antarctica();
    listTags(site, { what: ["penguin"] });
    const was = readRecord(ANT);
    if (!was) throw new Error("no record");
    // 01 had Wildlife already, so it stays; 02's new seal waits, and so does 03's new Bo.
    const next = {
      ...was,
      files: was.files.map((f) =>
        f.n === 1
          ? { ...f, tags: { ...f.tags, what: ["penguin", "seal"] } }
          : f.n === 3
            ? { ...f, tags: { who: ["Bo"] } }
            : f,
      ),
    };
    const site0 = content(site, "site.yaml");
    writeRecord(ANT, next);
    const after = readRecord(ANT);
    expect(after?.files[0]?.tags).toEqual({ what: ["penguin"], scene: ["Wildlife"] });
    expect(after?.files[1]?.tags).toEqual({ what: ["penguins"] });
    expect(after?.files[2]).not.toHaveProperty("tags");
    expect(content(site, "site.yaml")).toBe(site0);
    // A record with no tags passes as it is, and so does one with nothing new.
    const bare = {
      ...was,
      files: was.files.map((f) =>
        Object.fromEntries(Object.entries(f).filter(([k]) => k !== "tags")),
      ),
    };
    expect(holdUnlisted(bare as never)).toBe(bare);
    expect(holdUnlisted(was, was)).toBe(was);
    expect(listedTags(undefined, { who: [], what: [], scene: [] })).toBeUndefined();
    // Added to its list, a tag stays on from then on.
    expect(acceptTag("what|seal")).toBe(true);
    writeRecord(ANT, next);
    expect(readRecord(ANT)?.files[0]?.tags).toEqual({
      what: ["penguin", "seal"],
      scene: ["Wildlife"],
    });
    // A tag the list has in another case is no second entry, and is written as the list has it.
    expect(acceptTag("what|Seal")).toBe(false);
    expect(
      listedTags({ what: ["SEAL", "seal", "whale"] }, { who: [], what: ["seal"], scene: [] }),
    ).toEqual({ what: ["seal"] });
    expect(() => acceptTag("seal")).toThrow("is not a tag");
    expect(() => acceptTag("what|a||b")).toThrow("is not a tag");
    // Over a file that can't be read there is nothing a file had: only listed tags are written.
    writeFileSync(recordPath(ANT), "files: [");
    writeRecord(ANT, next);
    expect(readRecord(ANT)?.files[2]).not.toHaveProperty("tags");
  });

  test("renames, merges and retires tags in records and lists", () => {
    antarctica();
    writeFileSync(
      join(site, "src/content/site.yaml"),
      content(site, "site.yaml").replace(
        "    what: []",
        "    what:\n      - penguin\n      - penguins",
      ),
    );
    setItem(ANT, { numbers: [1], tags: "penguins" });
    expect(mergeTags(["penguins"], "what|penguin", { dryRun: true })).toEqual({
      from: ["what|penguins"],
      into: "what|penguin",
      items: [{ path: ANT, numbers: [1, 2] }],
      files: 2,
      written: false,
    });
    expect(record(ANT).files[1]).toMatchObject({ tags: { what: ["penguins"] } });
    expect(mergeTags(["penguins"], "what|penguin").written).toBe(true);
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["penguin"] } });
    expect(record(ANT).files[1]).toMatchObject({ tags: { what: ["penguin"] } });
    expect(parse(content(site, "site.yaml"))).toMatchObject({
      labels: { media: { what: ["penguin"] } },
    });

    expect(renameTag("what|penguin", "Penguin").files).toBe(2);
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["Penguin"] } });

    retireTags(["scene|Wildlife"]);
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["Penguin"] } });
    expect(record(ANT).files[0]?.["tags"]).not.toHaveProperty("scene");
    retireTags(["who|Mark Kurtz"]);
    expect(record(ANT).files[2]).not.toHaveProperty("tags");
    expect(record(ANT).runs[0]).toMatchObject({
      command: "Site manager: tags retire",
      notes: ["tags: retire who|Mark Kurtz"],
    });
  });

  test("refuses to name a person with no model release", () => {
    antarctica();
    expect(refusal(() => setItem(ANT, { numbers: [4], tags: "who|Ana;who|Pets|Bo" }))).toContain(
      "file 04 names Ana with no model release",
    );
    expect(record(ANT).files[3]).not.toHaveProperty("tags");
    // A pet renamed or merged into a person is refused too, on a page that is live.
    setItem(ANT, { numbers: [4], tags: "who|Pets|Bo" });
    const named = `${ANT} file 04 would name Bo with no model release`;
    expect(refusal(() => renameTag("who|Pets|Bo", "who|Family|Bo"))).toContain(named);
    expect(refusal(() => renameTag("who|Pets", "who|Family", { dryRun: true }))).toContain(named);
    setItem(ANT, { numbers: [3], tags: "who|Family|Bo" });
    expect(refusal(() => mergeTags(["who|Pets|Bo"], "who|Family|Bo"))).toContain(named);
    // A tag with no name is no tag to merge into.
    expect(refusal(() => mergeTags(["who|Pets|Bo"], "  "))).toBe("a tag needs a name");
    expect(record(ANT).files[3]).toMatchObject({ tags: { who: ["Pets|Bo"] } });
  });

  test("leaves a tag a page's section picks by, naming the page", () => {
    antarctica();
    const page = join(site, "src/content", ANT, "page.yaml");
    writeFileSync(
      page,
      `${readFileSync(page, "utf8")}  - section: Birds\n    id: birds\n    what: [penguin]\n    scene: [Ice]\n  - section: All\n    id: all\n    kind: photo\n`,
    );
    const says = `what|penguin picks the pictures of section "birds" on ${ANT}'s page: change the section's rule first`;
    expect(refusal(() => renameTag("what|penguin", "Penguin"))).toBe(says);
    expect(refusal(() => mergeTags(["penguin"], "what|penguins"))).toBe(says);
    expect(refusal(() => retireTags(["penguin"]))).toBe(says);
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["penguin"] } });
    // A tag no rule names, or one in another group, changes as before.
    // One that is only on files, in no list, keeps its place on them under its new name.
    const whats = () =>
      record(ANT).files.flatMap((f) => (f["tags"] as { what?: string[] } | undefined)?.what ?? []);
    expect(whats()).toContain("penguins");
    expect(renameTag("what|penguins", "Flock").written).toBe(true);
    expect(whats()).toContain("Flock");
    expect(whats()).not.toContain("penguins");
    expect(retireTags(["scene|Wildlife"]).written).toBe(true);
  });

  test("renames a level of a path, and every path under it", () => {
    const whats = (i: number): readonly string[] =>
      (record(ANT).files[i]?.["tags"] as { what?: string[] } | undefined)?.what ?? [];
    antarctica();
    setItem(ANT, { numbers: [1], tags: "what|Animals|Seals|Harbor" });
    setItem(ANT, { numbers: [2], tags: "what|Animals|Seals" });
    renameTag("what|Animals|Seals", "Seal");
    expect(whats(0)).toContain("Animals|Seal|Harbor");
    expect(whats(1)).toContain("Animals|Seal");
    renameTag("what|Animals|Seal", "Wildlife|Seal");
    expect(whats(0)).toContain("Wildlife|Seal|Harbor");
    renameTag("what|Wildlife", "what|Animals");
    expect(whats(0)).toContain("Animals|Seal|Harbor");
    retireTags(["what|Animals|Seal"]);
    expect(whats(1)).not.toContain("Animals|Seal");
  });

  test("refuses what it can't change", () => {
    antarctica();
    const cases: [() => unknown, string][] = [
      [() => renameTag("penguin", " "), "say the tag's new name"],
      [() => renameTag("penguin", "scene|x"), "a rename keeps a tag in its group"],
      [() => renameTag("penguin", "penguins"), "what|penguins is a tag already: merge the two"],
      [() => renameTag("nope|x", "y"), '"nope|x" is not a tag'],
      [() => renameTag("walrus", "seal"), "no tag what|walrus"],
      [() => mergeTags(["penguin"], "scene|x"), "merge tags from one group at a time"],
      [() => mergeTags(["penguin"], "penguin"), "name a tag to merge into another"],
      [() => retireTags([]), "name the tags to retire"],
      [() => retireTags(["penguin", "scene|Wildlife"]), "retire tags from one group at a time"],
    ];
    for (const [call, message] of cases) expect(refusal(call)).toContain(message);
  });
});
