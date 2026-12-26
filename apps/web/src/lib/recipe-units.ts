// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe's amounts as cooks write them: scaled, in US units or metric, with fractions such as
 * 1 ½. Shared by the page, which writes every amount at 1× in US units, and the browser, which
 * rewrites them when the visitor scales, switches units or swaps an ingredient.
 *
 * @module
 */

/** One amount: a number or a range, its unit and whether it stays put when the recipe scales. */
export interface Amount {
  readonly from: number;
  readonly to?: number | undefined;
  readonly unit: string;
  /** Salt, yeast and the like: the same at any scale. */
  readonly fixed?: boolean | undefined;
}

/** The units the visitor picks between. */
export type System = "us" | "metric";

/** How a unit is spelled, by what a recipe file may write. */
const SPELL: Readonly<Record<string, string>> = {
  cup: "cup",
  cups: "cup",
  c: "cup",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tsp: "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  "fl oz": "fl oz",
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  pint: "pint",
  pints: "pint",
  quart: "quart",
  quarts: "quart",
  inch: "inch",
  inches: "inch",
  in: "inch",
  can: "can",
  cans: "can",
};

/** Milliliters in each US volume. */
const ML: Readonly<Record<string, number>> = {
  cup: 236.6,
  "fl oz": 29.57,
  pint: 473.2,
  quart: 946.4,
};

/** Grams in each US weight. */
const G: Readonly<Record<string, number>> = { oz: 28.35, lb: 453.6 };

/** The unit's usual spelling, or the unit as written when it isn't one the site converts. */
export const unitOf = (unit: string): string => SPELL[unit.trim().toLowerCase()] ?? unit.trim();

/** Fractions cooks write, by how far past the whole number they are. */
const FRACTIONS: readonly (readonly [number, string])[] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [3 / 8, "⅜"],
  [1 / 2, "½"],
  [5 / 8, "⅝"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];

/**
 * A number as a cook writes it: 1 ½ for a US measure, 1.5 or a whole number of grams for metric.
 *
 * @param n The number.
 * @param exact Write a decimal rather than the nearest fraction (metric).
 */
export const number = (n: number, exact = false): string => {
  if (exact) {
    if (n >= 100) return String(Math.round(n / 5) * 5);
    if (n >= 10) return String(Math.round(n));
    return String(Math.round(n * 10) / 10);
  }
  const whole = Math.floor(n + 1 / 32);
  const rest = n - whole;
  // An amount too small for any fraction still says there is some: the smallest one.
  if (rest < 1 / 32)
    return whole === 0 && n > 0 ? (FRACTIONS[0] as [number, string])[1] : String(whole);
  const [, mark] = FRACTIONS.reduce((a, b) =>
    Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a,
  );
  return whole > 0 ? `${whole} ${mark}` : mark;
};

/** A unit's name for an amount, made plural where English does. */
const unitWord = (unit: string, n: number): string => {
  if (unit === "cup" && n > 1) return "cups";
  if (["pint", "quart", "inch", "can"].includes(unit) && n > 1)
    return unit === "inch" ? "inches" : `${unit}s`;
  return unit;
};

/**
 * An amount, scaled and in the units asked for.
 *
 * @param a The amount as the recipe gives it, at 1×.
 * @param scale How many times the recipe.
 * @param system US units or metric.
 * @param perCup Grams in a cup of this ingredient, when known; without it a cup turns into milliliters.
 * @returns The amount, and whether it's in grams or milliliters.
 */
export const convert = (
  a: Amount,
  scale: number,
  system: System,
  perCup?: number,
): Amount & { metric: boolean } => {
  const k = a.fixed ? 1 : scale;
  const unit = unitOf(a.unit);
  const at = (n: number): number => n * k;
  if (system === "us") return { ...a, from: at(a.from), to: a.to && at(a.to), unit, metric: false };
  let factor: number | undefined;
  let to = unit;
  if (unit === "cup" && perCup) [factor, to] = [perCup, "g"];
  else if (ML[unit]) [factor, to] = [ML[unit], "ml"];
  else if (G[unit]) [factor, to] = [G[unit], "g"];
  else if (unit === "inch") [factor, to] = [2.54, "cm"];
  if (!factor) return { ...a, from: at(a.from), to: a.to && at(a.to), unit, metric: false };
  const f = factor;
  const big = (n: number): boolean => n * f >= 1000 && (to === "g" || to === "ml");
  const bigger = big(at(a.from));
  const out = (n: number): number => (n * f) / (bigger ? 1000 : 1);
  return {
    from: out(at(a.from)),
    to: a.to && out(at(a.to)),
    unit: bigger ? (to === "g" ? "kg" : "l") : to,
    fixed: a.fixed,
    metric: true,
  };
};

/** What a swap says about its amount: a share of the original's, its own, or none at all. */
interface SwapAmount {
  readonly ratio: number;
  readonly amount?: number | undefined;
  readonly unit?: string | undefined;
  readonly out?: boolean | undefined;
}

/**
 * The amount a swap asks for at 1×: its own amount when it gives one, else the original's times
 * its ratio, in the swap's unit when it names one. None when the swap leaves the ingredient out.
 *
 * @param base The original ingredient's amount.
 * @param sw The swap chosen.
 */
export const swapAmount = (base: Amount, sw: SwapAmount): Amount | undefined => {
  if (sw.out) return undefined;
  const unit = sw.unit ?? base.unit;
  if (sw.amount !== undefined) return { from: sw.amount, unit, fixed: base.fixed };
  return { ...base, from: base.from * sw.ratio, to: base.to && base.to * sw.ratio, unit };
};

/**
 * An amount as text, such as "1 ½ cups", "2–3 cloves" or "450 g".
 *
 * @param a The amount, already converted.
 * @param metric Write decimals rather than fractions.
 */
export const amountText = (a: Amount, metric = false): string => {
  const n = (v: number): string => number(v, metric);
  const value = a.to === undefined ? n(a.from) : `${n(a.from)}–${n(a.to)}`;
  const unit = unitWord(a.unit, a.to ?? a.from);
  return unit ? `${value} ${unit}` : value;
};

/** One temperature, whole, below zero or with a decimal: "350", "-4", "98.6". */
const DEGREE = String.raw`(?<![\d.])-?\d{1,3}(?:\.\d+)?`;

/**
 * A temperature or a range of them, in one scale: "350°F", "130-135°F", "70 to 90°F", or with the
 * scale on both ends, "350°F to 375°F".
 */
const degrees = (scale: "F" | "C"): string =>
  String.raw`${DEGREE}(?:(?:\s?°${scale})?\s*(?:[–-]|to)\s*${DEGREE})?\s?°${scale}`;

/** A Fahrenheit temperature followed by the Celsius the recipe already gives for it. */
const BOTH = new RegExp(
  String.raw`${degrees("F")}(?:\s*\(\s*(${degrees("C")})\s*\)|,\s*or\s+(${degrees("C")}))`,
  "g",
);

/** A Fahrenheit temperature, or range, with no Celsius beside it: each end, and what joins them. */
const FAHRENHEIT = new RegExp(
  String.raw`(${DEGREE})(?:(?:\s?°F)?(\s*(?:[–-]|to)\s*)(${DEGREE}))?\s?°F`,
  "g",
);

/**
 * One Fahrenheit temperature in Celsius: an oven's to the nearest five, as ovens are set, and a
 * thermometer's (under 300°F) to the degree.
 */
const toCelsius = (f: number): number => {
  const c = ((f - 32) * 5) / 9;
  return f >= 300 ? Math.round(c / 5) * 5 : Math.round(c);
};

/**
 * Temperatures in a step's words, switched to Celsius for metric. Where the recipe gives the
 * Celsius beside the Fahrenheit, as in "350°F (175°C)" or "110°F, or 43°C", its own Celsius stays
 * and the Fahrenheit goes; a range keeps both ends.
 *
 * @param text A step's words, such as "Bake at 350°F".
 */
export const celsius = (text: string): string =>
  text
    .replace(BOTH, (_, inBrackets?: string, afterOr?: string) => inBrackets ?? afterOr ?? "")
    .replace(FAHRENHEIT, (_, from: string, sep?: string, to?: string) => {
      const low = toCelsius(Number(from));
      return to === undefined ? `${low}°C` : `${low}${sep ?? ""}${toCelsius(Number(to))}°C`;
    })
    // A range whose two ends round to one setting, written either way, is just that setting.
    .replace(new RegExp(String.raw`(${DEGREE})(?:°C)?\s*(?:[–-]|to)\s*\1°C`, "g"), "$1°C");

/**
 * Minutes as a cook reads them: "45 min", "1 hr 15 min".
 *
 * @param minutes The time in minutes.
 */
export const duration = (minutes: number): string => {
  // Rounded first, so 59.6 minutes is an hour and never "60 min".
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h ? `${h} hr` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
};

/**
 * Minutes as an ISO 8601 duration for structured data: PT1H15M.
 *
 * @param minutes The time in minutes.
 */
export const isoDuration = (minutes: number): string => {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `PT${h ? `${h}H` : ""}${m || !h ? `${m}M` : ""}`;
};
