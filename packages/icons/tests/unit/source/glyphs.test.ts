// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every glyph renders, has a unique name and tags, and draws exactly what the site's
// icons.ts drew before the library (tests/helpers/today.json holds a hash of each drawing at each size).
// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { build } from "../../../src/build.ts";
import {
  ALIASES,
  GLYPH_NAMES,
  ICON_NAMES,
  ICONS,
  glyph,
  icon,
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

  test("draws every icon exactly as before, at every size", () => {
    const now = Object.fromEntries(
      ICON_NAMES.flatMap((name) =>
        SIZES.map((size) => [`${name}/${size}`, hash(glyph(name, size))]),
      ),
    );
    expect(now).toEqual(TODAY);
  });

  test("an icon is hidden from screen readers unless it has a label", () => {
    expect(icon("mail")).toContain('aria-hidden="true"');
    expect(icon("mail", 'Write "now"')).toContain('role="img" aria-label="Write &#34;now&#34;"');
  });

  test("an unknown name throws", () => {
    expect(() => icon("no-such-icon")).toThrow(/no-such-icon/);
  });

  test("a sprite icon points at its glyph, an alias at the glyph it draws", () => {
    expect(iconUse("studio", "", "/icons.svg")).toBe(
      '<svg class="icon icon-studio" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="/icons.svg#camera"/></svg>',
    );
    expect(iconUse("mail", 'Write "now"', "/i.svg")).toContain(
      'role="img" aria-label="Write &#34;now&#34;"',
    );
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

  test("the build writes an SVG per name, the sprite and the typed names", () => {
    const out = mkdtempSync(join(tmpdir(), "icons-"));
    try {
      const files = build(out);
      expect(files).toContain("sprite.svg");
      expect(readdirSync(join(out, "svg"))).toHaveLength(ICON_NAMES.length);
      const names = readFileSync(join(out, "names.d.ts"), "utf8");
      for (const name of ICON_NAMES) expect(names).toContain(`"${name}"`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
