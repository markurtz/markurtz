// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A Lab project's measures as makers write them: lengths in fractional inches or millimetres,
 * materials in board feet, ounces or grams, each built N times. A project is written in its own
 * units of record (imperial or metric); the page shows them as written and switches either way.
 * Shared by the content loader, which checks every length, the page, which writes everything at
 * one build in the units of record, and the browser, which rewrites it when the visitor switches.
 * Amounts reuse the recipe pages' shape and wording (`recipe-units.ts`).
 *
 * @module
 */

import { amountText, duration, number, unitOf, type Amount } from "./recipe-units.ts";

/** The two systems a project is written in or shown in. */
export type UnitSystem = "imperial" | "metric";

/** Millimetres in each length unit, by every spelling a file may use. */
const LENGTH: Readonly<Record<string, number>> = {
  in: 25.4,
  inch: 25.4,
  inches: 25.4,
  '"': 25.4,
  ft: 304.8,
  foot: 304.8,
  feet: 304.8,
  "'": 304.8,
  mm: 1,
  cm: 10,
  m: 1000,
};

/** The length units that belong to each system. */
const IMPERIAL_LENGTHS = new Set(["in", "inch", "inches", '"', "ft", "foot", "feet", "'"]);

/** A number as written: 12, 0.75, 3/4, 1 1/2 or 1-1/2. */
const NUMBER = String.raw`(\d+(?:\.\d+)?(?:[ -]\d+\/\d+)?|\d+\/\d+)`;
const LENGTH_TEXT = new RegExp(String.raw`^${NUMBER}\s*(in|inch|inches|"|ft|foot|feet|'|mm|cm|m)$`);

/** The value of a number as written, such as "1-1/2". */
const valueOf = (text: string): number => {
  const [whole, frac] = text.includes("/")
    ? /^(\d+)[ -](\d+\/\d+)$/.test(text)
      ? (text.split(/[ -]/) as [string, string])
      : ["0", text]
    : [text, undefined];
  if (frac === undefined) return Number(whole);
  const [num, den] = frac.split("/").map(Number) as [number, number];
  return Number(whole) + num / den;
};

/** One length: its size in millimetres and the system it was written in. */
export interface Length {
  readonly mm: number;
  readonly system: UnitSystem;
}

/**
 * A length as a file writes it, such as "48 in", "17-1/2 in", "3/4 in", "4 ft" or "450 mm".
 *
 * @param text The length.
 * @returns Its size and system, or undefined when it isn't a length the site reads.
 */
export const parseLength = (text: string): Length | undefined => {
  const m = LENGTH_TEXT.exec(text.trim());
  if (!m) return undefined;
  const [, n = "", unit = ""] = m;
  const value = valueOf(n);
  if (!(value > 0)) return undefined;
  return {
    mm: value * (LENGTH[unit] as number),
    system: IMPERIAL_LENGTHS.has(unit) ? "imperial" : "metric",
  };
};

/** A fraction of an inch reduced, to the nearest sixteenth: 8/16 is 1/2. */
const sixteenths = (n: number): [whole: number, num: number, den: number] => {
  let whole = Math.floor(n);
  let num = Math.round((n - whole) * 16);
  if (num === 16) [whole, num] = [whole + 1, 0];
  let den = 16;
  while (num > 0 && num % 2 === 0) [num, den] = [num / 2, den / 2];
  return [whole, num, den];
};

/** Inches as a woodworker writes them: 23-1/2 in, 3/4 in, 48 in. */
export const inches = (n: number): string => {
  const [whole, num, den] = sixteenths(n);
  if (num === 0) return `${whole} in`;
  return whole > 0 ? `${whole}-${num}/${den} in` : `${num}/${den} in`;
};

/** Millimetres as a metric plan writes them: whole above 10, one decimal below. */
export const millimetres = (mm: number): string =>
  `${mm >= 10 ? Math.round(mm) : Math.round(mm * 10) / 10} mm`;

/**
 * A length as text in a system: as written when it's already in that system, else converted.
 *
 * @param text The length as the file writes it.
 * @param system The system to show it in.
 */
export const lengthIn = (text: string, system: UnitSystem): string => {
  const length = parseLength(text);
  if (!length || length.system === system) return text;
  return system === "metric" ? millimetres(length.mm) : inches(length.mm / 25.4);
};

/**
 * A length of stock, such as tube or dowel bought by length: inches up to ten feet, then feet;
 * millimetres up to a metre, then metres.
 */
const stockLength = (mm: number, system: UnitSystem): string => {
  if (system === "metric") return mm < 1000 ? millimetres(mm) : `${Math.round(mm / 10) / 100} m`;
  const n = mm / 25.4;
  return n < 120 ? inches(n) : `${Math.round((n / 12) * 10) / 10} ft`;
};

/** How an amount's unit converts: its factor to the other system's unit, and that unit. */
interface Conversion {
  readonly factor: number;
  readonly to: string;
}

/** Each unit a material may be written in, with what it becomes in the other system. */
const CONVERT: Readonly<Record<string, Conversion>> = {
  // Imperial to metric.
  oz: { factor: 28.35, to: "g" },
  lb: { factor: 453.6, to: "g" },
  "fl oz": { factor: 29.57, to: "ml" },
  quart: { factor: 946.4, to: "ml" },
  gallon: { factor: 3785, to: "ml" },
  "board feet": { factor: 0.00236, to: "m³" },
  "board foot": { factor: 0.00236, to: "m³" },
  "sq ft": { factor: 0.0929, to: "m²" },
  // Metric to imperial.
  g: { factor: 1 / 28.35, to: "oz" },
  kg: { factor: 1000 / 28.35, to: "oz" },
  ml: { factor: 1 / 29.57, to: "fl oz" },
  l: { factor: 1000 / 29.57, to: "fl oz" },
  "m³": { factor: 1 / 0.00236, to: "board feet" },
  "m²": { factor: 1 / 0.0929, to: "sq ft" },
};

/** The system a unit belongs to, or undefined for a count, a sheet or any unit that doesn't convert. */
export const systemOf = (unit: string): UnitSystem | undefined => {
  const u = unitOf(unit);
  if (u in LENGTH) return IMPERIAL_LENGTHS.has(u) ? "imperial" : "metric";
  const c = CONVERT[u];
  if (!c) return undefined;
  return ["g", "ml", "m³", "m²"].includes(c.to) ? "imperial" : "metric";
};

/** A metric number: two significant figures below 1, one decimal below 10, else whole. */
const metricNumber = (n: number): string =>
  n < 1
    ? String(Number(n.toPrecision(2)))
    : n < 10
      ? String(Math.round(n * 10) / 10)
      : String(Math.round(n));

/** A converted amount, moved up to kilograms, litres or pounds when it gets large. */
const tidy = (n: number, unit: string): [number, string] => {
  if (unit === "g" && n >= 1000) return [n / 1000, "kg"];
  if (unit === "ml" && n >= 1000) return [n / 1000, "l"];
  if (unit === "oz" && n >= 16) return [n / 16, "lb"];
  if (unit === "fl oz" && n >= 128) return [n / 128, "gallon"];
  return [n, unit];
};

/** A unit's name for an amount, made plural where English does. */
const plural = (unit: string, n: number): string =>
  unit === "gallon" && n > 1 ? "gallons" : unit === "board feet" && n === 1 ? "board foot" : unit;

/**
 * A material's amount built N times, as text in a system: as written in its own system, else
 * converted. A fixed amount (`{=4}`) stays the same at any count.
 *
 * @param a The amount at one build.
 * @param builds How many are built.
 * @param system The system to show it in.
 */
export const materialText = (a: Amount, builds: number, system: UnitSystem): string => {
  const k = a.fixed ? 1 : builds;
  const unit = unitOf(a.unit);
  const own = systemOf(unit);
  const metric = system === "metric";
  const n = (v: number): string => (metric ? metricNumber(v) : number(v));
  const text = (from: number, to: number | undefined, u: string): string =>
    `${n(from)}${to === undefined ? "" : `–${n(to)}`}${u ? ` ${plural(u, to ?? from)}` : ""}`;
  const from = a.from * k;
  const to = a.to === undefined ? undefined : a.to * k;
  if (own === undefined || own === system)
    return metric
      ? text(from, to, unit)
      : amountText({ ...a, from, to, unit: plural(unit, to ?? from) });
  const mm = LENGTH[unit];
  if (mm !== undefined) {
    const show = (v: number): string => stockLength(v * mm, system);
    return to === undefined ? show(from) : `${show(from).replace(/ \S+$/, "")}–${show(to)}`;
  }
  const c = CONVERT[unit] as Conversion;
  const [big, to2] = tidy(from * c.factor, c.to);
  const ratio = big / (from * c.factor);
  return text(big, to === undefined ? undefined : to * c.factor * ratio, to2);
};

/**
 * What N builds make: as written for one, else "2 × 1 bench", which reads right whatever the
 * words are.
 *
 * @param makes What one build makes, such as "1 set (12 holders)".
 * @param builds How many are built.
 */
export const makesText = (makes: string, builds: number): string =>
  builds === 1 ? makes : `${builds} × ${makes}`;

/**
 * Milliseconds in a wait such as ~glue{1%hour} or ~cure{2%days}, from the end of its range.
 *
 * @param a The wait's amount; a unit that isn't days, hours or seconds is minutes.
 */
export const waitMs = (a: Amount): number => {
  const n = a.to ?? a.from;
  const per = /^d/i.test(a.unit) ? 1440 : /^h/i.test(a.unit) ? 60 : /^s/i.test(a.unit) ? 1 / 60 : 1;
  return Math.round(n * per * 60_000);
};

/**
 * Rows as CSV: every cell quoted when it holds a comma, a quote or a line break.
 *
 * @param rows The rows, header first.
 */
export const csv = (rows: readonly (readonly string[])[]): string =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\n");

/**
 * A cost as money, such as $180 or €42.50.
 *
 * @param amount The amount.
 * @param currency Its ISO 4217 code.
 */
export const money = (amount: number, currency: string): string =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);

/**
 * A build time as minutes, for structured data: "2 days", "5 h 40 min" or "3 hours".
 *
 * @param text The time as written.
 * @returns The minutes, or undefined when it names no days, hours or minutes.
 */
export const minutesOf = (text: string): number | undefined => {
  const parts = [
    ...text.matchAll(
      /(\d+(?:\.\d+)?)\s*(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi,
    ),
  ];
  if (parts.length === 0) return undefined;
  return parts.reduce((sum, [, n, u = ""]) => {
    const unit = u.toLowerCase();
    const per = unit.startsWith("d") ? 1440 : unit.startsWith("h") ? 60 : 1;
    return sum + Number(n) * per;
  }, 0);
};

/**
 * Minutes as an ISO 8601 duration: whole days as P2D, the rest as PT5H40M.
 *
 * @param minutes The time in minutes.
 */
export const isoSpan = (minutes: number): string => {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = Math.round(minutes % 60);
  const time = `${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
  return `P${d ? `${d}D` : ""}${time ? `T${time}` : d ? "" : "T0M"}`;
};

/**
 * A wait as a maker reads it: "1 hr", "2 hr 42 min", or "2 days" for whole days.
 *
 * @param a The wait's amount.
 */
export const waitText = (a: Amount): string => {
  const minutes = waitMs(a) / 60_000;
  const days = minutes / 1440;
  if (minutes >= 1440 && Number.isInteger(days)) return `${days} day${days > 1 ? "s" : ""}`;
  const base = duration(waitMs({ ...a, to: undefined }) / 60_000);
  return a.to === undefined ? base : `${base}–${duration(minutes)}`;
};
