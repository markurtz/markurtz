// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every glyph renders, has a unique name and tags, and draws exactly what the site's
// icons.ts drew before the library (tests/helpers/today.json holds a hash of each drawing at each size).
// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  ALIASES,
  CATEGORIES,
  GLYPH_NAMES,
  ICON_NAMES,
  ICONS,
  glyph,
  icon,
  iconName,
  iconUse,
  sprite,
  type IconSize,
} from "../../../src/index.ts";

const TODAY = JSON.parse(
  readFileSync(new URL("../../helpers/today.json", import.meta.url), "utf8"),
) as Record<string, string>;
const SIZES: readonly IconSize[] = ["sm", "md", "lg"];
const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

describe("the icon set", { tags: ["smoke"] }, () => {
  test("every glyph has a source file, and every source file is listed", () => {
    const files = readdirSync(new URL("../../../src/glyphs", import.meta.url))
      .filter((f) => f !== "index.ts")
      .map((f) => f.replace(/\.ts$/, ""))
      .toSorted();
    expect(GLYPH_NAMES).toEqual(files);
  });

  test("names are unique, and no alias hides a glyph", () => {
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
    expect(Object.keys(ALIASES).filter((a) => GLYPH_NAMES.includes(a))).toEqual([]);
    expect(Object.values(ALIASES).filter((to) => !GLYPH_NAMES.includes(to))).toEqual([]);
  });

  test.each(ICONS)("$name has a category and tags", ({ tags }) => {
    expect(tags.length).toBeGreaterThan(0);
  });

  test("every name is lowercase words joined by hyphens, safe in a class and an id", () => {
    for (const name of ICON_NAMES) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test("the list runs by category, as CATEGORIES orders them, then by name", () => {
    const order = ICONS.map((i) => [CATEGORIES.indexOf(i.category), i.name] as const);
    expect(order.every(([c]) => c >= 0)).toBe(true);
    expect(order).toEqual(
      order.toSorted(([a, x], [b, y]) => a - b || (x < y ? -1 : x > y ? 1 : 0)),
    );
  });

  test("a name read from content is checked", () => {
    expect(iconName("studio")).toBe("studio");
    expect(() => iconName("no-such-icon")).toThrow("Unknown icon: no-such-icon");
  });

  test("every line weight draws, thicker as it goes up", () => {
    const widths = (["hairline", "light", "medium", "bold"] as const).map((w) =>
      Number(/stroke-width="([\d.]+)"/.exec(glyph("pin", "sm", w))?.[1]),
    );
    expect(widths).toEqual(widths.toSorted((a, b) => a - b));
    expect(new Set(widths).size).toBe(4);
  });

  test("draws every icon exactly as before, at every size", () => {
    const now = Object.fromEntries(
      ICON_NAMES.flatMap((name) =>
        SIZES.map((size) => [`${name}/${size}`, hash(glyph(name, size))]),
      ),
    );
    expect(now).toEqual(TODAY);
  });

  test("an icon is hidden from screen readers unless it has a label", () => {
    expect(icon("message")).toContain('aria-hidden="true"');
    expect(icon("message", "   ")).toContain('aria-hidden="true"');
    expect(icon("message", ' Write "now" <&> ')).toContain(
      'role="img" aria-label="Write &#34;now&#34; &#60;&#38;&#62;"',
    );
  });

  test("an unknown name throws", () => {
    expect(() => icon("no-such-icon")).toThrow(/no-such-icon/);
  });

  test("a sprite icon points at its glyph, an alias at the glyph it draws", () => {
    expect(iconUse("studio", "", "/icons.svg")).toBe(
      '<svg class="icon icon-studio" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="/icons.svg#camera"/></svg>',
    );
    expect(iconUse("message", 'Write "now"', "/i.svg")).toContain(
      'role="img" aria-label="Write &#34;now&#34;"',
    );
    expect(iconUse("message", " ", "/i.svg")).toContain('aria-hidden="true"');
    expect(() => iconUse("no-such-icon", "", "/i.svg")).toThrow(/no-such-icon/);
  });

  test("the sprite holds every glyph once", () => {
    const ids = [...sprite().matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([...GLYPH_NAMES]);
  });

  test("sprite symbols draw past their box, like inline icons", () => {
    const symbols = sprite().match(/<symbol [^>]*>/g) ?? [];
    expect(symbols).toHaveLength(GLYPH_NAMES.length);
    for (const s of symbols) expect(s).toContain('overflow="visible"');
  });
});
