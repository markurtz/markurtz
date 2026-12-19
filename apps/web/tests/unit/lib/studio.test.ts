// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's addresses and lines, its trip days, and an album's tags from its photos.
import { describe, expect, test } from "vitest";
import { content, type Media, type Work } from "../../../src/lib/content";
import { absolute } from "../../../src/lib/config";
import { COMING_SOON } from "../../../src/lib/content";
import { pageContext } from "../../../src/lib/html";
import {
  albumTags,
  comingSoon,
  itemAlt,
  itemDescription,
  itemLinks,
  itemName,
  itemPath,
  itemRecord,
  itemSlug,
  itemTitle,
  photoAlt,
  photoCount,
  storyDays,
  photosFirst,
  studioItemsOf,
  workDescription,
  workMeta,
  workPath,
  workWhen,
  photoDetails,
} from "../../../src/lib/studio";
import { buildWork } from "../../helpers/builders";
import { withEnv } from "@markurtz/testing/env";

const photo = (key: string, tags?: Media["images"][number]["tags"]): Media["images"][number] => ({
  key,
  width: 10,
  height: 10,
  widths: [10],
  version: "00000000",
  alt: key,
  license: "CC BY-NC 4.0",
  ...(tags ? { tags } : {}),
});

describe("album tags", { tags: ["sanity"] }, () => {
  test("an album's tag set is exactly the tags its photos and film use", () => {
    const media: Media = {
      images: [
        photo("studio/a/01", { what: ["penguin", "glacier"], who: ["Mark Kurtz"] }),
        photo("studio/a/02", { what: ["penguin"], scene: ["wildlife"] }),
        photo("studio/a/03"),
        // Not in the album, so its tags are not either.
        photo("studio/b/01", { what: ["aurora"] }),
      ],
      films: [
        {
          key: "studio/a/film",
          width: 10,
          height: 10,
          copies: [1080],
          tags: { scene: ["expedition"] },
        },
      ],
    };
    const album = {
      ...(content.studio[0] as Work),
      photos: ["studio/a/01", "studio/a/02", "studio/a/03"],
      film: { key: "studio/a/film", dur: "0:12" },
    };
    expect(albumTags(album, media)).toEqual({
      what: ["glacier", "penguin"],
      who: ["Mark Kurtz"],
      scene: ["expedition", "wildlife"],
    });
  });

  test("an album with no tagged photos has empty groups", () => {
    const album = { ...(content.studio[0] as Work), photos: [], film: undefined };
    expect(albumTags(album, content.media)).toEqual({ what: [], who: [], scene: [] });
  });
});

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

  test("a photo's address keeps its permanent number, whatever its place in the album", () => {
    const kept = buildWork({ photos: ["studio/albums/an-album/07", "studio/albums/an-album/02"] });
    expect(itemPath(kept, 1)).toBe(`${workPath(kept)}07/`);
    expect(itemPath(kept, 2)).toBe(`${workPath(kept)}02/`);
    expect(itemSlug(kept, "film")).toBe("film");
  });
});

describe("a work's lines", { tags: ["sanity"] }, () => {
  test.each([
    ["photos", buildWork({ photos: ["a", "b"] }), "A place · Jan 1–7, 2024 · 2 photos"],
    ["one photo", buildWork({ photos: ["a"], area: "Short" }), "A place · Jan 1–7, 2024 · 1 photo"],
    [
      "a film",
      buildWork({ photos: ["a", "b"], film: { key: "k", dur: "1:00" } }),
      "A place · Jan 1–7, 2024 · Film and 2 photos",
    ],
    ["a YouTube work", buildWork({ yt: "abc" }), "A place · Jan 1–7, 2024 · Film"],
    [
      "coming soon",
      buildWork({ photos: [COMING_SOON] }),
      "A place · Jan 1–7, 2024 · No photos posted yet",
    ],
  ])("%s", (_name, work, meta) => {
    expect(workMeta(work)).toBe(meta);
    expect(workWhen(work)).toBe("Jan 1–7, 2024");
  });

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

describe("a trip's days", { tags: ["sanity"] }, () => {
  const taken: Record<string, string> = {
    a: "2024-12-28T09:00:00-03:00",
    b: "2024-12-28T08:00:00-03:00",
    c: "2024-12-30T23:30:00-03:00",
  };
  const takenOf = (key: string): string | undefined => taken[key];

  test("photos go under their capture day, in time order, numbered from the first day", () => {
    const days = storyDays(["a", "b", "c", "d", "e", "f"], 1, takenOf);
    expect(days.map((d) => [d.id, d.label, d.sub, d.at])).toEqual([
      ["day-1", "Day 1", "2 photos", 0],
      ["day-3", "Day 3", "1 photo", 1 / 3],
      ["day-4", "Day 4", "2 photos", 2 / 3],
      ["day-5", "Day 5", "1 photo", 1],
    ]);
    expect(days[0]?.items).toEqual([
      { key: "b", n: 2 },
      { key: "a", n: 1 },
    ]);
    expect(days.at(-1)?.items).toEqual([{ key: "f", n: 6 }]);
  });

  test("a trip across time zones numbers days by each photo's own date, never Day 0", () => {
    const times: Record<string, string> = {
      // Earliest instant, but already the 2nd where it was taken.
      tokyo: "2025-03-02T08:00:00+09:00",
      // Later instant, still the 1st in Hawaii.
      hawaii: "2025-03-01T20:00:00-10:00",
      home: "2025-03-03T12:00:00",
    };
    const days = storyDays(["tokyo", "hawaii", "home"], 1, (k) => times[k]);
    expect(days.map((d) => [d.label, d.items.map((i) => i.key)])).toEqual([
      ["Day 1", ["hawaii"]],
      ["Day 2", ["tokyo"]],
      ["Day 3", ["home"]],
    ]);
  });

  test("a time with no offset sorts as UTC, whatever the build machine's zone", () => {
    withEnv({ TZ: "America/New_York" });
    const times: Record<string, string> = { a: "2025-03-01T10:00:00", b: "2025-03-01T11:00:00Z" };
    expect(storyDays(["b", "a"], 1, (k) => times[k])[0]?.items.map((i) => i.key)).toEqual([
      "a",
      "b",
    ]);
  });

  test("with no capture times, photos go two to a day, and one day sits at the start", () => {
    expect(storyDays(["x", "y", "z"], 0, () => undefined).map((d) => d.items.length)).toEqual([
      2, 1,
    ]);
    expect(storyDays(["x"], 0, () => undefined)[0]?.at).toBe(0);
  });

  test("coming soon is one day with the placeholder", () => {
    expect(storyDays([COMING_SOON], 4)).toEqual([
      {
        id: "day-1",
        label: "No photos posted yet",
        sub: "",
        at: 0,
        items: [{ key: COMING_SOON, n: 4 }],
      },
    ]);
  });

  test("by default the times come from the media records", () => {
    const timed = content.media.images.find((i) => i.taken);
    expect(timed).toBeDefined();
    expect(storyDays([timed?.key ?? ""], 1)[0]?.label).toBe("Day 1");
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
