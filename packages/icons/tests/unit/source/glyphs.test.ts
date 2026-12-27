// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every glyph renders, has a unique name and tags, and draws exactly what it drew before
// (tests/helpers/today.json holds a hash of each drawing at each size; the README says how to
// update it on purpose).
// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  ALIASES,
  CATEGORIES,
  ICONS,
  glyph,
  icon,
  iconName,
  iconUse,
  resolve,
  sprite,
  type IconName,
  type IconSize,
} from "../../../src/index.ts";

/** Every glyph's own name, in order, as the library lists its icons. */
const GLYPH_NAMES = ICONS.map((i) => i.name).toSorted();
/** Every name an icon answers to: the glyphs' own and the other names each lists. */
const ICON_NAMES: readonly IconName[] = ICONS.flatMap((i) => [i.name, ...i.aliases]).toSorted();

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
    const glyphs: readonly string[] = GLYPH_NAMES;
    expect(ICON_NAMES.length).toBe(ICONS.length + Object.keys(ALIASES).length);
    expect(Object.keys(ALIASES).filter((a) => glyphs.includes(a))).toEqual([]);
    expect(Object.values(ALIASES).filter((to) => !glyphs.includes(to))).toEqual([]);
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
    for (const name of ICON_NAMES) expect(iconName(name)).toBe(name);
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
    expect(() => icon("no-such-icon" as IconName)).toThrow(/no-such-icon/);
  });

  // A name every object answers to is no icon: the set is asked for its own names only.
  test.each(["toString", "constructor", "__proto__", "hasOwnProperty"])(
    "%s is not an icon, though every object has it",
    (name) => {
      expect(resolve(name)).toBe(name);
      expect(() => iconName(name)).toThrow(`Unknown icon: ${name}`);
      expect(() => glyph(name as IconName)).toThrow(`Unknown icon: ${name}`);
      expect(() => icon(name as IconName)).toThrow(`Unknown icon: ${name}`);
      expect(() => iconUse(name as IconName, "", "/i.svg")).toThrow(`Unknown icon: ${name}`);
    },
  );

  test("an alias names its glyph, and a glyph or any other name itself", () => {
    expect(resolve("studio")).toBe("camera");
    expect(resolve("camera")).toBe("camera");
    expect(resolve("no-such-icon")).toBe("no-such-icon");
    for (const [alias, to] of Object.entries(ALIASES)) expect(resolve(alias)).toBe(to);
  });

  test("each glyph lists the other names that draw it, and every alias is listed once", () => {
    expect(ICONS.find((i) => i.name === "camera")?.aliases).toEqual(["studio"]);
    expect(ICONS.find((i) => i.name === "pin")?.aliases).toEqual([]);
    expect(ICONS.flatMap((i) => i.aliases).toSorted()).toEqual(Object.keys(ALIASES).toSorted());
  });

  test("every source is a drawing or a brand's outline, never both and never neither", () => {
    for (const { name } of ICONS) {
      const drawing = glyph(name);
      // A brand is its own outline; a drawing is the marker's lines and its dots.
      expect(drawing.includes('class="icon-lines"') || drawing.startsWith('<g fill="none"')).toBe(
        true,
      );
      expect(drawing).toMatch(/<(path|circle|rect|polyline|line) /);
    }
  });

  test("an inline icon is drawn at the detail asked for", () => {
    for (const [size, px] of [
      ["sm", 20],
      ["md", 28],
      ["lg", 48],
    ] as const)
      expect(icon("pin", "", size)).toBe(
        `<svg class="icon icon-pin" viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true" focusable="false">${glyph("pin", size)}</svg>`,
      );
    expect(new Set(SIZES.map((size) => icon("pin", "", size))).size).toBe(3);
    expect(icon("pin")).toBe(icon("pin", "", "sm"));
  });

  test("a sprite icon points at its glyph, an alias at the glyph it draws", () => {
    expect(iconUse("studio", "", "/icons.svg")).toBe(
      '<svg class="icon icon-studio" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="/icons.svg#camera"/></svg>',
    );
    expect(iconUse("message", 'Write "now"', "/i.svg")).toContain(
      'role="img" aria-label="Write &#34;now&#34;"',
    );
    expect(iconUse("message", " ", "/i.svg")).toContain('aria-hidden="true"');
    expect(() => iconUse("no-such-icon" as IconName, "", "/i.svg")).toThrow(/no-such-icon/);
  });

  test("a sprite icon's address is escaped, so none can end its attribute", () => {
    expect(iconUse("pin", "", '/i.svg?a=1&b="2"<x>')).toContain(
      '<use href="/i.svg?a=1&#38;b=&#34;2&#34;&#60;x&#62;#pin"/>',
    );
  });

  test("the sprite holds every glyph once", () => {
    const ids = [...sprite().matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([...GLYPH_NAMES]);
  });

  test.each(SIZES)("the sprite at %s holds each glyph at that detail", (size) => {
    const text = sprite(size);
    expect(text).toContain(
      `<symbol id="pin" viewBox="0 0 24 24" overflow="visible">${glyph("pin", size)}</symbol>`,
    );
    expect(text.match(/<symbol /g)).toHaveLength(GLYPH_NAMES.length);
  });

  test("the sprite is at the small detail unless asked", () => {
    expect(sprite()).toBe(sprite("sm"));
    expect(sprite("lg")).not.toBe(sprite());
  });

  test("sprite symbols draw past their box, like inline icons", () => {
    const symbols = sprite().match(/<symbol [^>]*>/g) ?? [];
    expect(symbols).toHaveLength(GLYPH_NAMES.length);
    for (const s of symbols) expect(s).toContain('overflow="visible"');
  });
});
