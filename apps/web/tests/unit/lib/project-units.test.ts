// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's measures: lengths read and written in fractional inches or millimetres, materials
// built N times and switched between imperial and metric, waits, money, build times and CSV.
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import {
  csv,
  inches,
  isoSpan,
  lengthIn,
  makesText,
  materialText,
  millimetres,
  minutesOf,
  money,
  parseLength,
  systemOf,
  waitMs,
  waitText,
} from "../../../src/lib/project-units";

describe("lengths", { tags: ["sanity"] }, () => {
  test.each([
    ["48 in", 1219.2, "imperial"],
    ["17-1/2 in", 444.5, "imperial"],
    ["1 1/2 in", 38.1, "imperial"],
    ["3/4 in", 19.05, "imperial"],
    ['2"', 50.8, "imperial"],
    ["4 ft", 1219.2, "imperial"],
    ["450 mm", 450, "metric"],
    ["4.5 cm", 45, "metric"],
    ["1.2 m", 1200, "metric"],
  ])("%s is read", (text, mm, system) => {
    const length = parseLength(text);
    expect(length?.mm).toBeCloseTo(mm);
    expect(length?.system).toBe(system);
  });

  test.each(["long", "48", "0 in", "in", "4 yd", "-2 in"])("%s is not a length", (text) => {
    expect(parseLength(text)).toBeUndefined();
  });

  test("inches are written to the nearest sixteenth, as woodworkers do", () => {
    expect([inches(48), inches(23.5), inches(0.75), inches(2.0625), inches(3.99)]).toEqual([
      "48 in",
      "23-1/2 in",
      "3/4 in",
      "2-1/16 in",
      "4 in",
    ]);
  });

  test("millimetres are whole above ten, one decimal below", () => {
    expect([millimetres(444.5), millimetres(6.35)]).toEqual(["445 mm", "6.4 mm"]);
  });

  test("a length shows as written in its own system and converts to the other", () => {
    expect(lengthIn("17-1/2 in", "imperial")).toBe("17-1/2 in");
    expect(lengthIn("17-1/2 in", "metric")).toBe("445 mm");
    expect(lengthIn("600 mm", "imperial")).toBe("23-5/8 in");
    expect(lengthIn("odd", "metric")).toBe("odd");
  });

  test("any length in inches survives a trip to millimetres and back within a sixteenth (fast-check)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1600 }), (sixteenths) => {
        const text = inches(sixteenths / 16);
        const mm = parseLength(text)?.mm ?? 0;
        expect(Math.abs(mm / 25.4 - sixteenths / 16)).toBeLessThan(1 / 32);
      }),
    );
  });
});

describe("materials", { tags: ["sanity"] }, () => {
  test("each unit belongs to a system, or to none", () => {
    expect([systemOf("in"), systemOf("mm"), systemOf("oz"), systemOf("g")]).toEqual([
      "imperial",
      "metric",
      "imperial",
      "metric",
    ]);
    expect([systemOf("board feet"), systemOf("m³"), systemOf("sheet"), systemOf("")]).toEqual([
      "imperial",
      "metric",
      undefined,
      undefined,
    ]);
  });

  test("in its own system it is written as the recipes write it, built N times", () => {
    expect(materialText({ from: 14, unit: "board feet" }, 1, "imperial")).toBe("14 board feet");
    expect(materialText({ from: 1, unit: "board feet" }, 1, "imperial")).toBe("1 board foot");
    expect(materialText({ from: 0.5, unit: "sheet" }, 1, "imperial")).toBe("½ sheet");
    expect(materialText({ from: 4, unit: "oz" }, 2, "imperial")).toBe("8 oz");
    expect(materialText({ from: 180, unit: "g" }, 1, "metric")).toBe("180 g");
    expect(materialText({ from: 0.24, unit: "m²" }, 1, "metric")).toBe("0.24 m²");
    expect(materialText({ from: 2, to: 3, unit: "" }, 2, "metric")).toBe("4–6");
  });

  test("a fixed amount stays the same at any count", () => {
    expect(materialText({ from: 14, unit: "", fixed: true }, 3, "imperial")).toBe("14");
  });

  test("it converts to the other system, moving up a unit when it gets large", () => {
    expect(materialText({ from: 4, unit: "oz" }, 1, "metric")).toBe("113 g");
    expect(materialText({ from: 3, unit: "lb" }, 1, "metric")).toBe("1.4 kg");
    expect(materialText({ from: 8, unit: "fl oz" }, 1, "metric")).toBe("237 ml");
    expect(materialText({ from: 2, unit: "gallon" }, 1, "metric")).toBe("7.6 l");
    expect(materialText({ from: 14, unit: "board feet" }, 1, "metric")).toBe("0.033 m³");
    expect(materialText({ from: 180, unit: "g" }, 1, "imperial")).toBe("6 ⅓ oz");
    expect(materialText({ from: 2, unit: "kg" }, 1, "imperial")).toBe("4 ⅜ lb");
    expect(materialText({ from: 5, unit: "l" }, 1, "imperial")).toBe("1 ⅓ gallons");
    expect(materialText({ from: 1, unit: "l" }, 1, "imperial")).toBe("33 ⅞ fl oz");
    expect(materialText({ from: 0.24, unit: "m²" }, 1, "imperial")).toBe("2 ⅝ sq ft");
    expect(materialText({ from: 1, to: 2, unit: "oz" }, 1, "metric")).toBe("28–57 g");
  });

  test("stock bought by length converts to inches or feet, millimetres or metres", () => {
    expect(materialText({ from: 36, unit: "in" }, 1, "imperial")).toBe("36 inches");
    expect(materialText({ from: 36, unit: "in" }, 1, "metric")).toBe("914 mm");
    expect(materialText({ from: 8, unit: "ft" }, 1, "metric")).toBe("2.44 m");
    expect(materialText({ from: 1.2, unit: "m" }, 1, "imperial")).toBe("47-1/4 in");
    expect(materialText({ from: 6, unit: "m" }, 1, "imperial")).toBe("19.7 ft");
    expect(materialText({ from: 1, to: 2, unit: "m" }, 1, "imperial")).toBe("39-3/8–78-3/4 in");
  });

  test("N builds make N times one", () => {
    expect([makesText("1 bench", 1), makesText("1 bench", 2)]).toEqual(["1 bench", "2 × 1 bench"]);
  });
});

describe("waits", { tags: ["sanity"] }, () => {
  test("a wait's length counts from the end of its range", () => {
    expect([
      waitMs({ from: 1, unit: "hour" }),
      waitMs({ from: 2, unit: "days" }),
      waitMs({ from: 30, unit: "sec" }),
      waitMs({ from: 10, to: 15, unit: "min" }),
    ]).toEqual([3_600_000, 172_800_000, 30_000, 900_000]);
  });

  test("a wait is written as a maker reads it", () => {
    expect([
      waitText({ from: 1, unit: "hour" }),
      waitText({ from: 2.7, unit: "hours" }),
      waitText({ from: 24, unit: "hours" }),
      waitText({ from: 1, unit: "day" }),
      waitText({ from: 2, unit: "days" }),
      waitText({ from: 10, to: 15, unit: "min" }),
    ]).toEqual(["1 hr", "2 hr 42 min", "1 day", "1 day", "2 days", "10 min–15 min"]);
  });
});

describe("facts", { tags: ["sanity"] }, () => {
  test("money is written in its currency, cents only when it has them", () => {
    expect([money(180, "USD"), money(42.5, "EUR")]).toEqual(["$180", "€42.50"]);
  });

  test("a build time is read as minutes", () => {
    expect([
      minutesOf("2 days"),
      minutesOf("5 h 40 min"),
      minutesOf("3 hours"),
      minutesOf("1.5 d"),
      minutesOf("a weekend"),
    ]).toEqual([2880, 340, 180, 2160, undefined]);
  });

  test("minutes are written as an ISO 8601 span", () => {
    expect([isoSpan(2880), isoSpan(340), isoSpan(1500), isoSpan(0)]).toEqual([
      "P2D",
      "PT5H40M",
      "P1DT1H",
      "PT0M",
    ]);
  });

  test("CSV quotes the cells that need it", () => {
    expect(
      csv([
        ["part", "note"],
        ["top", 'glue-up, 3 "boards"'],
        ["leg", "line\nbreak"],
      ]),
    ).toBe('part,note\ntop,"glue-up, 3 ""boards"""\nleg,"line\nbreak"');
  });
});
