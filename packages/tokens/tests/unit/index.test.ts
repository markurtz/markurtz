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
