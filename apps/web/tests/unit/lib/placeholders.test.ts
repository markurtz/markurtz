// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The placeholder drawings: which one each key shows, and that each is drawn in the palette for
// both themes.
import film from "../../../src/assets/placeholders/film.svg";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { palette } from "@markurtz/tokens";
import {
  ALBUM_PLACEHOLDER_FILE,
  placeholderFile,
  placeholderImage,
} from "../../../src/lib/placeholders";
import { buildFilm, projectEntry, withMedia } from "../../helpers/builders";
import { withRecords } from "../../helpers/content";

const KINDS = ["album", "film", "build", "design"] as const;

/** The drawing's file, by its kind. */
const drawing = (kind: string): string => `src/assets/placeholders/${kind}.svg`;

describe("which drawing a key shows", { tags: ["sanity"] }, () => {
  test.each([
    ["site/coming-soon", "album"],
    ["studio/an-album/02", "album"],
    ["lab/projects/no-such-project/01", "build"],
    ["lab/recipes/chili/01", "recipe"],
  ])("%s shows the %s drawing", (key, kind) => {
    expect(placeholderFile(key)).toBe(drawing(kind));
  });

  test("a film and its poster show the film drawing, by the films list and not by the key's name", () => {
    // A film's key is numbered like a photo's: `studio/albums/an-album/02`.
    withMedia({ films: [buildFilm({ key: "studio/albums/an-album/02", placeholder: true })] });
    expect(placeholderFile("studio/albums/an-album/02")).toBe(drawing("film"));
    expect(placeholderFile("studio/albums/an-album/02-poster")).toBe(drawing("film"));
    expect(placeholderFile("studio/albums/an-album/01")).toBe(drawing("album"));
    expect(placeholderFile("studio/albums/other/film")).toBe(drawing("album"));
  });

  test("a Lab project's photo shows the design drawing only when it has no build", async () => {
    const fresh = await withRecords(
      {
        projects: [
          projectEntry("plans-only", { build: undefined, design: {}, order: 9001 } as never),
          projectEntry("made", { design: {}, order: 9002 } as never),
        ],
      },
      () => import("../../../src/lib/placeholders"),
    );
    expect(fresh.placeholderFile("lab/projects/plans-only/01")).toBe(drawing("design"));
    expect(fresh.placeholderFile("lab/projects/made/01")).toBe(drawing("build"));
  });

  test("the image and the file name the same drawing", () => {
    withMedia({ films: [buildFilm({ key: "studio/x/03" })] });
    expect(placeholderImage("studio/x/03")).toBe(film);
    expect(placeholderFile("studio/x/03-poster")).toBe("src/assets/placeholders/film.svg");
    expect(ALBUM_PLACEHOLDER_FILE).toBe(placeholderFile("site/coming-soon"));
  });
});

describe("the placeholder drawings", { tags: ["regression"] }, () => {
  const hexes = new Set(Object.values(palette).map((h) => h.toUpperCase()));

  test.each(KINDS)("%s uses only palette colors, with its own dark colors", (kind) => {
    const svg = readFileSync(`src/assets/placeholders/${kind}.svg`, "utf8");
    const used = svg.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(used.length).toBeGreaterThan(0);
    expect(used.map((h) => h.toUpperCase()).filter((h) => !hexes.has(h))).toEqual([]);
    expect(svg).toContain("@media (prefers-color-scheme: dark)");
    expect(svg).toMatch(/aria-label="[^"]+"/);
  });

  test("the four drawings differ from one another", () => {
    const bodies = KINDS.map((k) => readFileSync(`src/assets/placeholders/${k}.svg`, "utf8"));
    expect(new Set(bodies).size).toBe(KINDS.length);
  });
});
