// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Photo tags as Studio shows them: a tag joins the filter at three public photos, its photos come
// grouped by album in album order, tags follow labels.yaml's order, and a tag's address is URL-safe.
// Every tag here is fixture content; the site's own photos carry none yet.
import { describe, expect, test } from "vitest";
import { labels, type Image, type Media, type Work } from "../../../src/lib/content";
import { TAG_MIN, filterTags, photoTags, tagValue } from "../../../src/lib/tags";
import { buildImage, buildWork } from "../../helpers/builders";
import { withCollections } from "../../helpers/content";

const photo = (key: string, tags: Image["tags"]): Image => buildImage({ key, tags });

/** Two albums, in Studio's order: three penguins between them, two auroras, one glacier. */
const north = buildWork({
  slug: "north",
  title: "North",
  photos: ["studio/north/01", "studio/north/02"],
});
const south = buildWork({
  slug: "south",
  title: "South",
  photos: ["studio/south/01", "studio/south/02", "studio/south/03"],
});
const media: Media = {
  images: [
    photo("studio/north/01", { subject: ["penguin", "aurora"] }),
    photo("studio/north/02", { subject: ["aurora"], people: ["Mark Kurtz"] }),
    photo("studio/south/01", { subject: ["penguin"] }),
    photo("studio/south/02", { subject: ["glacier"], theme: ["wildlife"] }),
    photo("studio/south/03", { subject: ["penguin"] }),
    // On no album, so not public: its tag counts nowhere.
    photo("studio/south/04", { subject: ["penguin", "glacier"] }),
  ],
  films: [],
};
const albums: readonly Work[] = [north, south];

/** The tags module over labels.yaml with the fixture's tags, listed in an order of their own. */
const withLabels = () =>
  withCollections(
    {
      labels: {
        ...labels,
        media: {
          subject: ["glacier", "penguin", "aurora"],
          people: ["Mark Kurtz"],
          theme: ["wildlife"],
        },
      },
    },
    () => import("../../../src/lib/tags"),
  );

describe("tagValue", { tags: ["sanity"] }, () => {
  test.each([
    ["penguin", "penguin"],
    ["Mark Kurtz", "mark-kurtz"],
    ["Northern  Lights", "northern-lights"],
    ["Zoë & José", "zoe-jose"],
    ["rock'n'roll", "rock-n-roll"],
  ])("%s sits in an address as %s", (name, value) => {
    expect(tagValue(name)).toBe(value);
  });
});

describe("photoTags", { tags: ["sanity"] }, () => {
  test("lists every tag on an album photo with its photos, in album order", async () => {
    const tags = (await withLabels()).photoTags(albums, media);
    const penguin = tags.find((t) => t.name === "penguin");
    expect(penguin?.photos.map((p) => [p.album.slug, p.n, p.key])).toEqual([
      ["north", 1, "studio/north/01"],
      ["south", 1, "studio/south/01"],
      ["south", 3, "studio/south/03"],
    ]);
  });

  test("follows labels.yaml's order within each group, subjects, then people, then themes", async () => {
    const tags = (await withLabels()).photoTags(albums, media);
    expect(tags.map((t) => `${t.group}:${t.name}`)).toEqual([
      "subject:glacier",
      "subject:penguin",
      "subject:aurora",
      "people:Mark Kurtz",
      "theme:wildlife",
    ]);
    expect(tags.find((t) => t.group === "people")?.value).toBe("mark-kurtz");
  });

  test("a photo on no album adds nothing, so a tag counts public photos only", async () => {
    const tags = (await withLabels()).photoTags(albums, media);
    expect(tags.find((t) => t.name === "glacier")?.photos).toHaveLength(1);
  });

  test("the site's own photos carry no tags yet, so there are none", () => {
    expect(photoTags()).toEqual([]);
    expect(filterTags()).toEqual([]);
  });
});

describe("filterTags", { tags: ["sanity"] }, () => {
  test(`offers a tag once ${TAG_MIN} photos carry it, and not before`, async () => {
    const lib = await withLabels();
    expect(lib.filterTags(lib.photoTags(albums, media)).map((t) => t.name)).toEqual(["penguin"]);
  });

  test("offers nothing when no tag reaches the minimum", async () => {
    const lib = await withLabels();
    const two: readonly Work[] = [north, { ...south, photos: ["studio/south/01"] }];
    expect(lib.filterTags(lib.photoTags(two, media))).toEqual([]);
  });
});

describe("tagsOfPhoto", { tags: ["sanity"] }, () => {
  test("links a tag the filter offers and leaves one below the minimum as text", async () => {
    const lib = await withLabels();
    const tags = lib.photoTags(albums, media);
    expect(
      lib.tagsOfPhoto("studio/north/01", tags).map(({ tag, linked }) => [tag.name, linked]),
    ).toEqual([
      ["penguin", true],
      ["aurora", false],
    ]);
  });

  test("a photo with no tags has none to show", async () => {
    const lib = await withLabels();
    expect(lib.tagsOfPhoto("studio/south/04", lib.photoTags(albums, media))).toEqual([]);
  });
});

describe("byAlbum", { tags: ["sanity"] }, () => {
  test("groups a tag's photos by album, the albums in Studio's order", async () => {
    const lib = await withLabels();
    const penguin = lib.photoTags(albums, media).find((t) => t.name === "penguin");
    expect(
      lib
        .byAlbum(penguin as NonNullable<typeof penguin>)
        .map((g) => [g.album.slug, g.photos.map((p) => p.n)]),
    ).toEqual([
      ["north", [1]],
      ["south", [1, 3]],
    ]);
  });

  test("keeps Studio's order even when the later album's photo comes first in the media list", async () => {
    const lib = await withLabels();
    const reversed: Media = { ...media, images: media.images.toReversed() };
    const penguin = lib.photoTags([south, north], reversed).find((t) => t.name === "penguin");
    expect(lib.byAlbum(penguin as NonNullable<typeof penguin>).map((g) => g.album.slug)).toEqual([
      "south",
      "north",
    ]);
  });
});

describe("a name in two groups", { tags: ["regression"] }, () => {
  test("is one tag, so its address opens one set of photos", async () => {
    const lib = await withCollections(
      {
        labels: { ...labels, media: { subject: ["wildlife"], people: [], theme: ["wildlife"] } },
      },
      () => import("../../../src/lib/tags"),
    );
    const both: Media = {
      images: [
        photo("studio/north/01", { subject: ["wildlife"], theme: ["wildlife"] }),
        photo("studio/north/02", { theme: ["wildlife"] }),
      ],
      films: [],
    };
    const tags = lib.photoTags([north], both);
    expect(tags.map((t) => [t.group, t.value, t.photos.length])).toEqual([
      ["subject", "wildlife", 2],
    ]);
  });
});
