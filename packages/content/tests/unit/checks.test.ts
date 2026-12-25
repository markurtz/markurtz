// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The checks a page document must pass against its media record and the site.
import { describe, expect, test } from "vitest";
import { pageIssues, sitePath, unmatched } from "../../src/checks";
import { galleryPageSchema, isFingerprint } from "../../src/schema";

const known = {
  items: [
    { id: 1, who: ["Birds|Penguins|Gentoo"], place: { town: "Ushuaia", country: "Argentina" } },
    { id: 2, what: ["Ice"], camera: "Canon EOS R8" },
    { id: 3 },
  ],
  pageExists: (path: string) => ["studio/albums/iceland", "lab/projects/pet-shelf"].includes(path),
};

describe("a page's checks", { tags: ["smoke"] }, () => {
  test("a fine page has no problems, and a section that takes nothing is only flagged", () => {
    const doc = galleryPageSchema.parse({
      top: { covers: [2] },
      intro: "See [Iceland](/studio/albums/iceland/) and [the shop](https://example.com).",
      sections: [
        { id: "penguins", rule: { who: ["Birds|Penguins"] } },
        { id: "films", rule: { kind: "film" } },
      ],
      blocks: [{ id: "a", type: "text", text: "x", at: { after: 1 } }],
    });
    expect(pageIssues(doc, known)).toEqual([]);
    expect(unmatched(doc, [{ id: 1, kind: "photo", who: ["Birds|Penguins|Gentoo"] }])).toEqual([
      "films",
    ]);
  });

  test("each problem names its key, section or block", () => {
    const doc = galleryPageSchema.parse({
      top: { covers: [4, 2, 5] },
      intro: 'Read [the post](/blog/nothing-here/#top "A post").',
      sections: [
        {
          id: "sea",
          text: "From [the shelf](</lab/projects/pet-shelf/>)",
          rule: {
            items: [8],
            who: ["Seals"],
            what: ["Ice"],
            scene: ["Kayak"],
            places: ["Argentina", "Chile"],
            camera: ["Canon EOS R8", "GoPro"],
          },
        },
      ],
      blocks: [
        { id: "a", type: "note", text: "[Gone](/studio/albums/gone/?x=1)", at: { before: 9 } },
        { id: "b", type: "place", places: "page", at: { after: 3 } },
      ],
    });
    expect(pageIssues(doc, known)).toEqual([
      "top.covers: media.yaml has no items 4, 5",
      "intro: the link /blog/nothing-here/#top goes to no page of the site",
      'section "sea": media.yaml has no item 8',
      'section "sea": no picture or film has the who tag "Seals"',
      'section "sea": no picture or film has the scene tag "Kayak"',
      'section "sea": no picture or film was taken in "Chile"',
      'section "sea": no picture or film was taken with "GoPro"',
      'block "a": media.yaml has no item 9',
      'block "a": the link /studio/albums/gone/?x=1 goes to no page of the site',
    ]);
  });

  test("a pick by fingerprint waits for its picture's number; a client gallery's is missing", () => {
    const fp = "c".repeat(64);
    const doc = galleryPageSchema.parse({
      flow: "written",
      top: { covers: [fp, 2] },
      sections: [{ id: "sea", rule: { items: [fp] } }],
      blocks: [{ id: "m", type: "media", items: [fp], caption: "x" }],
    });
    expect(isFingerprint(fp)).toBe(true);
    expect([isFingerprint(2), isFingerprint("p1"), isFingerprint(fp.toUpperCase())]).toEqual([
      false,
      false,
      false,
    ]);
    expect(pageIssues(doc, { items: known.items })).toEqual([]);
    expect(pageIssues(doc, { items: known.items, gallery: true })).toEqual([
      `top.covers: media.yaml has no item ${fp}`,
      `section "sea": media.yaml has no item ${fp}`,
      `block "m": media.yaml has no item ${fp}`,
    ]);
  });

  test("runs of media name their pictures; links aren't checked without the site's pages", () => {
    const doc = galleryPageSchema.parse({
      flow: "written",
      blocks: [{ id: "m", type: "media", items: [1, 7], caption: "[x](/nowhere/)" }],
    });
    expect(pageIssues(doc, { items: known.items })).toEqual([
      'block "m": media.yaml has no item 7',
    ]);
    expect(pageIssues(doc, known)).toEqual([
      'block "m": media.yaml has no item 7',
      'block "m": the link /nowhere/ goes to no page of the site',
    ]);
  });

  test("reference links and HTML links count too", () => {
    const doc = galleryPageSchema.parse({
      intro: "[a]: /gone/\n\n<a href=\"/also-gone/\">x</a> <a href='https://x.com'>y</a>",
    });
    expect(pageIssues(doc, known)).toEqual([
      "intro: the link /gone/ goes to no page of the site",
      "intro: the link /also-gone/ goes to no page of the site",
    ]);
  });

  test("a client gallery's page links nowhere in the public site", () => {
    const doc = galleryPageSchema.parse({
      intro: "Welcome! See [my albums](/studio/) and [your venue](https://venue.example).",
      sections: [{ id: "s", text: "[Iceland](/studio/albums/iceland/)", rule: { kind: "photo" } }],
    });
    expect(pageIssues(doc, { items: known.items, gallery: true })).toEqual([
      "intro: a client gallery links nowhere in the public or dev site (/studio/)",
      'section "s": a client gallery links nowhere in the public or dev site (/studio/albums/iceland/)',
    ]);
    const full = { ...doc, intro: "[it](https://markurtz.com/studio/)", sections: [] };
    expect(pageIssues(full, { items: known.items, gallery: true })).toEqual([
      "intro: a client gallery links nowhere in the public or dev site (https://markurtz.com/studio/)",
    ]);
    const dev = {
      ...doc,
      intro: "[it](https://dev.markurtz.com/studio/) or [this](//DEV.markurtz.com)",
      sections: [],
    };
    expect(pageIssues(dev, { items: known.items, gallery: true })).toEqual([
      "intro: a client gallery links nowhere in the public or dev site (https://dev.markurtz.com/studio/)",
      "intro: a client gallery links nowhere in the public or dev site (//DEV.markurtz.com)",
    ]);
  });

  test("a gallery link with a bracket in its address is still refused, and long runs read fast", () => {
    const doc = galleryPageSchema.parse({
      intro:
        '[a](https://markurtz.com/studio/a_(b)) [c](</lab/> "t") [d](https://dev.markurtz.com/x',
    });
    expect(pageIssues(doc, { items: known.items, gallery: true })).toEqual([
      "intro: a client gallery links nowhere in the public or dev site (https://markurtz.com/studio/a_(b)",
      "intro: a client gallery links nowhere in the public or dev site (/lab/)",
      "intro: a client gallery links nowhere in the public or dev site (https://dev.markurtz.com/x)",
    ]);
    const long = galleryPageSchema.parse({ intro: `](${"](!".repeat(100_000)}` });
    const start = performance.now();
    pageIssues(long, { items: known.items, gallery: true });
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  test("no page links to the dev site", () => {
    const doc = galleryPageSchema.parse({
      intro: "[a](https://dev.markurtz.com/lab/) [b](https://dev.markurtz.com.example.com/)",
    });
    expect(pageIssues(doc, known)).toEqual([
      "intro: the link https://dev.markurtz.com/lab/ goes to the dev site",
    ]);
  });

  test("links that start with one slash, or with the site's full address, are the site's", () => {
    expect(
      ["/", "/a/b/", "//cdn.example.com/x", "https://x.com/", "#top", "a/b", "/a//?q=1#x"].map(
        sitePath,
      ),
    ).toEqual(["", "a/b", undefined, undefined, undefined, undefined, "a"]);
    expect(
      [
        "https://markurtz.com/studio/albums/iceland/",
        "http://www.markurtz.com",
        "//markurtz.com?x=1",
        "HTTPS://MarKurtz.com#top",
        "https://markurtz.com.example.com/a",
        "https://notmarkurtz.com/a",
      ].map(sitePath),
    ).toEqual(["studio/albums/iceland", "", "", "", undefined, undefined]);
  });

  test("the site's address with a port, a login or a trailing dot is still the site's", () => {
    expect(
      [
        "https://markurtz.com:443/studio/",
        "https://guest@markurtz.com/lab/",
        "https://markurtz.com./studio/albums/iceland/",
        "https://www.markurtz.com.:8443",
        "https://markurtz.com@example.com/a",
        "https://[markurtz.com/",
      ].map(sitePath),
    ).toEqual(["studio", "lab", "studio/albums/iceland", "", undefined, undefined]);
    const doc = galleryPageSchema.parse({
      intro: "[a](https://markurtz.com:443/studio/) [b](https://x@dev.markurtz.com./lab/)",
    });
    expect(pageIssues(doc, { items: known.items, gallery: true })).toEqual([
      "intro: a client gallery links nowhere in the public or dev site (https://markurtz.com:443/studio/)",
      "intro: a client gallery links nowhere in the public or dev site (https://x@dev.markurtz.com./lab/)",
    ]);
  });
});
