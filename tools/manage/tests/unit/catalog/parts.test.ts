// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The catalog's parts: names, dates, look-alike tags, items' own files, records and tag lists.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Document } from "yaml";
import type { Read } from "../../../src/meta/facts.ts";
import {
  allItems,
  dropCovers,
  editFacts,
  itemFileOf,
  lastOrder,
  readFacts,
  renameItemFile,
  writeItemFile,
} from "../../../src/catalog/items.ts";
import { labelValues, readTagLists, writeTagLists } from "../../../src/catalog/labels.ts";
import { andList } from "../../../src/shared/words.ts";
import {
  albumFacts,
  folderFacts,
  folderTitle,
  projectFacts,
  regionOf,
  slugOf,
} from "../../../src/catalog/new.ts";
import {
  allRecords,
  emptyRecord,
  itemOf,
  moveRecord,
  pageFolder,
  quoteAmbiguous,
  recordPath,
  recordText,
  withRun,
} from "../../../src/catalog/records.ts";
import { joinTags } from "../../../src/catalog/set.ts";
import { fold, lookAlike, tagCounts, tagOf, tagText } from "../../../src/catalog/tags.ts";
import { siteDir } from "../../../src/shared/site.ts";
import { parseRule, ruleText } from "../../../src/sync/select.ts";
import { imageEntry, siteCopy } from "../../helpers/site.ts";

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A file's read, as meta's engine gives it. */
const read = (file: string, facts: Partial<Read["facts"]>, info: Partial<Read["info"]> = {}) =>
  ({
    info: { file, kind: "jpeg", ...info },
    facts: { what: [], who: [], scene: [], keywords: [], ...facts },
  }) as unknown as Read;

describe("names and dates", { tags: ["smoke"] }, () => {
  test("a folder's title and short name", () => {
    expect(folderTitle("2025-08 Burning Man - edits")).toBe("Burning Man");
    expect(folderTitle("Antarctica 2024")).toBe("Antarctica");
    expect(folderTitle("20240101_Iceland")).toBe("Iceland");
    expect(folderTitle("2024")).toBe("");
    expect(slugOf("Ísafjörður & the Westfjords!")).toBe("isafjordur-the-westfjords");
  });

  test("lists and regions as the site writes them", () => {
    expect([andList([]), andList(["A"]), andList(["A", "B", "C"])]).toEqual([
      "",
      "A",
      "A, B and C",
    ]);
    expect([
      regionOf("AQ"),
      regionOf("IS"),
      regionOf("KE"),
      regionOf("US"),
      regionOf(undefined),
    ]).toEqual(["Polar", "Europe", "Africa and Middle East", "Americas", "Americas"]);
  });

  test("a folder's facts, and an album's and a project's from them", () => {
    const f = folderFacts("/p/Iceland", [
      read(
        "/p/Iceland/b.jpg",
        { taken: "2025-01-02 10:00:00", town: "Reykjavík", country: "Iceland", countryCode: "IS" },
        { model: "R8", lens: "RF24" },
      ),
      read(
        "/p/Iceland/a.mp4",
        { taken: "2024-12-30 10:00:00", town: "Vík", what: ["ice"] },
        { kind: "video" },
      ),
      read("/p/Iceland/c.jpg", { town: "Reykjavík" }),
    ]);
    expect(f).toMatchObject({
      title: "Iceland",
      files: 3,
      first: "2024-12-30 10:00:00",
      last: "2025-01-02 10:00:00",
      towns: [{ town: "Vík" }, { town: "Reykjavík", country: "Iceland", code: "IS" }],
      cameras: ["R8"],
      lenses: ["RF24"],
      videos: 1,
      cover: "b.jpg",
      tags: [["ice", 1]],
    });
    expect(albumFacts("Iceland", f)).toEqual({
      title: "Iceland",
      summary: "[confirm moment]",
      date: "2024-12-30",
      until: "2025-01-02",
      tags: ["photo", "video"],
      region: "Europe",
      place: "Vík and Reykjavík, Iceland",
      camera: "R8",
      lenses: "RF24",
      editor: "⟦Adobe Lightroom⟧",
      intro: "[confirm story]",
    });
    const bare = folderFacts("/p/x", [
      read("/p/x/a.mp4", { taken: "2025-01-02 10:00:00" }, { kind: "video" }),
    ]);
    expect(albumFacts("X", bare)).toMatchObject({
      date: "2025-01-02",
      place: "[confirm place]",
      camera: "[confirm camera]",
      tags: ["video"],
    });
    // One day has no end, and no lens no lenses.
    expect(albumFacts("X", bare)).not.toHaveProperty("until");
    expect(albumFacts("X", bare)).not.toHaveProperty("lenses");
    expect(folderFacts("/p/x", [read("/p/x/a.jpg", { town: "Oslo" })])).toMatchObject({
      towns: [{ town: "Oslo" }],
      cover: "a.jpg",
    });
    expect(folderFacts("/p/x", [])).toMatchObject({ cover: undefined, towns: [] });
    const later = folderFacts("/p/x", [
      read("/p/x/a.jpg", { town: "Vik", taken: "2025-01-01 10:00:00" }),
      read("/p/x/b.jpg", {
        town: "Vik",
        country: "Iceland",
        countryCode: "IS",
        taken: "2025-01-01 11:00:00",
      }),
    ]);
    expect(later.towns).toEqual([{ town: "Vik", country: "Iceland", code: "IS" }]);
    expect(albumFacts("X", later)).toMatchObject({ region: "Europe" });
    // A same-named town in another country lends neither its country nor its code.
    const two = folderFacts("/p/x", [
      read("/p/x/a.jpg", { town: "Cambridge", country: "United Kingdom" }),
      read("/p/x/b.jpg", { town: "Cambridge", country: "United States", countryCode: "US" }),
      read("/p/x/c.jpg", { town: "Cambridge", countryCode: "GB" }),
    ]);
    expect(two.towns).toEqual([{ town: "Cambridge", country: "United Kingdom", code: "GB" }]);
    expect(projectFacts("Desk", f, ["plans"], 2, "woodworking")).toEqual({
      order: 3,
      title: "Desk",
      summary: "[confirm desc]",
      date: 2024,
      type: "woodworking",
      tags: ["plans"],
      build: {},
      intro: "[confirm what I built and how]",
    });
    expect(projectFacts("Desk", undefined, [], 0, "electronics")).toMatchObject({
      date: new Date().getFullYear(),
    });
  });
});

describe("tags", { tags: ["smoke"] }, () => {
  test("typed tags and near-identical ones", () => {
    expect(tagOf("penguin")).toEqual({ group: "what", name: "penguin" });
    expect(tagOf("  Who | Mark Kurtz ")).toEqual({ group: "who", name: "Mark Kurtz" });
    expect(() => tagOf("what|")).toThrow("is not a tag");
    expect(tagText({ group: "scene", name: "ice" })).toBe("scene|ice");
    expect(fold("Sea-Lions")).toBe("sealion");
    expect(fold("boxes")).toBe("box");
    expect(lookAlike("penguin", "Penguins")).toBe(true);
    expect(lookAlike("penguin", "puffin")).toBe(false);
    expect(lookAlike("glacier", "glaciar")).toBe(true);
    expect(lookAlike("kayak", "kayaks2")).toBe(false);
    expect(lookAlike("iceberg", "icebergs")).toBe(true);
    expect(lookAlike("seal", "teal")).toBe(true);
    expect(lookAlike("ice", "ace")).toBe(false);
    expect(lookAlike("mountain", "mountains peak")).toBe(false);
    expect(lookAlike("elephant", "elephnt")).toBe(true);
    expect(lookAlike("elephnt", "elephant")).toBe(true);
  });

  test("counts carry the list's spelling", () => {
    const counts = tagCounts(
      [
        {
          record: {
            ...emptyRecord("album", false),
            files: [imageEntry(1, { tags: { what: ["Penguin"] } })],
          } as never,
        },
      ],
      { what: ["penguin"], who: [], scene: [] },
    );
    expect([...counts.what]).toEqual([["penguin", 1]]);
  });

  test("joining tags to a file's own", () => {
    const f = imageEntry(1, { tags: { what: ["seal"] } }) as never;
    const t = [{ group: "scene", name: "ice" }] as const;
    expect(joinTags(f, t, "add")).toMatchObject({ tags: { what: ["seal"], scene: ["ice"] } });
    expect(joinTags(f, [{ group: "what", name: "Seal" }], "add")).toMatchObject({
      tags: { what: ["seal"] },
    });
    expect(joinTags(f, [], "replace")).not.toHaveProperty("tags");
  });

  test("rules round trip through their words", () => {
    const rule = parseRule(
      "4+ stars, label Red or Green, keyword birds, keyword sky, not private, not x",
    );
    expect(ruleText(rule)).toBe(
      "4+ stars, label Red or Green, keyword birds, keyword sky, not private, not x",
    );
    expect(parseRule("every file")).toEqual({});
    expect(() => parseRule("9+ stars")).toThrow('"9+ stars" is not part of a rule');
    expect(() => parseRule("loud")).toThrow("is not part of a rule");
  });
});

describe("items' own files", { tags: ["sanity"] }, () => {
  test("where each kind's file is", () => {
    const c = join(site, "src/content");
    expect(itemFileOf({ kind: "album", slug: "x" })).toBe(join(c, "studio/albums/x/page.yaml"));
    expect(itemFileOf({ kind: "recipe", slug: "x" })).toBe(join(c, "lab/recipes/x/page.yaml"));
    expect(itemFileOf({ kind: "talk", slug: "x" })).toBe(
      join(c, "professional/speaking/x/page.yaml"),
    );
    expect(itemFileOf({ kind: "paper", slug: "x" })).toBe(
      join(c, "professional/research/x/page.yaml"),
    );
    expect(itemFileOf({ kind: "gallery", slug: "x" })).toBeUndefined();
    expect(itemFileOf({ kind: "post", slug: "nope" })).toBeUndefined();
    mkdirSync(join(c, "blog/posts/2026-12-my-post"));
    writeFileSync(join(c, "blog/posts/2026-12-my-post/page.yaml"), "title: Mine\n");
    expect(itemFileOf({ kind: "post", slug: "my-post" })).toBe(
      join(c, "blog/posts/2026-12-my-post/page.yaml"),
    );
    // Its record is in its folder, its month in front.
    expect(pageFolder("blog/posts/my-post")).toBe("blog/posts/2026-12-my-post");
    expect(recordPath("blog/posts/my-post")).toBe(join(c, "blog/posts/2026-12-my-post/media.yaml"));
    // A folder with no page in it is no post.
    mkdirSync(join(c, "blog/posts/2026-10-linked"));
    expect(itemFileOf({ kind: "post", slug: "linked" })).toBeUndefined();
    rmSync(join(c, "blog"), { recursive: true });
    expect(itemFileOf({ kind: "post", slug: "my-post" })).toBeUndefined();
    expect(pageFolder("blog/posts/my-post")).toBe("blog/posts/my-post");
    // Home's folder is the content folder itself, its record at the top.
    expect(pageFolder("home")).toBe("");
    expect(recordPath("home")).toBe(join(c, "media.yaml"));
  });

  test("every item the site has a file for, posts hosted or published elsewhere, examples left out", () => {
    const c = join(site, "src/content");
    mkdirSync(join(c, "blog/posts/2026-12-my-post"));
    writeFileSync(join(c, "blog/posts/2026-12-my-post/page.yaml"), "title: Mine\n");
    // A folder with no page in it, and a name that is no short name, are no items.
    mkdirSync(join(c, "blog/posts/2026-12-unfinished"));
    mkdirSync(join(c, "lab/projects/Not A Slug"));
    writeFileSync(join(c, "lab/projects/Not A Slug/page.yaml"), "title: x\n");
    mkdirSync(join(c, "lab/projects/empty"));
    writeFileSync(join(c, "professional/speaking/notes.txt"), "not a talk\n");
    // The same short name months apart is one item.
    mkdirSync(join(c, "blog/posts/2027-01-my-post"));
    writeFileSync(join(c, "blog/posts/2027-01-my-post/page.yaml"), "title: Again\n");
    const items = allItems();
    const paths = items.map((i) => i.item.path);
    expect(paths.filter((p) => p === "blog/posts/my-post")).toHaveLength(1);
    expect(paths).toContain("studio/albums/antarctica");
    expect(paths).toContain("blog/posts/how-to-get-faster-mobilenetv2-performance-on-cpus");
    expect(items.find((i) => i.item.path === "blog/posts/my-post")?.file).toBe(
      join(c, "blog/posts/2026-12-my-post/page.yaml"),
    );
    for (const kind of ["album", "project", "recipe", "talk", "paper", "post"])
      expect(items.some((i) => i.item.kind === kind)).toBe(true);
    expect(paths.some((p) => p.includes("example") || p.includes("unfinished"))).toBe(false);
    expect(paths.some((p) => p.includes("Not") || p.endsWith("/empty"))).toBe(false);
    rmSync(join(c, "blog"), { recursive: true });
    rmSync(join(c, "professional/speaking"), { recursive: true });
    expect(allItems().some((i) => ["post", "talk"].includes(i.item.kind))).toBe(false);
  });

  test("edits facts in place where page.yaml keeps them, keeping comments, and moves a page folder whole", () => {
    const c = join(site, "src/content");
    const post = join(c, "blog/posts/2026-12-my-post/page.yaml");
    mkdirSync(join(c, "blog/posts/2026-12-my-post"), { recursive: true });
    writeFileSync(post, "# a comment\ntitle: Mine\nsummary: Old\n");
    editFacts(post, { title: "Yours", summary: null });
    expect(readFileSync(post, "utf8")).toBe("# a comment\ntitle: Yours\n");
    // A kind's own key goes under facts, and the facts go when the last one does.
    editFacts(post, { section: "lab", sub: "projects" });
    expect(readFileSync(post, "utf8")).toBe(
      "# a comment\ntitle: Yours\nfacts:\n  section: lab\n  sub: projects\n",
    );
    expect(readFacts(post)).toMatchObject({ title: "Yours", section: "lab", sub: "projects" });
    editFacts(post, { section: null, sub: null });
    expect(readFileSync(post, "utf8")).toBe("# a comment\ntitle: Yours\n");
    // The intro is the first text row: a new one goes in first, and leaves the rows after it.
    const album = join(c, "studio/albums/antarctica/page.yaml");
    const rows = (readFacts(album)["sections"] as unknown[]).length;
    editFacts(album, { intro: "Cold." });
    expect(readFacts(album)).toMatchObject({ intro: "Cold." });
    editFacts(album, { intro: "Colder." });
    expect(readFacts(album)["intro"]).toBe("Colder.");
    editFacts(album, { intro: null });
    expect(readFacts(album)["intro"]).toBeUndefined();
    editFacts(album, { intro: null });
    editFacts(album, { intro: "Back." });
    expect(readFacts(album)["intro"]).toBe("Back.");
    expect((readFacts(album)["sections"] as unknown[]).length).toBe(rows);
    expect(() => editFacts(post, { intro: "First." })).toThrow("has no intro");
    const project = join(c, "lab/projects/desk/page.yaml");
    writeItemFile(project, { title: "Desk", summary: "A desk." });
    editFacts(project, { intro: "First." });
    expect(readFileSync(project, "utf8")).toBe(
      "title: Desk\nsummary: A desk.\nbody:\n  - text: First.\n",
    );
    editFacts(project, { intro: null });
    expect(readFileSync(project, "utf8")).toBe("title: Desk\nsummary: A desk.\n");
    // A key new to the page goes where page.yaml keeps it, not at the end.
    editFacts(project, { draft: true, "top.covers": [2] });
    expect(readFileSync(project, "utf8")).toBe(
      "title: Desk\nsummary: A desk.\ndraft: true\ncovers:\n  - 2\n",
    );
    // A page whose rows start with a section gets its intro in front of them.
    writeFileSync(project, "title: Desk\nbody:\n  - section: Build\n");
    editFacts(project, { intro: "First." });
    expect(readFileSync(project, "utf8")).toBe(
      "title: Desk\nbody:\n  - text: First.\n  - section: Build\n",
    );
    rmSync(join(c, "lab/projects/desk"), { recursive: true });
    // A file that can't be matched line for line with its own form is written the app's way.
    writeFileSync(post, "facts: {section: lab,\n  sub: projects}\ntitle: Mine\n");
    editFacts(post, { title: "Yours" });
    expect(readFileSync(post, "utf8")).toBe(
      "facts: { section: lab, sub: projects }\ntitle: Yours\n",
    );
    writeFileSync(post, "# a comment\ntitle: Yours\n");
    writeFileSync(join(c, "blog/posts/2026-12-my-post/chart.png"), "png");
    const moved = renameItemFile(
      { kind: "post", slug: "my-post", path: "blog/posts/my-post" },
      "our-post",
    );
    expect(moved).toBe(join(c, "blog/posts/2026-12-our-post/page.yaml"));
    expect(readFileSync(join(c, "blog/posts/2026-12-our-post/chart.png"), "utf8")).toBe("png");
    expect(existsSync(join(c, "blog/posts/2026-12-my-post"))).toBe(false);
    writeFileSync(join(c, "studio/list.yaml"), "- a\n");
    expect(readFacts(join(c, "studio/list.yaml"))).toMatchObject({ sections: [], blocks: [] });
    expect(() => editFacts(join(c, "studio/list.yaml"), { a: 1 })).toThrow(
      "its facts are not a map",
    );
    rmSync(join(c, "studio/list.yaml"));
    const talkFile = join(c, "professional/speaking/new-talk/page.yaml");
    writeItemFile(talkFile, { title: "New", date: "2024", venue: "A hall" });
    expect(readFileSync(talkFile, "utf8")).toBe(
      'title: New\ndate: "2024"\nfacts:\n  venue: A hall\n',
    );
    const talk = renameItemFile(
      { kind: "talk", slug: "new-talk", path: "professional/speaking/new-talk" },
      "old-talk",
    );
    expect(talk).toBe(join(c, "professional/speaking/old-talk/page.yaml"));
    writeItemFile(join(c, "professional/speaking/b/page.yaml"), { title: "B" });
    expect(() =>
      renameItemFile({ kind: "talk", slug: "b", path: "professional/speaking/b" }, "old-talk"),
    ).toThrow("is there already");
    expect(() => writeItemFile(join(c, "nowhere/x/y/page.yaml"), { title: "X" })).toThrow(
      "in no kind's folder",
    );
    writeItemFile(join(c, "lab/recipes/r/page.yaml"), { title: "R", date: "2024-12-23" });
    writeFileSync(join(c, "lab/recipes/r/recipe.cook"), "---\nservings: 1\n---\n");
    renameItemFile({ kind: "recipe", slug: "r", path: "lab/recipes/r" }, "s");
    // A day is quoted, so the site reads it as text.
    expect(readFileSync(join(c, "lab/recipes/s/page.yaml"), "utf8")).toBe(
      'title: R\ndate: "2024-12-23"\n',
    );
    expect(existsSync(join(c, "lab/recipes/s/recipe.cook"))).toBe(true);
    expect(() => renameItemFile({ kind: "recipe", slug: "s", path: "lab/recipes/s" }, "s")).toThrow(
      "is there already",
    );
    // A cover leaves a page's top, which stays while it holds more; a page-less item is left be.
    const page = join(c, "studio/albums/antarctica/page.yaml");
    editFacts(page, { "top.layout": "side", "top.covers": [1, 2] });
    dropCovers({ kind: "album", slug: "antarctica", path: "studio/albums/antarctica" }, [1, 2]);
    expect(readFacts(page)["top"]).toEqual({ layout: "side" });
    dropCovers({ kind: "talk", slug: "b", path: "professional/speaking/b" }, [1]);
    dropCovers({ kind: "gallery", slug: "lee", path: "studio/clients/lee" }, [1]);
    const top = lastOrder();
    expect(top).toBeGreaterThanOrEqual(14);
    writeItemFile(join(c, "lab/projects/odd/page.yaml"), { title: "no order" });
    expect(lastOrder()).toBe(top);
  });
});

describe("records and tag lists", { tags: ["sanity"] }, () => {
  test("records' text, runs and listing", () => {
    expect(allRecords()).toEqual([]);
    // A record moved to where it is stays; a site with no content folder has no records.
    const r1 = emptyRecord("album", false);
    moveRecord("studio/albums/x", "studio/albums/x", r1);
    expect(allRecords().map((e) => e.path)).toEqual(["studio/albums/x"]);
    rmSync(join(site, "src/content/studio/albums/x"), { recursive: true });
    vi.stubEnv("MEDIA_SITE", join(site, "nowhere"));
    expect(allRecords()).toEqual([]);
    vi.stubEnv("MEDIA_SITE", site);
    const r = withRun(
      emptyRecord("album", true),
      "media app: new",
      [],
      new Date("2026-12-15T10:00:00.123Z"),
    );
    expect(r.runs).toEqual([{ at: "2026-12-15T10:00:00Z", command: "media app: new" }]);
    expect(recordText("studio/albums/x", { ...r, order: "name" })).toBe(
      '# studio/albums/x: its files and history, written by the Site manager.\nkind: album\ndraft: true\norder: name\nnext: 1\nfiles: []\nruns:\n  - at: "2026-12-15T10:00:00Z"\n    command: "media app: new"\n',
    );
    expect(
      quoteAmbiguous(new Document({ a: "yes", b: "2026-01-02", c: "2026", d: 1 })).toString(),
    ).toBe('a: yes\nb: "2026-01-02"\nc: "2026"\nd: 1\n');
    expect(itemOf("/lab/projects/desk/")).toEqual({
      kind: "project",
      slug: "desk",
      path: "lab/projects/desk",
    });
    expect(siteDir()).toBe(site);
    vi.unstubAllEnvs();
    expect(siteDir()).toMatch(/apps\/web$/);
  });

  test("tag lists in a settings file with none", () => {
    writeFileSync(join(site, "src/content/site.yaml"), "# settings\nlabels:\n  orgs: [a]\n");
    expect(readTagLists()).toEqual({ what: [], who: [], scene: [] });
    writeTagLists({ what: ["seal"], who: [], scene: [] });
    expect(readFileSync(join(site, "src/content/site.yaml"), "utf8")).toBe(
      "# settings\nlabels:\n  orgs: [a]\n  media:\n    who: []\n    what:\n      - seal\n    scene: []\n",
    );
    expect(labelValues("orgs")).toEqual(["a"]);
    expect(labelValues("recipes.course")).toEqual([]);
    rmSync(join(site, "src/content/site.yaml"));
    expect(labelValues("orgs")).toEqual([]);
  });
});
