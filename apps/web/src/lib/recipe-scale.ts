// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe's scale as a visitor types it: "1.5", "1 1/2", "¾" or "2x", or as a number of servings.
 * Shared by the recipe page's script and its tests.
 *
 * @module
 */

/** The smallest and largest scale the page offers. */
export const SCALE_MIN = 0.1;
export const SCALE_MAX = 20;

/** The fraction characters a visitor may paste, by value. */
const VULGAR: Readonly<Record<string, number>> = {
  "⅛": 1 / 8,
  "¼": 1 / 4,
  "⅓": 1 / 3,
  "⅜": 3 / 8,
  "½": 1 / 2,
  "⅝": 5 / 8,
  "⅔": 2 / 3,
  "¾": 3 / 4,
  "⅞": 7 / 8,
};

/**
 * A number as someone types it: a decimal (a comma counts as the point), a fraction, a whole
 * number and a fraction, or any of those with an × before or after.
 *
 * @param text What was typed.
 * @returns The number, or undefined when it isn't one or isn't above zero.
 */
export const parseQuantity = (text: string): number | undefined => {
  let s = text
    .trim()
    .toLowerCase()
    .replace(/^[x×*]\s*|\s*[x×*]$/g, "")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/⁄/g, "/");
  let extra = 0;
  const mark = s.match(/[⅛¼⅓⅜½⅝⅔¾⅞]$/);
  if (mark) {
    extra = VULGAR[mark[0]] ?? 0;
    s = s.slice(0, -1).trim();
    if (s === "") return extra;
  }
  let n: number | undefined;
  const mixed = s.match(/^(\d+)(?:\s+|-)(\d+)\s*\/\s*(\d+)$/);
  const frac = s.match(/^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/);
  if (mixed) n = Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  else if (frac) n = Number(frac[1]) / Number(frac[2]);
  else if (/^(\d+\.?\d*|\.\d+)$/.test(s)) n = Number(s);
  if (n === undefined) return undefined;
  n += extra;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** A scale held to the range the page offers. */
export const clampScale = (n: number): number => Math.min(SCALE_MAX, Math.max(SCALE_MIN, n));

/**
 * A scale typed into the custom box, held to the range.
 *
 * @param text What was typed, such as "1 1/2" or "2x".
 * @returns The scale, or undefined when the text isn't a number.
 */
export const parseScale = (text: string): number | undefined => {
  const n = parseQuantity(text);
  return n === undefined ? undefined : clampScale(n);
};

/**
 * The scale for a number of servings typed in, held to the range.
 *
 * @param text What was typed, such as "6".
 * @param base The servings the recipe makes at 1×.
 * @returns The scale, or undefined when the text isn't a number or the recipe has no servings.
 */
export const scaleForServings = (text: string, base: number): number | undefined => {
  const n = parseQuantity(text);
  return n === undefined || !(base > 0) ? undefined : clampScale(n / base);
};

/**
 * A count as a box shows it: at most two decimals, none when it's whole.
 *
 * @param n The number, such as 1.5 or 0.333.
 */
export const plain = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * The servings fact scaled: a plain number, or text that starts with one such as "24 cookies".
 * Anything else, such as "About 1 cup", stays as written.
 *
 * @param text The fact as the page writes it at 1×.
 * @param scale How many times the recipe.
 */
export const scaleCount = (text: string, scale: number): string =>
  text.replace(/^(\s*)(\d+(?:\.\d+)?)(?=\s|$)/, (_, pad: string, n: string) => {
    const v = Number(n) * scale;
    return `${pad}${String(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10)}`;
  });
