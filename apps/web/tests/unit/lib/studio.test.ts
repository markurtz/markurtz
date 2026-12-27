// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Studio's addresses and lines, its trip days, and an album's tags from its photos.
import { describe, expect, test } from "vitest";
import type { Media } from "../../../src/lib/content";
import { absolute } from "../../../src/lib/config";
import { COMING_SOON, content } from "../../../src/lib/content";
import { pageContext } from "../../../src/lib/html";
import {
  comingSoon,
  itemAlt,
  itemDescription,
  itemLinks,
  itemMedia,
  itemName,
  itemPath,
  itemRecord,
  itemTitle,
  photoAlt,
  photoCount,
  photosFirst,
  studioItemPaths,
  studioItemsOf,
  workDescription,
  workPath,
  photoDetails,
} from "../../../src/lib/studio";
import { buildWork } from "../../helpers/builders";

describe("photosFirst", { tags: ["sanity"] }, () => {
  test("puts albums with something to show first, keeping each group's order", () => {
    const soon1 = buildWork({ slug: "s1", photos: [COMING_SOON] });
    const real1 = buildWork({ slug: "r1", photos: ["a"] });
    const soon2 = buildWork({ slug: "s2", photos: [COMING_SOON] });
    const real2 = buildWork({ slug: "r2", photos: [], yt: "abc" });
    expect(photosFirst([soon1, real1, soon2, real2], (w) => w).map((w) => w.slug)).toEqual([
      "r1",
      "r2",
      "s1",
      "s2",
    ]);
  });
});

describe("a work's items and addresses", { tags: ["sanity"] }, () => {
  const three = buildWork({ photos: ["a", "b", "c"] });
  const film = buildWork({ photos: ["a"], film: { key: "studio/an-album/film", dur: "1:00" } });

  test.each([
    ["photos only", three, [1, 2, 3]],
    ["a film comes first", film, ["film", 1]],
    ["a YouTube work has no items", buildWork({ yt: "abc", photos: ["a"] }), []],
    ["an album with nothing uploaded has no items", buildWork({ photos: [COMING_SOON] }), []],
  ])("%s", (_name, work, items) => {
    expect(studioItemsOf(work)).toEqual(items);
  });

  test("an item's page, embed page and link from another page", () => {
    const album = workPath(three);
    expect(album).toBe(`studio/albums/${three.slug}/`);
    expect(itemPath(three, 2)).toBe(`${album}2/`);
    expect(itemLinks(pageContext(album), three)("film")).toEqual({
      page: absolute(`${album}film/`),
      embed: absolute(`embed/${album}film/`),
      local: pageContext(album).href(`${album}film/`),
    });
  });

  test("an item's film and photo key: one of the two, by which it is", () => {
    expect(itemMedia(film, "film")).toEqual({ film: film.film, key: undefined });
    expect(itemMedia(film, 1)).toEqual({ film: undefined, key: "a" });
    expect(itemMedia(three, 3)).toEqual({ film: undefined, key: "c" });
  });

  test("every item of every work has a path, addressed by its album and its own part", () => {
    const paths = studioItemPaths();
    const expected = content.studio.flatMap((s) =>
      studioItemsOf(s).map((which) => itemPath(s, which)),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(paths.map((p) => `studio/albums/${p.params.slug}/${p.params.which}/`)).toEqual(expected);
    expect(new Set(expected).size).toBe(expected.length);
    for (const { params, props } of paths) {
      expect(props.s.slug).toBe(params.slug);
      expect(itemPath(props.s, props.which)).toBe(`${workPath(props.s)}${params.which}/`);
    }
  });

  test("a photo's address keeps its permanent number, whatever its place in the album", () => {
    const kept = buildWork({ photos: ["studio/albums/an-album/07", "studio/albums/an-album/02"] });
    expect(itemPath(kept, 1)).toBe(`${workPath(kept)}07/`);
    expect(itemPath(kept, 2)).toBe(`${workPath(kept)}02/`);
    expect(itemPath(kept, "film")).toBe(`${workPath(kept)}film/`);
  });
});

describe("a work's lines", { tags: ["sanity"] }, () => {
  test("only a lone coming-soon photo is coming soon", () => {
    expect(comingSoon(buildWork({ photos: [COMING_SOON] }))).toBe(true);
    expect(comingSoon(buildWork({ photos: [COMING_SOON, "a"] }))).toBe(false);
    expect(photoCount(buildWork({ photos: [] }))).toBe("0 photos");
  });

  test.each([
    [
      { place: "The Antarctic Peninsula" },
      "An album: moments from my trip to the Antarctic Peninsula.",
    ],
    [
      { place: "South and west Iceland" },
      "An album: moments from my trip to south and west Iceland.",
    ],
    [{ place: "Nevada", manyTrips: true }, "An album: moments from Nevada."],
  ])("described as %j", (more, line) => {
    expect(workDescription(buildWork(more))).toBe(line);
  });

  test("each item's name, title, description and alt text", () => {
    const s = buildWork({ title: "**Ice**", place: "**South**", photos: ["a", "b", "c"] });
    expect(photoAlt(s, 2)).toBe("**Ice**, photo 2 of 3");
    expect([itemName(s, "film"), itemName(s, 2)]).toEqual(["Film", "Photo 2 of 3"]);
    expect([itemTitle(s, "film"), itemTitle(s, 2)]).toEqual(["**Ice**, film", "**Ice**, photo 2"]);
    expect([itemDescription(s, "film"), itemDescription(s, 2)]).toEqual([
      "A film from Ice, South.",
      "Photo 2 of 3 from Ice, South.",
    ]);
    expect([itemAlt(s, "film"), itemAlt(s, 3)]).toEqual(["**Ice** film", "**Ice**, photo 3 of 3"]);
  });

  test("a photo's or film's headline is its title, and its record is its photo's or film's", () => {
    const s = buildWork({ photos: ["a", "b"], film: { key: "f", dur: "1:00" } });
    const media = {
      images: [{ key: "b", headline: "The leap" }] as unknown as Media["images"],
      films: [{ key: "f", headline: "Ice in motion" }] as unknown as Media["films"],
    };
    expect(itemTitle(s, 2, media)).toBe("The leap");
    expect(itemTitle(s, "film", media)).toBe("Ice in motion");
    expect(itemTitle(s, 1, media)).toMatch(/, photo 1$/);
    expect(itemRecord(s, 2, media)?.key).toBe("b");
    expect(itemRecord(buildWork({ photos: ["a"] }), "film", media)).toBeUndefined();
  });
});

describe("how a photo was taken", { tags: ["sanity"] }, () => {
  test("the day where it was taken, then the camera, lens and settings", () => {
    expect(
      photoDetails({
        taken: "2024-12-28T23:25:01-03:00",
        camera: "Canon EOS R8",
        lens: "RF24-240mm F4-6.3 IS USM",
        exposure: { focal: 240, aperture: 6.3, shutter: "1/500", iso: 400 },
      }),
    ).toEqual([
      "Dec 28, 2024",
      "Canon EOS R8",
      "RF24-240mm F4-6.3 IS USM",
      "240 mm",
      "f/6.3",
      "1/500 s",
      "ISO 400",
    ]);
  });

  test("a long exposure reads in seconds, and what's unknown is left out", () => {
    expect(photoDetails({ camera: "Canon EOS R8", exposure: { shutter: "2s" } })).toEqual([
      "Canon EOS R8",
      "2 s",
    ]);
    expect(photoDetails({})).toEqual([]);
    expect(photoDetails(undefined)).toEqual([]);
  });
});
