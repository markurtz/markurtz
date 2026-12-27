// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import {
  amountText,
  celsius,
  convert,
  swapAmount,
  duration,
  isoDuration,
  number,
  unitOf,
} from "../../../src/lib/recipe-units";

describe("unitOf", { tags: ["sanity"] }, () => {
  test.each([
    ["cups", "cup"],
    [" Tablespoons ", "tbsp"],
    ["TSP", "tsp"],
    ["pounds", "lb"],
    ["fl oz", "fl oz"],
    ["in", "inch"],
  ])("spells %j as %j", (unit, spelled) => {
    expect(unitOf(unit)).toBe(spelled);
  });

  test("keeps a unit the site doesn't convert as written, trimmed", () => {
    expect(unitOf(" cloves ")).toBe("cloves");
    expect(unitOf("")).toBe("");
  });
});

describe("number", { tags: ["sanity"] }, () => {
  test.each([
    [2, "2"],
    [1.5, "1 ½"],
    [0.25, "¼"],
    [0.33, "⅓"],
    [2.75, "2 ¾"],
    [0.9, "⅞"],
    [1.99, "2"],
    [0.0125, "⅛"],
    [0, "0"],
  ])("writes %d as a cook does: %j", (n, text) => {
    expect(number(n)).toBe(text);
  });

  test.each([
    [1234, "1235"],
    [236.6, "235"],
    [12.4, "12"],
    [2.34, "2.3"],
    [0.5, "0.5"],
  ])("writes %d for metric as %j", (n, text) => {
    expect(number(n, true)).toBe(text);
  });
});

describe("convert", { tags: ["sanity"] }, () => {
  test("scales US amounts, ranges included, and spells the unit the usual way", () => {
    expect(convert({ from: 2, to: 3, unit: "Cups" }, 2, "us")).toEqual({
      from: 4,
      to: 6,
      unit: "cup",
      metric: false,
    });
  });

  test("leaves a fixed amount the same at any scale", () => {
    expect(convert({ from: 1, unit: "tsp", fixed: true }, 3, "us").from).toBe(1);
    expect(convert({ from: 1, unit: "oz", fixed: true }, 3, "metric")).toMatchObject({
      from: 28.35,
      unit: "g",
      fixed: true,
      metric: true,
    });
  });

  test("turns a cup into grams when its weight is known, and milliliters when not", () => {
    expect(convert({ from: 1, unit: "cup" }, 2, "metric", 120)).toMatchObject({
      from: 240,
      unit: "g",
      metric: true,
    });
    expect(convert({ from: 1, unit: "cup" }, 1, "metric")).toMatchObject({
      from: 236.6,
      unit: "ml",
    });
  });

  test("turns weights into grams and lengths into centimeters, ranges included", () => {
    const oz = convert({ from: 2, to: 4, unit: "ounces" }, 1, "metric");
    expect(oz.unit).toBe("g");
    expect(oz.from).toBeCloseTo(56.7);
    expect(oz.to).toBeCloseTo(113.4);
    expect(convert({ from: 9, unit: "inches" }, 1, "metric")).toMatchObject({
      from: 22.86,
      unit: "cm",
    });
  });

  test("moves to kilograms and liters from a thousand up", () => {
    const lb = convert({ from: 4, unit: "lb" }, 1, "metric");
    expect(lb.unit).toBe("kg");
    expect(lb.from).toBeCloseTo(1.8144);
    const quart = convert({ from: 1, unit: "quart" }, 2, "metric");
    expect(quart.unit).toBe("l");
    expect(quart.from).toBeCloseTo(1.8928);
  });

  test("leaves spoons and counts as they are in metric", () => {
    expect(convert({ from: 2, unit: "tbsp" }, 2, "metric")).toEqual({
      from: 4,
      to: undefined,
      unit: "tbsp",
      metric: false,
    });
    expect(convert({ from: 2, to: 3, unit: "cloves" }, 0.5, "metric")).toMatchObject({
      from: 1,
      to: 1.5,
      metric: false,
    });
  });
});

describe("swapAmount", { tags: ["sanity"] }, () => {
  const sage = { from: 12, to: 15, unit: "leaves" };

  test("is the original's amount times the swap's ratio, in the swap's unit when it names one", () => {
    expect(swapAmount(sage, { ratio: 0.5 })).toEqual({ from: 6, to: 7.5, unit: "leaves" });
    expect(swapAmount({ from: 1, unit: "tbsp" }, { ratio: 1, unit: "tsp" })).toEqual({
      from: 1,
      to: undefined,
      unit: "tsp",
    });
  });

  test("is the swap's own amount when it gives one, with no range", () => {
    expect(swapAmount(sage, { ratio: 1, amount: 1, unit: "tbsp" })).toEqual({
      from: 1,
      unit: "tbsp",
      fixed: undefined,
    });
  });

  test("is nothing when the swap leaves the ingredient out", () => {
    expect(swapAmount(sage, { ratio: 1, out: true })).toBeUndefined();
  });
});

describe("amountText", { tags: ["sanity"] }, () => {
  test("a can becomes cans past one", () => {
    expect(amountText(convert({ from: 1, unit: "can" }, 2, "us"))).toBe("2 cans");
    expect(amountText(convert({ from: 2, unit: "cans" }, 0.5, "us"))).toBe("1 can");
  });

  test.each([
    [{ from: 1.5, unit: "cup" }, "1 ½ cups"],
    [{ from: 1, unit: "cup" }, "1 cup"],
    [{ from: 2, to: 3, unit: "cloves" }, "2–3 cloves"],
    [{ from: 2, unit: "pint" }, "2 pints"],
    [{ from: 1, unit: "quart" }, "1 quart"],
    [{ from: 9, unit: "inch" }, "9 inches"],
    [{ from: 1, unit: "" }, "1"],
  ])("writes %j as %j", (a, text) => {
    expect(amountText(a)).toBe(text);
  });

  test("writes metric amounts as decimals", () => {
    expect(amountText({ from: 453.6, unit: "g" }, true)).toBe("455 g");
    expect(amountText({ from: 1.8144, unit: "kg" }, true)).toBe("1.8 kg");
  });
});

describe("celsius", { tags: ["sanity"] }, () => {
  test("switches oven temperatures to Celsius, to the nearest five", () => {
    expect(celsius("Bake at 350°F for an hour.")).toBe("Bake at 175°C for an hour.");
    expect(celsius("Heat to 425 °F, then 375°F.")).toBe("Heat to 220°C, then 190°C.");
  });

  test("switches a range at both ends, and a thermometer's reading to the degree", () => {
    expect(celsius("Smoke at 225-250°F until 195 to 205°F inside.")).toBe(
      "Smoke at 107-121°C until 91 to 96°C inside.",
    );
    expect(celsius("Pull it at 130°F.")).toBe("Pull it at 54°C.");
    // Ends that round to one oven setting show it once.
    expect(celsius("Bake at 325-330°F.")).toBe("Bake at 165°C.");
    expect(celsius("Bake at 325°F to 330°F.")).toBe("Bake at 165°C.");
    expect(celsius("Heat 115 to 165°C.")).toBe("Heat 115 to 165°C.");
    // Below zero and with a decimal, each read whole.
    expect(celsius("Freeze at -4°F.")).toBe("Freeze at -20°C.");
    expect(celsius("Warm to 98.6°F.")).toBe("Warm to 37°C.");
    expect(celsius("Hold at -10 to 0°F.")).toBe("Hold at -23 to -18°C.");
    // A hyphen after a space still joins a range; it isn't a minus.
    expect(celsius("Smoke at 225 -250°F.")).toBe("Smoke at 107 -121°C.");
    expect(celsius("Chill to -10--4°F.")).toBe("Chill to -23--20°C.");
    // The scale on both ends of a range, with or without the recipe's own Celsius.
    expect(celsius("Bake at 350°F-375°F.")).toBe("Bake at 175-190°C.");
    expect(celsius("Bake at 350°F to 375°F.")).toBe("Bake at 175 to 190°C.");
    expect(celsius("Bake at 350°F to 375°F (175°C to 190°C).")).toBe("Bake at 175°C to 190°C.");
  });

  test("keeps the Celsius a recipe already gives, and drops the Fahrenheit", () => {
    expect(celsius("Sear to 130-135°F (54-57°C) inside.")).toBe("Sear to 54-57°C inside.");
    expect(celsius("Heat to 350°F (175°C) to 365°F (185°C).")).toBe("Heat to 175°C to 185°C.");
    expect(celsius("Milk (warmed to 110°F, or 43°C)")).toBe("Milk (warmed to 43°C)");
    expect(celsius("water (70 to 90°F, or 21 to 32°C)")).toBe("water (21 to 32°C)");
    expect(celsius("Bake at 500-550°F (260-290°C).")).toBe("Bake at 260-290°C.");
  });

  test("leaves other words alone", () => {
    expect(celsius("Rest 10 minutes.")).toBe("Rest 10 minutes.");
    expect(celsius("Bake at 200°C.")).toBe("Bake at 200°C.");
  });
});

describe("duration", { tags: ["sanity"] }, () => {
  test.each([
    [45, "45 min"],
    [60, "1 hr"],
    [75, "1 hr 15 min"],
    [0, "0 min"],
    [59.6, "1 hr"],
    [119.6, "2 hr"],
    [74.4, "1 hr 14 min"],
  ])("reads %d minutes as %j", (minutes, text) => {
    expect(duration(minutes)).toBe(text);
  });
});

describe("isoDuration", { tags: ["sanity"] }, () => {
  test.each([
    [45, "PT45M"],
    [60, "PT1H"],
    [75, "PT1H15M"],
    [0, "PT0M"],
    [59.6, "PT1H"],
    [119.6, "PT2H"],
  ])("writes %d minutes as %j", (minutes, text) => {
    expect(isoDuration(minutes)).toBe(text);
  });
});
