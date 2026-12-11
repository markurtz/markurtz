// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The placeholder drawings: which one each key shows, and that each is drawn in the palette for
// both themes.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { palette } from "../../../src/lib/tokens";
import {
  ALBUM_PLACEHOLDER_FILE,
  PLACEHOLDERS,
  placeholderFile,
  placeholderImage,
  placeholderKind,
} from "../../../src/lib/placeholders";
import { buildWorkshopRecord } from "../../helpers/builders";
import { withRecords } from "../../helpers/content";

const KINDS = ["album", "film", "build", "design"] as const;

describe("placeholderKind", { tags: ["sanity"] }, () => {
  test.each([
    ["site/coming-soon", "album"],
    ["studio/an-album/02", "album"],
    ["studio/antarctica/film", "film"],
    ["studio/antarctica/film-poster", "film"],
    ["workshop/no-such-project/01", "build"],
  ])("%s shows the %s drawing", (key, kind) => {
    expect(placeholderKind(key)).toBe(kind);
  });

  test("a workshop project's photo shows the design drawing only when it has no build", async () => {
    const fresh = await withRecords(
      {
        workshop: [
          buildWorkshopRecord({
            slug: "plans-only",
            build: undefined,
            design: { text: "Drawn." },
            order: 9001,
          } as never),
          buildWorkshopRecord({ slug: "made", design: { text: "Drawn." }, order: 9002 } as never),
        ],
      },
      () => import("../../../src/lib/placeholders"),
    );
    expect(fresh.placeholderKind("workshop/plans-only/01")).toBe("design");
    expect(fresh.placeholderKind("workshop/made/01")).toBe("build");
  });

  test("the image and the file name the same drawing", () => {
    expect(placeholderImage("studio/x/film")).toBe(PLACEHOLDERS.film);
    expect(placeholderFile("studio/x/film")).toBe("src/assets/placeholders/film.svg");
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
