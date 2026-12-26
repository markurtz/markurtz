// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Where a gallery's files live in the bucket, and the part of a gallery one link sees.
import { describe, expect, test } from "vitest";
import { FILM_COPIES } from "../../src/files";
import { GALLERY_ID } from "../../src/token";
import {
  DOWNLOADS,
  downloadKey,
  downloadName,
  downloadsOf,
  entryFiles,
  filmCopyOf,
  keys,
  PHOTO_ID,
  viewOf,
  zipName,
  type Gallery,
  type Photo,
} from "../../src/gallery";

const photo = (id: string, part: string, delivery: string) =>
  ({ id, part, delivery, taken: "2026-06-14T14:00:00", w: 3, h: 2, file: `${id}.jpg` }) as const;

const GALLERY: Gallery = {
  id: "sample",
  title: "Alex and Sam",
  date: "2026-06-14",
  cover: "p1",
  parts: [
    { id: "ready", title: "Getting ready" },
    { id: "party", title: "Party" },
  ],
  deliveries: [
    { id: "1", date: "2026-06-20" },
    { id: "2", date: "2026-07-01" },
  ],
  photos: [photo("p1", "ready", "1"), photo("p2", "ready", "1"), photo("p3", "party", "2")],
};

describe("keys", { tags: ["sanity"] }, () => {
  test("every file sits under its gallery's folder", () => {
    expect(keys.gallery("sample")).toBe("galleries/sample/gallery.json");
    expect(keys.size("sample", "web", "p1")).toBe("galleries/sample/web/p1.webp");
    expect(keys.size("sample", "crop", "p1")).toBe("galleries/sample/crop/p1.jpg");
    expect(keys.original("sample", "p1")).toBe("galleries/sample/original/p1");
    expect(keys.zip("sample", "screen")).toBe("galleries/sample/all.zip");
    expect(keys.zip("sample", "share")).toBe("galleries/sample/share.zip");
  });

  test("a gallery's two zips are named by its id, the Share one marked like its photos", () => {
    expect(zipName("sample", "screen")).toBe("sample.zip");
    expect(zipName("sample", "share")).toBe("sample-2048.zip");
  });

  test.each(["", "../gallery", "a/b", "P1", "-p", "p".repeat(65)])("%j is no photo id", (id) => {
    expect(PHOTO_ID.test(id)).toBe(false);
  });
});

describe("viewOf", { tags: ["sanity"] }, () => {
  test("no set is the whole gallery", () => {
    expect(viewOf(GALLERY)).toBe(GALLERY);
  });

  test("a set keeps only its photos, with the parts and deliveries they need", () => {
    const view = viewOf(GALLERY, ["p3"]);
    expect(view.photos.map((p) => p.id)).toEqual(["p3"]);
    expect(view.parts.map((p) => p.id)).toEqual(["party"]);
    expect(view.deliveries.map((d) => d.id)).toEqual(["2"]);
    expect(view.cover).toBe("p3");
  });

  test("the cover stays when the set has it, and a set with no photo left keeps the name of it", () => {
    expect(viewOf(GALLERY, ["p2", "p1"]).cover).toBe("p1");
    expect(viewOf(GALLERY, ["gone"])).toMatchObject({ cover: "p1", photos: [], parts: [] });
  });

  test("a cover the gallery no longer holds gives way to the first photo shown", () => {
    const stale: Gallery = { ...GALLERY, cover: "gone" };
    expect(viewOf(stale, ["gone", "p2"])).toMatchObject({ cover: "p2", photos: [{ id: "p2" }] });
  });

  test("a set keeps the pins of its own towns only", () => {
    const pinned: Gallery = {
      ...GALLERY,
      photos: [
        { ...photo("p1", "ready", "1"), where: "Lakeside" },
        { ...photo("p2", "ready", "1"), where: "Hilltop" },
        photo("p3", "party", "2"),
      ],
      places: {
        Lakeside: { pin: [42.1, -71.2], country: "United States" },
        Hilltop: { pin: [42.3, -71.4] },
      },
    };
    expect(viewOf(pinned, ["p1", "p3"]).places).toEqual({
      Lakeside: { pin: [42.1, -71.2], country: "United States" },
    });
    expect(viewOf(pinned, ["p3"]).places).toEqual({});
    expect(viewOf(GALLERY, ["p1"])).not.toHaveProperty("places");
  });
});

describe("films", { tags: ["sanity"] }, () => {
  const still: Photo = { id: "p1", taken: "", w: 3, h: 2, part: "a", delivery: "1", file: "a.jpg" };
  const film: Photo = {
    ...still,
    id: "f1",
    file: "f.mov",
    film: { copies: [1080, 2160], duration: "0:30" },
  };

  test("name their copies in the bucket and in a link's address", () => {
    expect(keys.film("g", "f1", 2160)).toBe("galleries/g/film/f1-2160p.mp4");
    expect(filmCopyOf(film, "film-1080")).toBe(1080);
    expect(filmCopyOf(film, "film-2160")).toBe(2160);
    expect(filmCopyOf(film, "film-720")).toBeUndefined();
    expect(filmCopyOf(still, "film-1080")).toBeUndefined();
  });

  test("an HDR photo's entry adds its HDR viewer and grid copies, before its downloads", () => {
    expect(keys.hdr("g", "p1")).toBe("galleries/g/web-hdr/p1.jpg");
    expect(entryFiles("g", { ...still, hdr: true }).slice(-4)).toEqual([
      "galleries/g/web-hdr/p1.jpg",
      "galleries/g/thumb-hdr/p1.jpg",
      "galleries/g/share/p1.jpg",
      "galleries/g/screen/p1.jpg",
    ]);
  });

  test("an entry's files: its sizes and original, and a film's copies", () => {
    expect(entryFiles("g", still)).toEqual([
      "galleries/g/original/p1",
      "galleries/g/thumb/p1.webp",
      "galleries/g/web/p1.webp",
      "galleries/g/crop/p1.jpg",
      "galleries/g/share/p1.jpg",
      "galleries/g/screen/p1.jpg",
    ]);
    expect(entryFiles("g", film).slice(-2)).toEqual([
      "galleries/g/film/f1-1080p.mp4",
      "galleries/g/film/f1-2160p.mp4",
    ]);
    expect(entryFiles("g", { ...still, print: { file: "p1.tif", bytes: 9 } }).at(-1)).toBe(
      "galleries/g/print/p1.tif",
    );
  });

  test("a photo's downloads: small, full size, and its print file when it has one", () => {
    const print = { ...still, file: "IMG_1.JPG", print: { file: "IMG_1.tif", bytes: 9 } };
    expect(downloadsOf(still)).toEqual(["share", "screen"]);
    expect(downloadsOf(print)).toEqual(["share", "screen", "print"]);
    expect(downloadsOf(film)).toEqual([]);
    expect(DOWNLOADS.map((d) => downloadKey("g", "p1", d))).toEqual([
      "galleries/g/share/p1.jpg",
      "galleries/g/screen/p1.jpg",
      "galleries/g/print/p1.tif",
    ]);
    expect(DOWNLOADS.map((d) => downloadName(print, d))).toEqual([
      "IMG_1-2048.jpg",
      "IMG_1.jpg",
      "IMG_1.tif",
    ]);
  });

  test("a download's name: no print file for a photo without one, and a dotfile keeps its name", () => {
    expect(() => downloadName(still, "print")).toThrow(`photo ${still.id} has no print file`);
    expect(downloadName({ ...still, file: ".hidden" }, "screen")).toBe(".hidden.jpg");
    expect(downloadName({ ...still, file: "a.b.JPG" }, "share")).toBe("a.b-2048.jpg");
    expect(downloadName({ ...still, file: "plain" }, "screen")).toBe("plain.jpg");
  });

  test("a gallery's film copies and ids follow the site's own rules", () => {
    // Every copy the site makes of a film is one a gallery's film names, and no other.
    for (const copy of FILM_COPIES)
      expect(
        filmCopyOf({ ...film, film: { copies: [copy], duration: "0:30" } }, `film-${copy}`),
      ).toBe(copy);
    expect(PHOTO_ID).toBe(GALLERY_ID);
  });
});
