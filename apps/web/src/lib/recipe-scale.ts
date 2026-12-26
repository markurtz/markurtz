// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe's scale as a visitor types it: "1.5", "1 1/2", "¾" or "2x", or as a number of servings.
 * Shared by the recipe page's script and its tests.
 *
 * @module
 */

/** The smallest and largest scale the page offers. */
const SCALE_MIN = 0.1;
const SCALE_MAX = 20;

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
 * A count as a yield writes it: "2 1/4" or "1 ½", "3/4" or "3 / 4", "1.5" or "4", or "½". The
 * longer forms come first, so a fraction is never read as its numerator alone.
 */
const COUNT = String.raw`\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?(?:\s*[⅛¼⅓⅜½⅝⅔¾⅞])?|[⅛¼⅓⅜½⅝⅔¾⅞]`;

/** A yield that starts with a count or a range of them, after an "About" or "Makes". */
const YIELD = new RegExp(
  String.raw`^(\s*(?:(?:about|makes|enough for(?: about)?)\s+)?)(${COUNT})(?:(\s*(?:to|[–-])\s*)(${COUNT}))?(?=\s|$)(\s+cups?\b)?`,
  "i",
);

/** The fractions a scaled yield is written in, to the nearest eighth, as recipes measure. */
const MARKS: readonly (readonly [number, string])[] = [
  [0, ""],
  [1 / 8, "1/8"],
  [1 / 4, "1/4"],
  [1 / 3, "1/3"],
  [3 / 8, "3/8"],
  [1 / 2, "1/2"],
  [5 / 8, "5/8"],
  [2 / 3, "2/3"],
  [3 / 4, "3/4"],
  [7 / 8, "7/8"],
  [1, ""],
];

/**
 * A scaled count as a yield writes it, and the value it shows: one written in fractions stays in
 * them at any size, to a common fraction and never less than an eighth; any other is whole when
 * it's large.
 */
const countText = (v: number, fractions: boolean): { text: string; shown: number } => {
  if (!fractions) {
    const shown = v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
    return { text: String(shown), shown };
  }
  const whole = Math.floor(v);
  const rest = v - whole;
  const [at, mark] = MARKS.reduce((a, b) =>
    Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a,
  );
  const n = whole + (at === 1 ? 1 : 0);
  if (n === 0 && !mark) return { text: "1/8", shown: 1 / 8 };
  if (!mark) return { text: String(n), shown: n };
  return { text: n > 0 ? `${n} ${mark}` : mark, shown: n + at };
};

/** The count a yield starts with and the word after it: "2 flatbread" in "2 flatbread (12-inch)". */
const ONE_OF = /^(\s*(?:(?:about|makes)\s+)?[\d.]+\s+)([a-z]+)\b/i;

/** A thing's name for more than one of it: loaves, batches, flatbreads. */
const plural = (word: string): string => {
  if (/(?:s|x|ch|sh)$/i.test(word)) return `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(?:oaf|alf)$/i.test(word)) return `${word.slice(0, -1)}ves`;
  return `${word}s`;
};

/**
 * The servings or yield fact scaled: a count, or a range of them, at the start, after an "About"
 * or "Makes" if there is one, such as "24 cookies", "4 to 6 servings" or "About 2 1/4 cups".
 * Fractions stay fractions, a cup becomes cups as it grows, and one of a thing becomes several:
 * "1 loaf (1½ lb)" doubled is "2 loaves (1½ lb)". Anything else, such as "One 12-inch flatbread",
 * stays as written.
 *
 * @param text The fact as the page writes it at 1×.
 * @param scale How many times the recipe.
 */
export const scaleCount = (text: string, scale: number): string => {
  let many = false;
  const scaled = text.replace(
    YIELD,
    (_, pad: string, from: string, sep?: string, to?: string, cup?: string) => {
      const fractions = /[/⅛¼⅓⅜½⅝⅔¾⅞]/.test(from + (to ?? "")) || Boolean(cup);
      const a = countText((parseQuantity(from) ?? 0) * scale, fractions);
      const b =
        to === undefined ? undefined : countText((parseQuantity(to) ?? 0) * scale, fractions);
      const range = b === undefined ? "" : `${sep ?? " to "}${b.text}`;
      const last = (b ?? a).shown;
      const unit = cup ? cup.replace(/cups?/i, last > 1 ? "cups" : "cup") : "";
      // One of a thing that grows past one names the thing in the plural.
      many = !cup && to === undefined && parseQuantity(from) === 1 && last > 1;
      return `${pad}${a.text}${range}${unit}`;
    },
  );
  return many
    ? scaled.replace(ONE_OF, (_, count: string, word: string) => count + plural(word))
    : scaled;
};
