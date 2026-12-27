// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The drawings cards show when their record has no picture: three per kind, taking turns.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import {
  albumArt,
  ownPicture,
  placeholder,
  placeholderTurns,
  projectSet,
  researchSet,
} from "../../../src/lib/card-art";

/** Every kind of card: the type names them, so one added there and not here fails the type check. */
const KINDS: Record<Parameters<typeof placeholder>[0], true> = {
  paper: true,
  patent: true,
  talk: true,
  software: true,
  woodworking: true,
  "3d-printing": true,
  electronics: true,
  photo: true,
  experiment: true,
  explainer: true,
  note: true,
  post: true,
  album: true,
  film: true,
  plan: true,
};
const names = (Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap((kind) =>
  [0, 1, 2].map((i) => placeholder(kind, i)),
);

describe("card drawings", { tags: ["sanity"] }, () => {
  test("each name ships a drawing and a still", () => {
    for (const n of names) {
      expect([
        existsSync(`src/scripts/art/subj/art-${n}.js`),
        existsSync(`src/assets/art/covers/${n}.svg`),
      ]).toEqual([true, true]);
      // A trailing digit would be read as a variant number and dropped.
      expect(n).not.toMatch(/-\d$/);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  test("a row takes the three in turn, then starts over", () => {
    expect([0, 1, 2, 3].map((i) => placeholder("talk", i))).toEqual([
      "talk-podium",
      "talk-mic",
      "talk-audience",
      "talk-podium",
    ]);
  });

  test("each kind keeps its own count, so mixed rows still take turns per kind", () => {
    const turns = placeholderTurns(["a", "b", "c", "d"], (k) => (k === "b" ? "patent" : "paper"));
    expect([...turns]).toEqual([
      ["a", "paper-curve"],
      ["b", "patent-gear"],
      ["c", "paper-columns"],
      ["d", "paper-journal"],
    ]);
    expect(placeholderTurns(["x"], "software").get("x")).toBe("sw-install");
  });

  test("each Lab project type has its own drawings; any other type takes woodworking's", () => {
    expect(["woodworking", "3d-printing", "electronics", "other"].map(projectSet)).toEqual([
      "woodworking",
      "3d-printing",
      "electronics",
      "woodworking",
    ]);
  });

  test("albums with nothing posted yet take the album drawings in turn; any other album the first", () => {
    const soon = content.studio.filter(
      (w) => w.photos.length === 1 && w.photos[0] === "site/coming-soon",
    );
    expect(soon.length).toBeGreaterThan(1);
    expect(soon.slice(0, 3).map((w) => albumArt(w.slug))).toEqual(
      ["alb-stack", "alb-sea", "alb-city"].slice(0, Math.min(3, soon.length)),
    );
    expect(albumArt("not-an-album")).toBe("alb-stack");
  });

  test("patents have their own drawings; papers and reports share the paper set", () => {
    expect(researchSet("Patent")).toBe("patent");
    expect(researchSet("Paper")).toBe("paper");
    expect(researchSet("Report")).toBe("paper");
  });
});

describe("ownPicture", { tags: ["sanity"] }, () => {
  test("a video thumbnail or an uploaded photo counts; a stand-in drawing or nothing doesn't", () => {
    const real = content.media.images.find((m) => !m.placeholder);
    const stand = content.media.images.find((m) => m.placeholder);
    expect(ownPicture("yt-abcdefghijk")).toBe(true);
    expect(ownPicture(real?.key)).toBe(true);
    expect(ownPicture(stand?.key)).toBe(false);
    expect(ownPicture("not/a/photo")).toBe(false);
    expect(ownPicture(null)).toBe(false);
    expect(ownPicture(undefined)).toBe(false);
  });
});
