// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The catalog group in memory, on a scratch copy of the site's content.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { main } from "../../../src/cli.ts";
import { picture, scratch, video } from "../../helpers/media.ts";
import { content, imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { sink } from "../shared/output.test.ts";

let site = "";

/** Runs the command, answering any question with `answer`. */
const run = async (args: string[], answer?: boolean) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err, async () => answer);
  return { code, out: out.text, err: err.text };
};

const record = (path: string) =>
  parse(readFileSync(join(site, "src/content/media", `${path}.yaml`), "utf8")) as Record<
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
    runs: [{ at: "2026-12-01T10:00:00Z", command: "media sync", counts: { new: 4 } }],
    ...extra,
  });

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("catalog", { tags: ["smoke"] }, () => {
  test("help lists every command", async () => {
    const r = await run(["catalog"]);
    expect(r.code).toBe(0);
    for (const c of ["new", "list", "show", "set", "live", "draft", "history", "tags"])
      expect(r.out).toContain(`  ${c} `);
  });

  test("an item is named by its page path", async () => {
    expect(await run(["catalog", "show"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("name the item by its page path"),
    });
    expect(await run(["catalog", "show", "studio/antarctica"])).toMatchObject({
      code: 2,
      err: expect.stringContaining('"studio/antarctica" is not an item\'s page path'),
    });
    expect(await run(["catalog", "show", ANT, "lab/projects/x"])).toMatchObject({ code: 2 });
    expect(await run(["catalog", "show", ANT])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no record: make one with media catalog new album"),
    });
  });

  test("a broken record is named", async () => {
    putRecord(site, ANT, { kind: "album", files: [{ n: 1 }] });
    expect(await run(["catalog", "list"])).toMatchObject({
      code: 1,
      err: expect.stringContaining(`src/content/media/${ANT}.yaml is not a valid record: files.0`),
    });
    putRecord(site, ANT, ["not", "a", "record"] as never);
    expect((await run(["catalog", "show", ANT])).err).toContain("the file:");
  });
});

describe("catalog list and show", { tags: ["sanity"] }, () => {
  test("lists items, by kind and drafts", async () => {
    expect((await run(["catalog", "list"])).out).toBe("0 items.\n");
    antarctica();
    putRecord(site, "lab/projects/coffee-table", { kind: "project", draft: true });
    const all = await run(["catalog", "list"]);
    expect(all.out).toContain(`${ANT}     4 files  live   2026-12-01`);
    expect(all.out).toContain("lab/projects/coffee-table    0 files  draft  -");
    expect(all.out).toContain("2 items.");
    expect((await run(["catalog", "list", "album"])).out).toContain("1 item.");
    expect((await run(["catalog", "list", "--draft"])).out).toContain("1 draft item.");
    const json = JSON.parse((await run(["catalog", "list", "--json"])).out) as unknown[];
    expect(json[1]).toMatchObject({ path: ANT, kind: "album", files: 4, draft: false });
    expect((await run(["catalog", "list", "nope"])).err).toContain('no kind "nope"');
    expect((await run(["catalog", "list", "album", "project"])).err).toContain("one kind at most");
  });

  test("shows an item's facts and files", async () => {
    antarctica({
      cover: 3,
      order: "list",
      list: [3, 1, 2],
      select: "4+ stars",
      names: ["studio/albums/ant"],
    });
    const r = await run(["catalog", "show", ANT]);
    expect(r.out).toContain(`${ANT}  live`);
    expect(r.out).toContain("  title    Silence at the Bottom of the World");
    expect(r.out).toContain("  summary  Kayaking with penguins");
    expect(r.out).toContain("  order    list (3 1 2)");
    expect(r.out).toContain("  select   4+ stars");
    expect(r.out).toContain("  was      studio/albums/ant");
    expect(r.out).toContain("  next     05");
    expect(r.out).toContain(
      " 01  image  live          IMG_0001.jpg  2024-12-24T10:05:00-03:00  Ushuaia, Argentina",
    );
    expect(r.out).toContain(" 03  image  live   cover  IMG_0003.jpg");
    expect(r.out).toContain("4 files, 1 run in its history.");
    putRecord(site, "lab/experiments/x", { kind: "experiment" });
    const bare = await run(["catalog", "show", "lab/experiments/x"]);
    expect(bare.out).toContain("lab/experiments/x  live\n  order    time\n");
    putRecord(site, "lab/recipes/chili", { kind: "recipe", draft: true });
    expect((await run(["catalog", "show", "lab/recipes/chili"])).out).toContain("  title    ");
  });
});

describe("catalog new", { tags: ["sanity"] }, () => {
  test("makes an album from a folder, after asking", { timeout: 30_000 }, async () => {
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
    const no = await run(["catalog", "new", "album", "--from", d], false);
    expect(no).toMatchObject({ code: 0, out: expect.stringContaining("Nothing made.") });
    expect(no.out).toContain('    title: "Burning Man"');
    expect(no.out).toContain('    place: "Gerlach and Reno, United States"');
    expect(no.out).toContain('    dates: "Aug 31–Sep 7, 2025"');
    expect(no.out).toContain("    kinds: photo, video");
    expect(no.out).toContain("cover b.jpg, 2 towns");
    expect(no.out).toContain("  tags    dust (2), art (1)");
    expect(await run(["catalog", "new", "album", "--from", d])).toMatchObject({
      code: 3,
      err: expect.stringContaining("add --yes to go ahead"),
    });
    const made = await run(["catalog", "new", "album", "--from", d], true);
    expect(made.out).toContain("Made studio/albums/burning-man. Its files go up with: media sync");
    const album = parse(content(site, "studio/burning-man.yaml")) as Record<string, unknown>;
    expect(album).toMatchObject({
      slug: "burning-man",
      region: "Americas",
      year: 2025,
      moment: "[confirm moment]",
    });
    expect(record("studio/albums/burning-man")).toMatchObject({
      kind: "album",
      files: [],
      runs: [{ notes: ["made"] }],
    });
    expect((await run(["catalog", "new", "album", "--from", d, "--yes"])).err).toContain(
      "has a record already",
    );
  });

  test("makes a draft project, and records for items written by hand", async () => {
    const dry = await run([
      "catalog",
      "new",
      "project",
      "desk",
      "--title",
      "Desk",
      "--tags",
      "furniture",
      "--dry-run",
    ]);
    expect(dry.out).toContain("Dry run: nothing was written.");
    const r = await run([
      "catalog",
      "new",
      "project",
      "lab/projects/desk",
      "--title",
      "Desk",
      "--draft",
      "--yes",
      "--json",
    ]);
    expect(JSON.parse(r.out)).toMatchObject({ path: "lab/projects/desk", draft: true, made: true });
    expect(content(site, "projects/desk.md")).toMatch(
      /^---\norder: \d+\ntitle: Desk\ndesc: "\[confirm desc\]"/,
    );
    expect(content(site, "projects/desk.md")).toContain("---\n\n[confirm what I built and how]\n");
    expect(record("lab/projects/desk")).toMatchObject({
      draft: true,
      runs: [{ notes: ["made as a draft"] }],
    });
    expect((await run(["catalog", "new", "recipe", "chili", "--yes"])).code).toBe(0);
    expect(record("lab/recipes/chili")).toMatchObject({ kind: "recipe" });
    expect((await run(["catalog", "new", "recipe", "nope", "--yes"])).err).toContain(
      "lab/recipes/nope has no recipe yet: write",
    );
    expect((await run(["catalog", "new", "post", "nope", "--yes"])).err).toContain(
      "its folder in posts/ (<yyyy-mm>-nope/index.mdx)",
    );
  });

  test("refuses what it can't make", async () => {
    const cases: [string[], string][] = [
      [["catalog", "new"], "name the kind first: album, project, recipe, talk, paper, post"],
      [["catalog", "new", "gallery"], "client galleries are made by sync"],
      [["catalog", "new", "experiment"], "Lab experiments have no pages yet"],
      [["catalog", "new", "album", "a", "b"], "one item at a time, not b"],
      [["catalog", "new", "album", "lab/projects/desk"], "is a project's page path, not a album's"],
      [["catalog", "new", "album", "Not A Slug"], "is not a short name"],
      [["catalog", "new", "project"], "name the item, or give --from a folder"],
      [["catalog", "new", "album", "x"], "a new album needs --from <folder>"],
      [["catalog", "new", "talk", "ai-reality-check", "--tags", "x"], "--tags is for projects"],
      [["catalog", "new", "project", "x", "--tags", "nope"], 'unknown project tag "nope"'],
    ];
    const results = await Promise.all(cases.map(([args]) => run(args)));
    results.forEach((r, i) => expect(r.err).toContain(cases[i]?.[1]));
    const d = scratch();
    await picture(d, "a.jpg");
    expect((await run(["catalog", "new", "album", "x", "--from", d])).err).toContain(
      "have no capture times",
    );
  });
});

describe("catalog set", { tags: ["sanity"] }, () => {
  test("changes words, cover, order, captions, alt, tags and select", async () => {
    antarctica();
    const r = await run([
      "catalog",
      "set",
      ANT,
      "1",
      "2",
      "--title",
      "Ice",
      "--summary",
      "Penguins.",
      "--cover",
      "2",
      "--order",
      "list",
      "--caption",
      "On the rocks",
      "--alt",
      "Two penguins",
      "--tags",
      "seal;scene|Wildlife;who|Ana",
      "--select",
      "4+ stars, not private",
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${ANT}: title: Ice`);
    expect(r.out).toContain(`${ANT}: new tags for the site: what|seal, scene|Wildlife, who|Ana`);
    expect(r.out).toContain("Changed studio/albums/antarctica.");
    const rec = record(ANT);
    expect(rec).toMatchObject({
      cover: 2,
      order: "list",
      list: [1, 2],
      select: "4+ stars, not private",
    });
    expect(rec.files[0]).toMatchObject({
      caption: "On the rocks",
      alt: "Two penguins",
      tags: { what: ["penguin", "seal"], scene: ["Wildlife"], who: ["Ana"] },
    });
    expect(rec.files[2]).toMatchObject({ alt: "A penguin on a rock" });
    expect(rec.runs[0]).toMatchObject({ command: expect.stringContaining("media catalog set") });
    const album = content(site, "studio/antarctica.yaml");
    expect(album).toContain("title: Ice");
    expect(album).toContain("moment: Penguins.");
    expect(parse(content(site, "labels.yaml"))).toMatchObject({
      media: { what: ["seal"], who: ["Ana"], scene: ["Wildlife"] },
    });

    await run([
      "catalog",
      "set",
      ANT,
      "3",
      "--tags",
      "who|Bo",
      "--tags-mode",
      "keep",
      "--order",
      "time",
    ]);
    expect(record(ANT).files[2]).toMatchObject({ tags: { who: ["Mark Kurtz"] } });
    expect(record(ANT)).not.toHaveProperty("list");
    await run([
      "catalog",
      "set",
      ANT,
      "3",
      "--tags",
      "scene|ice",
      "--tags-mode",
      "replace",
      "--select",
      "default",
      "--order",
      "name",
    ]);
    expect(record(ANT).files[2]).toMatchObject({ tags: { scene: ["ice"] } });
    expect(record(ANT)).toMatchObject({ order: "name" });
    expect(record(ANT)).not.toHaveProperty("select");
    await run(["catalog", "set", ANT, "3", "--tags", "", "--tags-mode", "replace"]);
    expect(record(ANT).files[2]).not.toHaveProperty("tags");
  });

  test("a dry run writes nothing", async () => {
    antarctica();
    const before = record(ANT);
    const r = await run([
      "catalog",
      "set",
      ANT,
      "--title",
      "Ice",
      "--tags",
      "seal",
      "--dry-run",
      "--json",
    ]);
    expect(JSON.parse(r.out)).toMatchObject({ written: false });
    expect(record(ANT)).toEqual(before);
    expect(content(site, "labels.yaml")).not.toContain("seal");
  });

  test("renames an item with no files, and refuses one with files", async () => {
    putRecord(site, "studio/albums/antarctica", { kind: "album" });
    const r = await run(["catalog", "set", ANT, "--name", "south-pole"]);
    expect(r.out).toContain("studio/albums/south-pole: renamed from studio/albums/antarctica");
    expect(existsSync(join(site, "src/content/media", `${ANT}.yaml`))).toBe(false);
    expect(record("studio/albums/south-pole")).toMatchObject({ names: [ANT] });
    expect(content(site, "studio/south-pole.yaml")).toContain("slug: south-pole");
    putRecord(site, "lab/experiments/a", { kind: "experiment" });
    await run(["catalog", "set", "lab/experiments/a", "--name", "b"]);
    expect(record("lab/experiments/b")).toMatchObject({ names: ["lab/experiments/a"] });
    putRecord(site, "lab/experiments/c", { kind: "experiment" });
    expect((await run(["catalog", "set", "lab/experiments/c", "--name", "b"])).err).toContain(
      "lab/experiments/b has a record already",
    );
    antarctica();
    expect((await run(["catalog", "set", ANT, "--name", "x"])).err).toContain(
      "rename an item before its files go up",
    );
  });

  test("refuses what it can't change", async () => {
    antarctica();
    putRecord(site, "lab/recipes/chili", { kind: "recipe" });
    putRecord(site, "lab/experiments/a", { kind: "experiment" });
    const cases: [string[], string][] = [
      [[ANT], "say what to change"],
      [["lab/projects/none", "--title", "x"], "lab/projects/none has no record"],
      [[ANT, "9", "--alt", "x"], "has no file 9: its files are 01 02 03 04"],
      [["lab/experiments/a", "1"], "its files are none yet"],
      [[ANT, "--cover", "4"], "the cover is a picture's number, and 4 isn't one"],
      [[ANT, "--order", "size"], '--order is time, name or list, not "size"'],
      [[ANT, "--order", "list"], "--order list takes the numbers"],
      [[ANT, "--caption", "x"], "--caption needs the numbers of its files"],
      [[ANT, "--tags-mode", "swap"], "--tags-mode is add, keep or replace"],
      [[ANT, "--name", "No Way"], "is not a short name"],
      [["lab/recipes/chili", "--summary", "x"], "a recipe has no summary"],
      [["lab/experiments/a", "--title", "x"], "has no file of its own to hold its title"],
    ];
    const results = await Promise.all(cases.map(([args]) => run(["catalog", "set", ...args])));
    results.forEach((r, i) => expect(r.err).toContain(cases[i]?.[1]));
  });
});

describe("catalog live and draft", { tags: ["sanity"] }, () => {
  test("switches an item, or some of its files", async () => {
    antarctica();
    expect((await run(["catalog", "draft", ANT, "2", "3"])).out).toContain(
      `${ANT}: files 02 03 draft`,
    );
    expect(record(ANT).files.map((f) => f["draft"])).toEqual([undefined, true, true, undefined]);
    await run(["catalog", "live", ANT, "3"]);
    expect(record(ANT).files.map((f) => f["draft"])).toEqual([
      undefined,
      true,
      undefined,
      undefined,
    ]);
    await run(["catalog", "draft", ANT]);
    expect(record(ANT)).toMatchObject({ draft: true });
    const dry = await run(["catalog", "live", ANT, "--dry-run"]);
    expect(dry.out).toContain("Dry run: nothing was written.");
    expect(record(ANT)).toMatchObject({ draft: true });
    await run(["catalog", "live", ANT]);
    expect(record(ANT)).not.toHaveProperty("draft");
    expect(record(ANT).runs).toHaveLength(5);
  });
});

describe("catalog history", { tags: ["sanity"] }, () => {
  test("shows runs newest first, for one item or all, since a day", async () => {
    antarctica({
      runs: [
        { at: "2026-12-10T09:00:00Z", command: "media catalog set", notes: ["cover 02"] },
        { at: "2026-12-01T10:00:00Z", command: "media sync", counts: { new: 3, same: 1 } },
      ],
    });
    putRecord(site, "lab/recipes/chili", {
      kind: "recipe",
      runs: [{ at: "2026-12-05T08:00:00Z", command: "media catalog new" }],
    });
    const all = await run(["catalog", "history"]);
    expect(all.out).toBe(
      [
        `2026-12-10 09:00  ${ANT}  media catalog set`,
        "    cover 02",
        "2026-12-05 08:00  lab/recipes/chili  media catalog new",
        `2026-12-01 10:00  ${ANT}  media sync`,
        "    3 new, 1 same",
        "3 runs.",
        "",
      ].join("\n"),
    );
    expect((await run(["catalog", "history", ANT, "--since", "2026-12-02"])).out).toContain(
      "1 run since 2026-12-02.",
    );
    expect((await run(["catalog", "history", "--since", "Dec 2"])).err).toContain(
      "--since takes a date",
    );
    expect((await run(["catalog", "history", ANT, ANT])).err).toContain("one item at most");
    expect((await run(["catalog", "history", "lab/recipes/nope"])).err).toContain("has no record");
  });
});

describe("catalog tags", { tags: ["sanity"] }, () => {
  test("lists tags with counts and near-identical ones", async () => {
    antarctica();
    const lists = content(site, "labels.yaml").replace(
      "  what: []",
      "  what:\n    - penguin\n    - kayak",
    );
    writeFileSync(join(site, "src/content/labels.yaml"), lists);
    const r = await run(["catalog", "tags"]);
    expect(r.out).toContain(
      "what:\n  penguin  1   looks like penguins\n  penguins  1   looks like penguin\n  kayak  0\n",
    );
    expect(r.out).toContain("who:\n  Mark Kurtz  1\n");
    expect(r.out).toContain("5 tags.");
    expect((await run(["catalog", "tags", "scene"])).out).toBe("scene:\n  Wildlife  1\n1 tag.\n");
    expect((await run(["catalog", "tags", "nope"])).err).toContain('no group "nope"');
    expect((await run(["catalog", "tags", "a", "b"])).err).toContain("one group at most");
    putRecord(site, ANT, { kind: "album" });
    expect((await run(["catalog", "tags", "who"])).out).toBe("who:\n  (none yet)\n0 tags.\n");
  });

  test("renames, merges and retires tags in records and lists", async () => {
    antarctica();
    writeFileSync(
      join(site, "src/content/labels.yaml"),
      content(site, "labels.yaml").replace("  what: []", "  what:\n    - penguin\n    - penguins"),
    );
    await run(["catalog", "set", ANT, "1", "--tags", "penguins"]);
    const merge = await run(["catalog", "tags", "merge", "penguins", "what|penguin"], true);
    expect(merge.out).toContain(`${ANT}: files 01 02\n`);
    expect(merge.out).toContain("merge what|penguins into what|penguin: 2 files in 1 item.");
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["penguin"] } });
    expect(record(ANT).files[1]).toMatchObject({ tags: { what: ["penguin"] } });
    expect(parse(content(site, "labels.yaml"))).toMatchObject({ media: { what: ["penguin"] } });

    const rename = await run(["catalog", "tags", "rename", "what|penguin", "Penguin", "--yes"]);
    expect(rename.out).toContain("2 files in 1 item");
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["Penguin"] } });

    expect((await run(["catalog", "tags", "retire", "scene|Wildlife", "--dry-run"])).out).toContain(
      "Nothing was changed.",
    );
    await run(["catalog", "tags", "retire", "scene|Wildlife", "--yes"]);
    expect(record(ANT).files[0]).toMatchObject({ tags: { what: ["Penguin"] } });
    expect(record(ANT).files[0]?.["tags"]).not.toHaveProperty("scene");
    await run(["catalog", "tags", "retire", "who|Mark Kurtz", "--yes"]);
    expect(record(ANT).files[2]).not.toHaveProperty("tags");
    expect(record(ANT).runs[0]).toMatchObject({ notes: ["tags: retire who|Mark Kurtz"] });
  });

  test("refuses to name a person with no model release", async () => {
    antarctica();
    const r = await run(["catalog", "set", ANT, "4", "--tags", "who|Ana;who|Pets|Bo", "--yes"]);
    expect(r.err).toContain("file 04 names Ana with no model release");
    expect(record(ANT).files[3]).not.toHaveProperty("tags");
  });

  test("renames a level of a path, and every path under it", async () => {
    const whats = (i: number): readonly string[] =>
      (record(ANT).files[i]?.tags as { what?: string[] } | undefined)?.what ?? [];
    antarctica();
    await run(["catalog", "set", ANT, "1", "--tags", "what|Animals|Seals|Harbor"]);
    await run(["catalog", "set", ANT, "2", "--tags", "what|Animals|Seals"]);
    await run(["catalog", "tags", "rename", "what|Animals|Seals", "Seal", "--yes"]);
    expect(whats(0)).toContain("Animals|Seal|Harbor");
    expect(whats(1)).toContain("Animals|Seal");
    await run(["catalog", "tags", "rename", "what|Animals|Seal", "Wildlife|Seal", "--yes"]);
    expect(whats(0)).toContain("Wildlife|Seal|Harbor");
    await run(["catalog", "tags", "rename", "what|Wildlife", "what|Animals", "--yes"]);
    expect(whats(0)).toContain("Animals|Seal|Harbor");
    await run(["catalog", "tags", "retire", "what|Animals|Seal", "--yes"]);
    expect(whats(1) ?? []).not.toContain("Animals|Seal");
  });

  test("refuses what it can't change", async () => {
    antarctica();
    const cases: [string[], string][] = [
      [["rename", "penguin"], "rename takes a tag and its new name"],
      [["rename", "penguin", " "], "say the tag's new name"],
      [["rename", "penguin", "scene|x"], "rename keeps a tag in its group"],
      [["rename", "penguin", "penguins"], "what|penguins is a tag already: use tags merge"],
      [["rename", "nope|x", "y"], '"nope|x" is not a tag'],
      [["rename", "walrus", "seal"], "no tag what|walrus"],
      [["merge", "penguin"], "merge takes the tags to merge"],
      [["merge", "penguin", "scene|x"], "merge tags from one group at a time"],
      [["merge", "penguin", "penguin"], "name a tag to merge into another"],
      [["retire"], "name the tags to retire"],
      [["retire", "penguin", "scene|Wildlife"], "retire tags from one group at a time"],
    ];
    const results = await Promise.all(
      cases.map(([args]) => run(["catalog", "tags", ...args, "--yes"])),
    );
    results.forEach((r, i) => expect(r.err).toContain(cases[i]?.[1]));
  });
});
