// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The albums the drop-down lists, cloud first, and one album with its folders. On a scratch copy
// of the site.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Gallery } from "@markurtz/media-contract/gallery";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Cloud, listAlbums, showAlbum, titleOf } from "../../../../src/app/albums/list.ts";
import { checkLocal, EMPTY } from "../../../../src/app/albums/local.ts";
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
      cover: 1,
      next: 2,
      files: [imageEntry(1)],
    });
    putRecord(site, "lab/projects/coffee-table", { kind: "project" });
    putRecord(site, "lab/recipes/garlic-noodles", { kind: "recipe" });
    putRecord(site, "professional/research/a-paper", { kind: "paper" });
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
      cover: { album: ANT, entry: "1" },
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
            own("project", "bench", join(site, "nowhere.md")),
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
    const held = join(site, "held.md");
    writeFileSync(held, "---\ntitle: Held\ndraft: true\n---\n");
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
      cloudWith({}, { items: [own("project", "bench", join(site, "nowhere.md"))] }),
      "lab/projects/bench",
    );
    expect(bench).toMatchObject({ empty: true, draft: false, attached: [] });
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
          { path: "/drive/ant" },
        ],
      },
    });
    const album = await showAlbum(local, cloudWith({}), ANT);
    expect(album.attached).toEqual([
      { path: join(pics, "Day 2"), select: "every file", skip: ["a.jpg"], state: "connected" },
      { path: "/drive/ant", skip: [], state: "offline" },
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
