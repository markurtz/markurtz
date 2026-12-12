// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Where a gallery's files live in the bucket, and the part of a gallery one link sees.
import { describe, expect, test } from "vitest";
import { keys, PHOTO_ID, viewOf, type Gallery } from "../../src/gallery";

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
    expect(keys.zip("sample")).toBe("galleries/sample/all.zip");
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
});
