// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The checks a page document must pass against its media record and the site.
import { describe, expect, test } from "vitest";
import { pageIssues, sitePath, unmatched } from "../../src/checks";
import { galleryPageSchema } from "../../src/schema";

const known = {
  items: [{ id: 1, who: ["Birds|Penguins|Gentoo"] }, { id: 2, what: ["Ice"] }, { id: 3 }],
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
          rule: { items: [8], who: ["Seals"], what: ["Ice"], scene: ["Kayak"] },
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
      'block "a": media.yaml has no item 9',
      'block "a": the link /studio/albums/gone/?x=1 goes to no page of the site',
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

  test("only links that start with one slash are the site's", () => {
    expect(
      ["/", "/a/b/", "//cdn.example.com/x", "https://x.com/", "#top", "a/b"].map(sitePath),
    ).toEqual(["", "a/b", undefined, undefined, undefined, undefined]);
  });
});
