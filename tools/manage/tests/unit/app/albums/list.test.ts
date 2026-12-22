// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The albums the drop-down lists, cloud first, and one album with its folders. On a scratch copy
// of the site.
import { mkdirSync, writeFileSync } from "node:fs";
import { type ItemKind, itemPath } from "@markurtz/media-contract/records";
import { join } from "node:path";
import type { Gallery } from "@markurtz/media-contract/gallery";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  type Cloud,
  listAlbums,
  showAlbum,
  titleOf,
  treeOf,
} from "../../../../src/app/albums/list.ts";
import { checkLocal, EMPTY } from "../../../../src/app/albums/local.ts";
import { editFacts } from "../../../../src/catalog/items.ts";
import { allRecords } from "../../../../src/catalog/records.ts";
import { scratch } from "../../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A client gallery with photos. */
const gallery = (id: string, photos: number): Gallery =>
  ({
    id,
    title: "Lee's party",
    date: "2026-06-14",
    cover: "p1",
    parts: [],
    deliveries: [],
    photos: Array.from({ length: photos }, (_, i) => ({ id: `p${i + 1}` })),
  }) as unknown as Gallery;

/** The cloud as the routes give it, with these galleries. */
const cloudWith = (
  galleries: Record<string, Gallery | Error>,
  more: Partial<Cloud> = {},
): Cloud => ({
  records: allRecords(),
  items: [],
  galleries: Object.keys(galleries),
  gallery: (id) => {
    const g = galleries[id];
    return g instanceof Error ? Promise.reject(g) : Promise.resolve(g);
  },
  ...more,
});

/** An item the site has a file for. */
const own = (kind: "album" | "project", slug: string, file: string) => ({
  item: { kind, slug, path: `${kind === "album" ? "studio/albums" : "lab/projects"}/${slug}` },
  file,
});

describe("the albums", { tags: ["smoke"] }, () => {
  test("list every item with a record and every client gallery, in sections", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 4,
      files: [
        imageEntry(1, { taken: "2024-12-28T09:00:00-03:00" }),
        imageEntry(2, { taken: "2025-01-02T09:00:00-03:00" }),
        imageEntry(3),
      ],
    });
    putRecord(site, "studio/albums/egypt-2026", {
      kind: "album",
      draft: true,
      next: 2,
      files: [imageEntry(1)],
    });
    putRecord(site, "lab/projects/coffee-table", { kind: "project" });
    putRecord(site, "lab/recipes/garlic-noodles", { kind: "recipe" });
    putRecord(site, "professional/research/a-paper", { kind: "paper" });
    // The page's first cover its record has: 9 isn't one, so 2.
    editFacts(join(site, "src/content/studio/albums/antarctica/page.yaml"), {
      "top.covers": [9, 2],
    });
    const pics = scratch();
    const local = checkLocal({
      albums: { [ANT]: [{ path: pics }], "studio/albums/iceland": [{ path: join(pics, "x") }] },
    });
    const { albums: rows, problems } = await listAlbums(
      local,
      cloudWith(
        { "lee-party": gallery("lee-party", 3), broken: new Error("no bucket") },
        {
          attention: new Map([
            [ANT, 2],
            [LEE, 0],
          ]),
        },
      ),
    );
    expect(rows.map((r) => [r.section, r.id, r.title])).toEqual([
      // Newest year first; those with no year after, by title.
      ["albums", ANT, "Silence at the Bottom of the World"],
      ["albums", "studio/albums/iceland", "iceland"],
      ["albums", "studio/albums/egypt-2026", "New Year on the Nile"],
      ["galleries", LEE, "Lee's party"],
      ["galleries", "studio/clients/broken", "broken"],
      ["projects", "lab/projects/coffee-table", expect.any(String)],
      ["recipes", "lab/recipes/garlic-noodles", expect.any(String)],
      ["research", "professional/research/a-paper", "a-paper"],
    ]);
    expect(rows[0]).toEqual({
      id: ANT,
      section: "albums",
      kind: "album",
      title: "Silence at the Bottom of the World",
      count: 3,
      draft: false,
      year: "2025",
      cover: { album: ANT, entry: "2" },
      attention: 2,
      folders: 1,
    });
    expect(rows[2]).toMatchObject({ draft: true, cover: { entry: "1" } });
    expect(rows[2]).not.toHaveProperty("year");
    // Attached to folders, with no record yet: it lists, as a draft, so its folders aren't lost.
    expect(rows[1]).toMatchObject({ count: 0, draft: true, empty: true, folders: 1 });
    expect(rows.find((r) => r.id === LEE)).toEqual({
      id: LEE,
      section: "galleries",
      kind: "gallery",
      title: "Lee's party",
      count: 3,
      draft: false,
      year: "2026",
      cover: { album: LEE, entry: "p1" },
      attention: 0,
      folders: 0,
    });
    expect(rows.find((r) => r.id === "studio/clients/broken")).toMatchObject({ count: 0 });
    expect(problems).toEqual(["studio/clients/broken: its gallery.json can't be read (no bucket)"]);
    // A record with no files has no cover.
    expect(rows.find((r) => r.id === "lab/projects/coffee-table")).not.toHaveProperty("cover");
  });

  test("every item the site has a file for lists, with nothing sent yet, once", async () => {
    putRecord(site, ANT, { kind: "album" });
    const { albums: rows } = await listAlbums(
      checkLocal({ albums: { "lab/projects/bench": [{ path: "/b" }] } }),
      cloudWith(
        {},
        {
          items: [
            own("album", "antarctica", join(site, "src/content/studio/antarctica.yaml")),
            own("project", "bench", join(site, "nowhere.yaml")),
          ],
        },
      ),
    );
    expect(rows.map((r) => r.id)).toEqual([ANT, "lab/projects/bench"]);
    expect(rows[0]).not.toHaveProperty("empty");
    // On the site already: live, titled by its file (its short name when that can't be read).
    expect(rows[1]).toEqual({
      id: "lab/projects/bench",
      section: "projects",
      kind: "project",
      title: "bench",
      count: 0,
      draft: false,
      empty: true,
      folders: 1,
    });
    // An item whose own file says draft lists as one.
    const held = join(site, "held.yaml");
    writeFileSync(held, "title: Held\ndraft: true\n");
    const drafted = await listAlbums(
      EMPTY,
      cloudWith({}, { items: [own("project", "held", held)] }),
    );
    expect(drafted.albums.find((r) => r.id === "lab/projects/held")).toMatchObject({
      title: "Held",
      draft: true,
      empty: true,
    });
    const bench = await showAlbum(
      EMPTY,
      cloudWith({}, { items: [own("project", "bench", join(site, "nowhere.yaml"))] }),
      "lab/projects/bench",
    );
    expect(bench).toMatchObject({ empty: true, draft: false, attached: [] });
  });

  test("each section in the order the site lists it by default", async () => {
    const d = scratch();
    const file = (name: string, facts: string): string => {
      const at = join(d, name);
      writeFileSync(at, facts);
      return at;
    };
    const item = (kind: ItemKind, slug: string, facts?: string) => ({
      item: { kind, slug, path: itemPath(kind, slug) },
      file: facts === undefined ? join(d, "nowhere") : file(`${kind}-${slug}.yaml`, facts),
    });
    const items = [
      // Newest first by first day; one that can't be read last.
      item("album", "old", "date: 2023-05\n"),
      item("album", "second", "date: 2025-03-01\nuntil: 2025-03-09\n"),
      item("album", "first", "date: 2025-07-04\n"),
      item("album", "lost"),
      // Projects with a part still being made come first, then newest year, then each file's order.
      item("project", "done", "date: 2025\norder: 1\n"),
      item(
        "project",
        "making",
        "date: 2019\norder: 9\nfacts:\n  code: {}\n  build:\n    status: In progress\n",
      ),
      // Recipes by course, newest first in each; an unknown course after the known ones.
      // Within a course: no group first, then by group, then newest first.
      item("recipe", "cake", "date: 2025\nfacts:\n  course: dessert\n"),
      item("recipe", "stew", "date: 2026\nfacts:\n  course: main\n  group: beef\n"),
      item("recipe", "roast", "date: 2024-02\nfacts:\n  course: main\n  group: chicken\n"),
      item("recipe", "plain", "date: 2019\nfacts:\n  course: main\n"),
      item("recipe", "mystery", "date: 2026\nfacts:\n  course: main\n  group: snack\n"),
      item("recipe", "odd", "date: 2026\nfacts:\n  course: snack\n"),
      // Posts newest first.
      item("post", "older", "date: 2020-01-02\n"),
      item("post", "newer", "date: 2024-05-06\n"),
      // One day's posts go by file name, last first.
      item("post", "same-a", "date: 2022-01-01\n"),
      item("post", "same-b", "date: 2022-01-01\n"),
      // Papers before talks, each newest first.
      item("talk", "talk", "date: 2026\norder: 1\n"),
      item("paper", "paper", "date: 2020\norder: 1\n"),
    ];
    const galleries = {
      a: { ...gallery("a", 1), date: "2024-01-01" },
      b: { ...gallery("b", 1), date: "2026-01-01" },
    };
    const { albums: rows } = await listAlbums(EMPTY, {
      ...cloudWith(galleries as Record<string, Gallery>),
      records: [],
      items,
    });
    expect(rows.map((r) => r.id.slice(r.id.lastIndexOf("/") + 1))).toEqual([
      "first",
      "second",
      "old",
      "lost",
      "b",
      "a",
      "making",
      "done",
      "plain",
      "roast",
      "stew",
      "mystery",
      "cake",
      "odd",
      "newer",
      "same-b",
      "same-a",
      "older",
      "paper",
      "talk",
    ]);
  });

  test("a gallery attached to folders with nothing sent yet lists by its name", async () => {
    const { albums: rows, problems } = await listAlbums(
      checkLocal({ albums: { [LEE]: [{ path: "/pics/lee" }] } }),
      { ...cloudWith({}), problems: ["The client galleries can't be listed: no key"] },
    );
    expect(problems).toEqual(["The client galleries can't be listed: no key"]);
    expect(rows).toEqual([
      expect.objectContaining({ id: LEE, title: "lee-party", draft: false, kind: "gallery" }),
    ]);
  });

  test("a site file that can't be read lists by its short name, and says why", async () => {
    const bad = join(site, "bad.yaml");
    writeFileSync(bad, "title: [not closed\n");
    const { albums: rows, problems } = await listAlbums(
      EMPTY,
      cloudWith({}, { items: [own("project", "bad", bad)] }),
    );
    expect(rows).toEqual([
      expect.objectContaining({ id: "lab/projects/bad", title: "bad", draft: false }),
    ]);
    expect(problems).toEqual([
      `lab/projects/bad: its site file can't be read (${bad}: Flow sequence in block collection must be sufficiently indented and end with a ] at line 2, column 1)`,
    ]);
  });

  test("a record whose first file is a download has its first picture for a cover", async () => {
    const LAB = "lab/projects/coffee-table";
    const download = {
      n: 1,
      kind: "file",
      name: "plan.3mf",
      fingerprint: "b".repeat(64),
      version: "0123abcd",
      bytes: 10,
      type: "model/3mf",
    };
    putRecord(site, LAB, { kind: "project", next: 3, files: [download, imageEntry(2)] });
    const { albums: rows } = await listAlbums(EMPTY, cloudWith({}));
    expect(rows.find((r) => r.id === LAB)).toMatchObject({ cover: { entry: "2" } });
    putRecord(site, LAB, { kind: "project", next: 3, files: [download] });
    const bare = await listAlbums(EMPTY, cloudWith({}));
    expect(bare.albums.find((r) => r.id === LAB)).not.toHaveProperty("cover");
  });

  test("an item's title is its own file's, else its short name", () => {
    expect(titleOf(ANT)).toBe("Silence at the Bottom of the World");
    expect(titleOf("studio/albums/no-such-album")).toBe("no-such-album");
    expect(titleOf("blog/posts/nothing")).toBe("nothing");
  });
});

describe("one album", { tags: ["smoke"] }, () => {
  test("shows its folders, connected or offline, and its record's rule", async () => {
    putRecord(site, ANT, { kind: "album", select: "4+ stars" });
    const pics = scratch();
    mkdirSync(join(pics, "Day 2"));
    const local = checkLocal({
      albums: {
        [ANT]: [
          { path: join(pics, "Day 2"), select: "every file", skip: ["a.jpg"] },
          { path: "/drive/ant", subfolders: false, skipFolders: ["RAW"] },
        ],
      },
    });
    const album = await showAlbum(local, cloudWith({}), ANT);
    // With no rule of its own, it takes the site's default, which Details names.
    expect(album.siteRule).toBe("3+ stars, not private");
    expect(album.attached).toEqual([
      {
        path: join(pics, "Day 2"),
        select: "every file",
        skip: ["a.jpg"],
        subfolders: true,
        skipFolders: [],
        state: "connected",
      },
      { path: "/drive/ant", skip: [], subfolders: false, skipFolders: ["RAW"], state: "offline" },
    ]);
    expect(album.select).toBe("4+ stars");
    await expect(showAlbum(local, cloudWith({}), join(pics, "Other"))).rejects.toThrow(
      "is no album",
    );
    // A gallery, read alone; an album attached to folders with nothing sent yet.
    const lee = await showAlbum(
      checkLocal({ albums: { "studio/albums/iceland": [{ path: "/i" }] } }),
      cloudWith({ "lee-party": gallery("lee-party", 3) }),
      LEE,
    );
    expect(lee).toMatchObject({ title: "Lee's party", attached: [] });
    expect(
      await showAlbum(
        checkLocal({ albums: { "studio/albums/iceland": [{ path: "/i" }] } }),
        cloudWith({}),
        "studio/albums/iceland",
      ),
    ).toMatchObject({ draft: true, attached: [{ path: "/i", state: "offline" }] });
    await expect(showAlbum(EMPTY, cloudWith({}), "studio/clients/none")).rejects.toThrow(
      "is no album",
    );
    await expect(showAlbum(EMPTY, cloudWith({}), "studio/albums/none")).rejects.toThrow(
      "studio/albums/none is no album",
    );
  });
});

describe("the folders inside a folder", { tags: ["smoke"] }, () => {
  test("each with its files, those beneath it counted too, and where one attached by itself goes", () => {
    const pics = scratch();
    const put = (file: string): void => {
      mkdirSync(join(pics, file, ".."), { recursive: true });
      writeFileSync(join(pics, file), "x");
    };
    for (const f of [
      "a.jpg",
      "a.xmp",
      "notes.txt",
      "Day 2/b.jpg",
      "Day 2/Rejects/c.CR3",
      "Day 2/Rejects/c.xmp",
      "RAW/d.CR3",
      "Lee/e.jpg",
      "Lee/Inner/f.jpg",
      ".media-cache/g.jpg",
    ])
      put(f);
    mkdirSync(join(pics, "Empty"));
    mkdirSync(join(pics, ".hidden"));
    const local = checkLocal({
      albums: { [ANT]: [{ path: pics }], [LEE]: [{ path: join(pics, "Lee") }] },
    });
    expect(treeOf(local, pics)).toEqual({
      path: pics,
      files: 1,
      subfolders: [
        { path: "Day 2", files: 2 },
        { path: "Day 2/Rejects", files: 1 },
        { path: "Empty", files: 0 },
        // Attached by itself: where it goes, and nothing beneath it.
        { path: "Lee", files: 2, attached: [LEE] },
        { path: "RAW", files: 1 },
      ],
    });
    expect(treeOf(local, "/drive/none")).toEqual({
      path: "/drive/none",
      files: 0,
      subfolders: [],
      offline: true,
    });
  });
});
