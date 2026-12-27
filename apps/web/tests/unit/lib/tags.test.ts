// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Photo tags as Studio shows them: a tag joins the filter at three public photos, its photos come
// grouped by album in album order, tags follow site.yaml's labels's order, and a tag's address is URL-safe.
// Every tag here is fixture content; the site's own photos carry none yet.
import { describe, expect, test } from "vitest";
import { labels, type Image, type Media, type Work } from "../../../src/lib/content";
import { filterTags, photoTags, tagsOfPhoto } from "../../../src/lib/tags";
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
    photo("studio/north/01", { what: ["penguin", "aurora"] }),
    photo("studio/north/02", { what: ["aurora"], who: ["Mark Kurtz"] }),
    photo("studio/south/01", { what: ["penguin"] }),
    photo("studio/south/02", { what: ["glacier"], scene: ["wildlife"] }),
    photo("studio/south/03", { what: ["penguin"] }),
    // On no album, so not public: its tag counts nowhere.
    photo("studio/south/04", { what: ["penguin", "glacier"] }),
  ],
  films: [],
};
const albums: readonly Work[] = [north, south];

/** The tags module over site.yaml's labels with the fixture's tags, listed in an order of their own. */
const withLabels = () =>
  withCollections(
    {
      labels: {
        ...labels,
        media: {
          what: ["glacier", "penguin", "aurora"],
          who: ["Mark Kurtz"],
          scene: ["wildlife"],
        },
      },
    },
    () => import("../../../src/lib/tags"),
  );

describe("a tag's address", { tags: ["sanity"] }, () => {
  test.each([
    ["penguin", "penguin"],
    ["Mark Kurtz", "mark-kurtz"],
    ["Northern  Lights", "northern-lights"],
    ["Zoë & José", "zoe-jose"],
    ["rock'n'roll", "rock-n-roll"],
  ])("%s sits in an address as %s", (name, value) => {
    const tagged = { images: [photo("studio/north/01", { what: [name] })], films: [] };
    expect(photoTags([north], tagged).map((t) => t.value)).toEqual([value]);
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

  test("follows site.yaml's labels's order within each group, Who, then What, then Scene", async () => {
    const tags = (await withLabels()).photoTags(albums, media);
    expect(tags.map((t) => `${t.group}:${t.name}`)).toEqual([
      "who:Mark Kurtz",
      "what:glacier",
      "what:penguin",
      "what:aurora",
      "scene:wildlife",
    ]);
    expect(tags.find((t) => t.group === "who")?.value).toBe("mark-kurtz");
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
  test(`offers a tag once ${3} photos carry it, and not before`, async () => {
    const lib = await withLabels();
    expect(lib.filterTags(lib.photoTags(albums, media)).map((t) => t.name)).toEqual(["penguin"]);
  });

  test("offers nothing when no tag reaches the minimum", async () => {
    const lib = await withLabels();
    const two: readonly Work[] = [north, { ...south, photos: ["studio/south/01"] }];
    expect(lib.filterTags(lib.photoTags(two, media))).toEqual([]);
  });
});

/** A tag on its first n photos (k1, k2…), for tagsOfPhoto's own tests. */
const tagOn = (path: string, n: number, group: "what" | "who" = "what") => ({
  name: path.split("|").at(-1) as string,
  path,
  group,
  value: path.toLowerCase().replaceAll("|", "-"),
  photos: Array.from({ length: n }, (_, i) => ({ album: north, n: i + 1, key: `k${i + 1}` })),
});

describe("tagsOfPhoto", { tags: ["sanity"] }, () => {
  test("links a tag the filter offers and leaves one below the minimum as text", async () => {
    const lib = await withLabels();
    const tags = lib.photoTags(albums, media);
    expect(
      lib.tagsOfPhoto("studio/north/01", tags).map(({ tag, to }) => [tag.name, to?.name]),
    ).toEqual([
      ["penguin", "penguin"],
      ["aurora", undefined],
    ]);
  });

  test("a tag below the minimum links the nearest level above it that the filter offers", () => {
    const tags = [
      tagOn("Animals", 9),
      tagOn("Animals|Birds", 4),
      tagOn("Animals|Birds|Penguin", 1),
      tagOn("Friends|Ann", 1, "who"),
    ];
    expect(tagsOfPhoto("k1", tags).map(({ tag: t, to }) => [t.name, to?.name])).toEqual([
      ["Penguin", "Birds"],
      ["Ann", undefined],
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
        labels: { ...labels, media: { what: ["wildlife"], who: [], scene: ["wildlife"] } },
      },
      () => import("../../../src/lib/tags"),
    );
    const both: Media = {
      images: [
        photo("studio/north/01", { what: ["wildlife"], scene: ["wildlife"] }),
        photo("studio/north/02", { scene: ["wildlife"] }),
      ],
      films: [],
    };
    const tags = lib.photoTags([north], both);
    expect(tags.map((t) => [t.group, t.value, t.photos.length])).toEqual([["what", "wildlife", 2]]);
  });
});

describe("nested tags", { tags: ["sanity"] }, () => {
  const nest: Media = {
    images: [
      photo("studio/north/01", { what: ["Animals|Birds|Penguin"] }),
      photo("studio/north/02", { what: ["Animals|Seal"] }),
    ],
    films: [],
  };

  test("every level is a tag holding all under it, and a photo shows only its own", async () => {
    const tags = (
      await withCollections(
        {
          labels: {
            ...labels,
            media: { who: [], what: ["Animals|Seal", "Animals|Birds|Penguin"], scene: [] },
          },
        },
        () => import("../../../src/lib/tags"),
      )
    ).photoTags([north], nest);
    expect(tags.map((t) => [t.path, t.name, t.value, t.photos.length])).toEqual([
      ["Animals", "Animals", "animals", 2],
      ["Animals|Seal", "Seal", "animals-seal", 1],
      ["Animals|Birds", "Birds", "animals-birds", 1],
      ["Animals|Birds|Penguin", "Penguin", "animals-birds-penguin", 1],
    ]);
    expect(tagsOfPhoto("studio/north/01", tags).map((t) => t.tag.path)).toEqual([
      "Animals|Birds|Penguin",
    ]);
  });
});
