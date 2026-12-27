// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// What a page about one thing shows in its details view: its one row of chips, its line, and what
// its Share menu copies.
import { describe, expect, onTestFinished, test } from "vitest";
import { buildProject, buildWork } from "../../helpers/builders";
import { withPlaces } from "../../helpers/places";
import { content, type Image, type Work } from "../../../src/lib/content";
import {
  albumChips,
  albumShare,
  itemShare,
  photoChips,
  postChips,
  postLine,
  projectChips,
  recipeChips,
} from "../../../src/lib/details";
import { creditLine, embedFrame } from "../../../src/lib/gallery";
import { pageContext, unmark } from "../../../src/lib/html";
import type { PhotoTag } from "../../../src/lib/tags";

const ctx = pageContext("");
const saw = { name: "Table saw", card: "woodworking", id: "woodworking-table-saw", past: false };
const texts = (chips: readonly { text: string }[]): string[] => chips.map((c) => c.text);

describe("albumChips", { tags: ["sanity"] }, () => {
  test("its place, dates, camera, each lens and its editor, once each", () => {
    const chips = albumChips(
      ctx,
      buildWork({ place: "Hawaii", lenses: "RF24-240mm, RF50mm", dates: "Jan 1–7, 2024" }),
    );
    expect(texts(chips)).toEqual([
      "Hawaii",
      "Jan 1–7, 2024",
      "A camera",
      "RF24-240mm",
      "RF50mm",
      "An editor",
    ]);
    expect(chips[0]?.href).toBeUndefined();
    expect(chips[0]?.icon).toBe("pin");
  });

  test("an album whose place has a place page of the same name links there from its leading chip", () => {
    withPlaces();
    const jordan = content.studio.find((s) => s.slug === "jordan-2026") as Work;
    const named = jordan.place;
    onTestFinished(() => {
      (jordan as { place: string }).place = named;
    });
    // Named for the country its one place is in, as an album of a whole country is.
    (jordan as { place: string }).place = "Jordan";
    const pins = albumChips(ctx, jordan).filter((c) => c.icon === "pin");
    expect(texts(pins)).toEqual(["Jordan"]);
    expect(pins[0]?.href).toMatch(/^studio\/places\/jordan\/$/);
  });

  test("the cameras and lenses Toolkit lists link there; the rest stay as words", () => {
    const s = buildWork({ slug: "hawaii", lenses: "RF50mm" });
    const use = {
      path: "studio/albums/hawaii/",
      title: "Hawaii",
      gear: [{ ...saw, name: "EOS R8", card: "cameras", id: "cameras-eos-r8" }],
    };
    const chips = albumChips(ctx, s, use);
    expect(texts(chips)).toEqual([
      "A place",
      "Jan 1–7, 2024",
      "EOS R8",
      "A camera",
      "RF50mm",
      "An editor",
    ]);
    expect(chips[2]?.href).toBe("toolkit/?for=studio/albums/hawaii#cameras-eos-r8");
    expect(chips[3]?.href).toBeUndefined();
    // A name Toolkit lists isn't named twice, however it's written.
    const named = albumChips(ctx, buildWork({ slug: "hawaii", lenses: "rf50mm " }), {
      ...use,
      gear: [{ ...saw, name: "RF50mm", card: "lenses", id: "lenses-rf50mm" }],
    });
    expect(texts(named).filter((n) => /50/i.test(n))).toEqual(["RF50mm"]);
    // The real Antarctica album's camera is in Toolkit.
    const antarctica = content.studio.find((w) => w.slug === "antarctica") as Work;
    expect(albumChips(ctx, antarctica).some((c) => c.href?.startsWith("toolkit/"))).toBe(true);
    // So is its editor, which closes the row with its own glyph.
    const edit = albumChips(ctx, antarctica).at(-1);
    expect(edit).toMatchObject({ text: "Adobe Lightroom", icon: "monitor" });
    expect(edit?.href).toMatch(/^toolkit\/\?for=studio\/albums\/antarctica#/);
  });

  test("an album with places names each, linked to its page", () => {
    withPlaces();
    const italy = content.studio.find((s) => s.slug === "italy-2023") as Work;
    const chips = albumChips(ctx, italy).filter((c) => c.href?.startsWith("studio/places/"));
    expect(texts(chips)).toEqual(["Naples, Italy", "Rome, Italy"]);
    expect(chips[0]?.href).toMatch(/studio\/places\/italy\/naples\/$/);
    const jordan = content.studio.find((s) => s.slug === "jordan-2026") as Work;
    expect(texts(albumChips(ctx, jordan).slice(0, 2))).toEqual([jordan.place, "Jordan"]);
  });

  test("the place the album names leads, and its pictures' places never replace it", () => {
    withPlaces();
    const italy = content.studio.find((s) => s.slug === "italy-2023") as Work;
    const chips = albumChips(ctx, italy);
    expect(chips[0]).toEqual({ text: italy.place, icon: "pin" });
    expect(texts(chips.filter((c) => c.href?.startsWith("studio/places/")))).toEqual([
      "Naples, Italy",
      "Rome, Italy",
    ]);
  });
});

describe("photoChips", { tags: ["sanity"] }, () => {
  const s = buildWork({ place: "Hawaii", dates: "Jan 1–7, 2024" });
  const tags: PhotoTag[] = [
    {
      name: "Penguin",
      path: "Animals|Penguin",
      group: "what",
      value: "animals-penguin",
      photos: [1, 2, 3].map((n) => ({ album: s, n, key: `k${n}` })),
    },
    {
      name: "Animals",
      path: "Animals",
      group: "what",
      value: "animals",
      photos: [1, 2, 3].map((n) => ({ album: s, n, key: `k${n}` })),
    },
    {
      name: "aurora",
      path: "aurora",
      group: "scene",
      value: "aurora",
      photos: [{ album: s, n: 1, key: "k1" }],
    },
  ];

  test("its place, day, gear, settings, rights and own tags, each linked where it goes", () => {
    const chips = photoChips(
      ctx,
      s,
      "k1",
      {
        taken: "2024-01-02T10:00:00",
        camera: "EOS R8",
        lens: "RF50mm",
        exposure: { shutter: "1/1000s", aperture: 8, iso: 200 },
        software: "Adobe Lightroom",
        creator: "Mark Kurtz",
        credit: "Mark Kurtz for the expedition",
        license: "CC BY-NC 4.0",
      } as Image,
      tags,
    );
    expect(texts(chips)).toEqual([
      "Hawaii",
      "Jan 2, 2024",
      "EOS R8",
      "RF50mm",
      "f/8 · 1/1000 s · ISO 200",
      "Adobe Lightroom",
      "Mark Kurtz",
      "Photo by Mark Kurtz for the expedition",
      "CC BY-NC 4.0",
      "Penguin",
      "aurora",
    ]);
    // Toolkit lists the camera, so it opens there with the album's gear marked; the lens it doesn't.
    expect(chips[2]?.href).toMatch(/^toolkit\/\?for=studio\/albums\/[^#]+#cameras-eos-r8$/);
    expect(chips[3]?.href).toBeUndefined();
    expect(chips[5]?.href).toMatch(/^toolkit\/\?for=studio\/albums\/[^#]+#[a-z-]*adobe-lightroom$/);
    expect(chips[6]?.href).toBe("about/");
    expect(chips[7]?.href).toBeUndefined();
    expect(chips[8]?.href).toBe("colophon/#licenses");
    // A tag Studio can filter by opens that filter.
    expect(chips.at(-2)).toMatchObject({
      href: "studio/?tag=animals-penguin#tag-animals-penguin",
    });
    expect(chips.at(-1)).toEqual({ text: "aurora" });
    // Someone else's photo names them, with no link to About.
    const friend = photoChips(ctx, s, "k9", { creator: "Jane Doe" } as Image, tags);
    expect(friend.find((c) => c.text === "Jane Doe")?.href).toBeUndefined();
  });

  test('a credit recorded whole keeps one "Photo by"', () => {
    const chips = photoChips(ctx, s, undefined, { credit: "photo by  Jane Doe" } as Image);
    expect(texts(chips)).toContain("Photo by Jane Doe");
  });

  test("with nothing recorded, the album's place and dates stand in, and a film has no tags", () => {
    expect(texts(photoChips(ctx, s, undefined, undefined, tags))).toEqual([
      "Hawaii",
      "Jan 1–7, 2024",
    ]);
  });
});

describe("posts", { tags: ["sanity"] }, () => {
  test("a post's chips are its section and topic", () => {
    expect(postChips({ section: "lab", sub: "projects" })).toEqual([
      { text: "Lab", icon: "lab" },
      { text: "Projects" },
    ]);
  });

  test("a post's line is its date and reading time, four minutes when unsaid", () => {
    expect(postLine({ date: "2023-03-01", read: 5 })).toBe("March 1, 2023 · 5 min read");
    expect(postLine({ date: "2023-03-01" })).toBe("March 1, 2023 · 4 min read");
  });
});

/** The chips of a project made of these materials. */
const chipsMadeOf = (materials?: string) => texts(projectChips(ctx, buildProject({ materials })));

describe("projectChips", { tags: ["sanity"] }, () => {
  test("its year, kinds, gear (linked to Toolkit), materials and status", () => {
    const chips = projectChips(
      ctx,
      buildProject({ tags: ["furniture"], materials: "pine and oak" }),
      { path: "lab/projects/a-project/", title: "A project", gear: [saw] },
    );
    expect(texts(chips)).toEqual(["2024", "Furniture", "Table saw", "Pine", "Oak", "Done"]);
    expect(chips[2]).toEqual({
      text: "Table saw",
      href: "toolkit/?for=lab/projects/a-project#woodworking-table-saw",
      icon: "hammer",
    });
  });

  test("with no gear named, only its year and its own status", () => {
    const chips = projectChips(ctx, buildProject({ badge: "WIP" }));
    expect(texts(chips)).toEqual(["2024", "WIP"]);
  });

  test("its materials are split from the list written as text", () => {
    expect(chipsMadeOf("a, b and c")).toEqual(["2024", "A", "B", "C", "Done"]);
    expect(chipsMadeOf(undefined)).toEqual(["2024", "Done"]);
  });
});

describe("recipeChips", { tags: ["sanity"] }, () => {
  test("its course, cuisine, total time and servings, which scale", () => {
    const chips = recipeChips({ total: 30, servings: 6, cuisine: "Mexican" }, "Mains");
    expect(texts(chips)).toEqual(["Mains", "Mexican", "30 min", "6"]);
    expect(chips[0]?.icon).toBe("recipes");
    expect(chips.at(-1)).toMatchObject({ label: "Serves", attrs: { "data-rc-serves": "" } });
  });

  test("a recipe with no time shows none; a yield stands alone", () => {
    const chips = recipeChips({ total: undefined, servings: 1, yield: "One loaf" }, "Breads");
    expect(chips.map((c) => [c.label, c.text])).toEqual([
      [undefined, "Breads"],
      [undefined, "One loaf"],
    ]);
    expect(texts(recipeChips({ servings: 2 }, "Sides"))).toEqual(["Sides", "2"]);
  });
});

describe("sharing", { tags: ["sanity"] }, () => {
  test("an album shares its page with a credit line: its name, its maker and its address", () => {
    const share = albumShare(buildWork({ slug: "hawaii", title: "Hawaii" }));
    expect(share.page).toBe("https://markurtz.com/studio/albums/hawaii/");
    expect(share.embed).toBeUndefined();
    expect(share.credit).toBe("Hawaii by Mark Kurtz. https://markurtz.com/studio/albums/hawaii/");
    expect(share.label).toBe("Hawaii");
  });

  test("a photo or film shares its page, an embed of its embed page and its credit line", () => {
    const link = { page: "https://markurtz.com/x/", embed: "https://markurtz.com/embed/x/" };
    const share = itemShare(link, "Photo 1", "Photo 1 of 3", { film: false, ratio: 1.5 });
    expect(share).toEqual({
      page: link.page,
      embed: unmark(embedFrame(link.embed, "Photo 1", 1.5)),
      credit: unmark(creditLine("Photo 1", false, link.page)),
      label: "Photo 1 of 3",
    });
  });

  test("someone else's photo, or another license, is credited as its record says", () => {
    const link = { page: "https://markurtz.com/x/", embed: "https://markurtz.com/embed/x/" };
    const share = itemShare(link, "Ice", "Ice", {
      film: false,
      ratio: 1.5,
      creator: "Jane Doe",
      license: "CC BY 4.0",
    });
    expect(share.credit).toBe("Ice. Photo by Jane Doe, CC BY 4.0. https://markurtz.com/x/");
    expect(share.embed).toContain('title="Ice by Jane Doe"');
  });
});
