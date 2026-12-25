// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The generated module: the palette and both themes, each color as uppercase hex.
import { describe, expect, test } from "vitest";
import { dark, light, palette } from "../../src/index";

const HEX = /^#[0-9A-F]{6}$/;

describe("palette", { tags: ["smoke"] }, () => {
  test("holds every color as uppercase hex", () => {
    expect(Object.keys(palette).length).toBeGreaterThan(0);
    for (const hex of Object.values(palette)) expect(hex).toMatch(HEX);
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
])("the %s theme", { tags: ["sanity"] }, (_, theme) => {
  test("has a hex color for every role", () => {
    expect(Object.keys(theme).length).toBeGreaterThan(0);
    for (const value of Object.values(theme)) expect(value).toMatch(HEX);
  });
});

/** WCAG 2.2 relative luminance of an sRGB hex color. */
const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 2.2 contrast ratio between two hex colors. */
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};

type Role = keyof typeof light;
const SURFACES: Role[] = ["bg", "surface", "surface-raised", "surface-sunken", "surface-hover"];
/** Roles read as text: 4.5:1 on every surface (SC 1.4.3). */
const TEXT: Role[] = ["ink", "ink-muted", "link", "success", "warning", "danger"];
/** Text on a fill of its own, with that fill. */
const ON: [Role, Role][] = [
  ["on-accent", "accent-fill"],
  ["on-selected", "selected"],
  ["on-band", "band"],
  ["on-warning", "warning"],
];

/** Roles checked by a rule of their own below: borders and the focus ring, and marks. */
const SHOWN: Role[] = ["line-strong", "link", "mark"];
/** Roles that carry no text and need no contrast of their own: a hairline between surfaces. */
const UNCHECKED: Role[] = ["line"];

describe("the roles", { tags: ["sanity"] }, () => {
  test("are the same in both themes, in one order", () => {
    expect(Object.keys(dark)).toEqual(Object.keys(light));
  });

  test("each has a contrast rule below, or is named as needing none, so a new one can't slip by", () => {
    const ruled = new Set<string>([...SURFACES, ...TEXT, ...ON.flat(), ...SHOWN, ...UNCHECKED]);
    expect(Object.keys(light).filter((role) => !ruled.has(role))).toEqual([]);
    expect([...ruled].filter((role) => !(role in light))).toEqual([]);
  });
});

describe("contrast", { tags: ["sanity"] }, () => {
  test("the formula gives WCAG's own end points", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(contrast("#777777", "#777777")).toBe(1);
  });

  describe.each([
    ["light", light],
    ["dark", dark],
  ])("the %s theme", (_, theme) => {
    test.each(SURFACES)("text reads at 4.5:1 or more on %s", (surface) => {
      expect(TEXT.filter((role) => contrast(theme[role], theme[surface]) < 4.5)).toEqual([]);
    });

    test.each(SURFACES)(
      "control borders and the focus ring (the link color) show at 3:1 or more on %s",
      (surface) => {
        const roles = ["line-strong", "link"] as const;
        expect(roles.filter((role) => contrast(theme[role], theme[surface]) < 3)).toEqual([]);
      },
    );

    test("the band's focus ring (teal 400) shows at 3:1 or more on the band", () => {
      expect(contrast(palette["teal-400"], theme.band)).toBeGreaterThanOrEqual(3);
    });

    test("marks show at 3:1 or more on the page and on cards", () => {
      const surfaces = ["bg", "surface"] as const;
      expect(surfaces.filter((surface) => contrast(theme.mark, theme[surface]) < 3)).toEqual([]);
    });

    test.each(ON)("%s reads at 4.5:1 or more on %s", (text, fill) => {
      expect(contrast(theme[text], theme[fill])).toBeGreaterThanOrEqual(4.5);
    });
  });
});
