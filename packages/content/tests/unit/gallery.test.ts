// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's page: its photos as compose() reads them, the page a share sees, and the
// page read from gallery.json and checked.
import type { Photo } from "@markurtz/media-contract/gallery";
import { describe, expect, test } from "vitest";
import { readGalleryPage } from "../../src/checks";
import { galleryItem, pageForPhotos } from "../../src/gallery";
import { galleryPageSchema } from "../../src/schema";

const photo = (id: string, part: string, extra: Partial<Photo> = {}): Photo => ({
  id,
  taken: `2026-06-14T${part === "a" ? "14" : "16"}:0${id.slice(1)}:00`,
  w: 3000,
  h: 2000,
  part,
  delivery: "1",
  file: `IMG_${id}.jpg`,
  ...extra,
});

const PHOTOS: Photo[] = [
  photo("p1", "a", { who: ["Alex"], where: "Lakeside" }),
  photo("p2", "a", { scene: ["Getting ready|Rings"], h: 4000 }),
  photo("p3", "b", { what: ["Candid"], film: { copies: [1080], duration: "0:30" } }),
  photo("p4", "b", { scene: ["Ceremony|Vows"] }),
];

describe("galleryItem", { tags: ["smoke"] }, () => {
  test("a photo reads as its id, kind, time, file name, part, shape, town and tags", () => {
    expect(galleryItem(PHOTOS[0] as Photo)).toEqual({
      id: "p1",
      kind: "photo",
      taken: "2026-06-14T14:01:00",
      name: "IMG_p1.jpg",
      part: "a",
      portrait: false,
      place: { town: "Lakeside" },
      who: ["Alex"],
    });
    expect(galleryItem(PHOTOS[1] as Photo)).toMatchObject({ portrait: true });
    expect(galleryItem(PHOTOS[2] as Photo)).toMatchObject({ kind: "film", what: ["Candid"] });
    expect(galleryItem(PHOTOS[3] as Photo)).toMatchObject({ scene: ["Ceremony|Vows"] });
  });
});

describe("pageForPhotos", { tags: ["sanity"] }, () => {
  const page = galleryPageSchema.parse({
    top: { layout: "side", covers: ["p4", "p1"] },
    intro: "Welcome!",
    sections: [
      { id: "rings", title: "The rings", rule: { scene: ["Getting ready|Rings"] } },
      { id: "picked", rule: { items: ["p1", "p3"] } },
      { id: "vows", rule: { scene: ["Ceremony|Vows"] } },
    ],
    blocks: [
      { id: "before-p2", type: "note", text: "Rings", at: { before: "p2" } },
      { id: "after-p1", type: "text", text: "Alex", at: { after: "p1" } },
      { id: "rings-end", type: "text", text: "Done", at: { end: "rings" } },
      { id: "picked-start", type: "text", text: "Picked", at: { start: "picked" } },
      { id: "vows-place", type: "place", places: { section: "vows" }, at: { start: "picked" } },
      { id: "town", type: "place", places: "page", at: { time: "2026-06-14T15:00" } },
    ],
  });

  test("the whole gallery keeps the whole page", () => {
    expect(pageForPhotos(page, PHOTOS, PHOTOS)).toEqual(page);
  });

  test("a share keeps nothing tied to the photos it leaves out, and no welcome note", () => {
    const shared = pageForPhotos(page, [PHOTOS[0] as Photo], PHOTOS);
    expect(shared.top).toEqual({ layout: "side", covers: ["p1"] });
    expect(shared).not.toHaveProperty("intro");
    expect(shared.sections).toEqual([{ id: "picked", rule: { items: ["p1"] } }]);
    // The block at 15:00 sits by p2, in the rings section, which this share doesn't keep.
    expect(shared.blocks.map((b) => b.id)).toEqual(["after-p1", "picked-start"]);
  });

  test("a section whose picked photos all left goes, with the blocks at its edges", () => {
    const shared = pageForPhotos(page, [PHOTOS[1] as Photo], PHOTOS);
    expect(shared.sections.map((s) => s.id)).toEqual(["rings"]);
    expect(shared.blocks.map((b) => b.id)).toEqual(["before-p2", "rings-end", "town"]);
  });

  test("a section's picks narrow to the photos left, and its other parts stay without them", () => {
    const both = galleryPageSchema.parse({
      sections: [{ id: "mixed", rule: { scene: ["Getting ready|Rings"], items: ["p3"] } }],
    });
    expect(pageForPhotos(both, [PHOTOS[1] as Photo], PHOTOS).sections).toEqual([
      { id: "mixed", rule: { scene: ["Getting ready|Rings"] } },
    ]);
    expect(pageForPhotos(both, [PHOTOS[2] as Photo], PHOTOS).sections).toEqual([
      { id: "mixed", rule: { scene: ["Getting ready|Rings"], items: ["p3"] } },
    ]);
  });

  test("a written section keeps its picks shared, and goes with its last one", () => {
    const picks = galleryPageSchema.parse({
      flow: "written",
      sections: [
        { id: "best", title: "Best", rule: { items: ["p1"] } },
        { id: "none", title: "None" },
      ],
    });
    expect(pageForPhotos(picks, [PHOTOS[0] as Photo], PHOTOS).sections.map((s) => s.id)).toEqual([
      "best",
    ]);
    expect(pageForPhotos(picks, [PHOTOS[1] as Photo], PHOTOS).sections).toEqual([]);
  });

  test("a block at a time stays only with a photo in the part of the day it sits in", () => {
    // 15:00 sits by p2, the last photo before it that day, in the rings section.
    expect(pageForPhotos(page, [PHOTOS[3] as Photo], PHOTOS).blocks.map((b) => b.id)).toEqual([]);
    const early = galleryPageSchema.parse({
      blocks: [
        { id: "dawn", type: "note", text: "Early", at: { time: "2026-06-14T09:00" } },
        { id: "other-day", type: "note", text: "Later", at: { time: "2026-06-15T09:00" } },
      ],
    });
    // Before the day's first photo it sits by that photo; on a day with no photos it sits by the
    // last one taken before it, as the page itself lays it out.
    expect(pageForPhotos(early, [PHOTOS[0] as Photo], PHOTOS).blocks.map((b) => b.id)).toEqual([
      "dawn",
    ]);
    expect(pageForPhotos(early, [PHOTOS[2] as Photo], PHOTOS).blocks.map((b) => b.id)).toEqual([
      "other-day",
    ]);
  });

  test("a note about a section the share drops goes with it, though a shared photo is in the same part", () => {
    const photos = [photo("p1", "a", { scene: ["Vows"] }), photo("p2", "a")];
    const vows = galleryPageSchema.parse({
      sections: [{ id: "vows", title: "Vows", rule: { scene: ["Vows"] } }],
      blocks: [
        { id: "about", type: "note", text: "About the vows", at: { time: "2026-06-14T14:01:30" } },
      ],
    });
    const shared = pageForPhotos(vows, [photos[1] as Photo], photos);
    expect(shared.sections).toEqual([]);
    expect(shared.blocks).toEqual([]);
    // Shared with the section's own photo, the note stays.
    expect(pageForPhotos(vows, [photos[0] as Photo], photos).blocks.map((b) => b.id)).toEqual([
      "about",
    ]);
  });

  test("two photos taken at the same time are ordered by id, as the page orders them", () => {
    const at = "2026-06-14T14:00:00";
    // Given out of order: the later id is the one a block at that time sits by.
    const photos = [photo("p9", "b", { taken: at }), photo("p1", "a", { taken: at })];
    const note = galleryPageSchema.parse({
      blocks: [{ id: "n", type: "note", text: "Then", at: { time: at } }],
    });
    expect(pageForPhotos(note, [photos[0] as Photo], photos).blocks.map((b) => b.id)).toEqual([
      "n",
    ]);
    expect(pageForPhotos(note, [photos[1] as Photo], photos).blocks).toEqual([]);
  });

  test("a share with none of the covers keeps the layout only, and one with no top has none", () => {
    expect(pageForPhotos(page, [PHOTOS[2] as Photo], PHOTOS).top).toEqual({ layout: "side" });
    const bare = galleryPageSchema.parse({});
    expect(pageForPhotos(bare, [PHOTOS[2] as Photo], PHOTOS)).not.toHaveProperty("top");
  });

  const written = galleryPageSchema.parse({
    flow: "written",
    sections: [
      { id: "day", title: "The day", text: "All about the vows" },
      { id: "night", title: "The night" },
    ],
    blocks: [
      { id: "hello", type: "text", text: "The whole day, start to end" },
      { id: "run", type: "media", items: ["p1", "p4"] },
      { id: "gone", type: "media", items: ["p3"], at: { end: "day" } },
      { id: "day-words", type: "note", text: "Vows at four", at: { start: "day" } },
      { id: "late", type: "media", items: ["p2"], at: { start: "night" } },
    ],
  });

  test("a written page shared whole keeps every section and block", () => {
    expect(pageForPhotos(written, PHOTOS, PHOTOS)).toEqual(written);
  });

  test("a written page's runs of media narrow or go, and a section goes with its last photo", () => {
    const shared = pageForPhotos(written, [PHOTOS[1] as Photo, PHOTOS[3] as Photo], PHOTOS);
    expect(shared.sections.map((s) => s.id)).toEqual(["night"]);
    expect(shared.blocks).toEqual([
      { id: "run", type: "media", items: ["p4"] },
      { id: "late", type: "media", items: ["p2"], at: { start: "night" } },
    ]);
  });
});

describe("readGalleryPage", { tags: ["sanity"] }, () => {
  test("no page reads as an empty one", () => {
    expect(readGalleryPage({ photos: PHOTOS })).toEqual({
      page: { flow: "time", sections: [], blocks: [] },
    });
  });

  test("a page that passes is read", () => {
    const read = readGalleryPage({
      photos: PHOTOS,
      page: { intro: "Hi", blocks: [{ id: "n", type: "note", text: "x", at: { after: "p2" } }] },
    });
    expect(read.page?.blocks[0]).toMatchObject({ id: "n", type: "note" });
  });

  test("a page its schema refuses, or that names photos it doesn't have or links to the site, is not", () => {
    expect(readGalleryPage({ photos: PHOTOS, page: { nope: 1 } }).issues).toEqual([
      'page: Unrecognized key: "nope"',
    ]);
    expect(
      readGalleryPage({
        photos: PHOTOS,
        page: { top: { covers: ["p9"] }, intro: "[me](https://dev.markurtz.com/)" },
      }).issues,
    ).toEqual([
      "top.covers: media.yaml has no item p9",
      "intro: a client gallery links nowhere in the public or dev site (https://dev.markurtz.com/)",
    ]);
  });
});
