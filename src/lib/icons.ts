// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's icon set, ported from the mock's `src/icons.mjs` (N-141). Every glyph is drawn as the
 * monogram's chisel marker stroke in one color, leaning 10 degrees, with ink dots at every corner
 * and line end (option J1, 2026-11-23).
 *
 * Each glyph lists:
 *   p  the form, as polylines of "x,y" points on a 24-unit grid (a trailing "z" closes the shape)
 *   d  optional free-standing dots that are part of the picture (a keyhole, a marked day)
 *   n, m, k  joints and marker from earlier versions; kept for reference, not drawn
 *
 * @module
 */

/** One glyph's drawing data. */
export interface Glyph {
  /** The form, as polylines; a leading "~" makes a smooth curve, a trailing "z" closes it. */
  readonly p: readonly string[];
  /** Free-standing dots. */
  readonly d?: string;
  /** Joints from earlier versions, kept for reference. */
  readonly n?: string;
  /** Marker points from earlier versions, kept for reference. */
  readonly m?: string;
  /** The marker's point from earlier versions, kept for reference. */
  readonly k?: string;
}

/** A point on the 24-unit grid. */
type Point = [number, number];
/** A dot; `node` marks a corner, line end or free dot. */
type Dot = Point & { node?: boolean };
/** A stretch of a form between two corners. */
interface Run {
  readonly d: string;
  readonly fine: Point[];
  readonly closed: boolean;
}
/** The detail levels: sm is 20 px and below, md 21 to 28 px, lg above 28 px. */
export type IconSize = "sm" | "md" | "lg";

/** The forms as drawn, upright. GLYPHS below is the same set with the monogram's lean applied. */
export const UPRIGHT: Record<string, Glyph> = {
  /* ---------- arrows and controls ---------- */
  "arrow-right": {
    p: ["3.5,12 20.5,12", "14.5,6 20.5,12 14.5,18"],
    n: "14.5,6 14.5,18",
    m: "",
    k: "3.5,12",
  },
  "arrow-left": {
    p: ["20.5,12 3.5,12", "9.5,6 3.5,12 9.5,18"],
    n: "9.5,6 9.5,18",
    m: "",
    k: "20.5,12",
  },
  "arrow-up-right": {
    p: ["4.5,19.5 19,5", "9,5 19,5 19,15"],
    n: "9,5 19,15",
    m: "",
    k: "4.5,19.5",
  },
  "chevron-right": { p: ["9,4.5 16.5,12 9,19.5"], n: "9,4.5 9,19.5", m: "", k: "16.5,12" },
  "chevron-down": { p: ["4.5,9 12,16.5 19.5,9"], n: "4.5,9 19.5,9", m: "", k: "12,16.5" },
  menu: {
    p: ["3,6 20.5,6", "3,12 20.5,12", "3,18 13.5,18"],
    n: "20.5,6 20.5,12",
    m: "3,6 3,12 3,18",
    k: "13.5,18",
  },
  x: { p: ["5,5 19,19", "19,5 5,19"], n: "5,5 19,5 19,19 5,19", m: "", k: "12,12" },
  check: { p: ["3.5,12.5 9.5,18.5 20.5,6"], n: "3.5,12.5 20.5,6", m: "", k: "9.5,18.5" },
  plus: { p: ["12,4 12,20", "4,12 20,12"], n: "12,4 20,12 12,20 4,12", m: "", k: "12,12" },
  search: {
    p: [
      "~17,10.5 15.1,15.1 10.5,17 5.9,15.1 4,10.5 5.9,5.9 10.5,4 15.1,5.9z",
      "15.1,15.1 20.5,20.5",
    ],
    n: "6,6 15,6 6,15 20.5,20.5",
    m: "10.5,4.5 16.5,10.5 4.5,10.5 10.5,16.5",
    k: "15,15",
  },
  filter: {
    p: ["3,6 21,6", "6,12 18,12", "9.5,18 14.5,18"],
    n: "3,6 21,6 6,12 18,12",
    m: "9.5,18",
    k: "14.5,18",
  },
  grid: {
    p: ["4,4 20,4 20,20 4,20z", "12,4 12,20", "4,12 20,12"],
    n: "4,4 20,4 20,20 4,20",
    m: "12,4 20,12 12,20 4,12",
    k: "12,12",
  },
  copy: {
    p: ["8.5,8.5 20,8.5 20,20 8.5,20z", "4,15 4,4 15,4"],
    n: "4,4 20,8.5 20,20 8.5,20",
    m: "4,15 15,4",
    k: "8.5,8.5",
  },
  download: {
    p: ["12,3.5 12,15", "6.5,9.5 12,15 17.5,9.5", "4,20.5 20,20.5"],
    n: "12,3.5 6.5,9.5 17.5,9.5 4,20.5 20,20.5",
    m: "",
    k: "12,15",
  },
  link: {
    p: [
      "10.5,13.5 13.5,10.5",
      "~11,7 14,4 17.5,4 20,6.5 20,10 17,13",
      "~13,17 10,20 6.5,20 4,17.5 4,14 7,11",
    ],
    n: "14,4 20,10 10,20 4,14",
    m: "17.5,4 20,6.5 6.5,20 4,17.5 11,7 13,17",
    k: "13.5,10.5",
  },
  printer: {
    p: [
      "6.5,17 3,17 3,9 21,9 21,17 17.5,17",
      "6.5,9 6.5,3.5 17.5,3.5 17.5,9",
      "6.5,14 17.5,14 17.5,20.5 6.5,20.5z",
    ],
    n: "3,9 21,9 6.5,20.5 17.5,20.5 6.5,3.5",
    m: "3,17 21,17 6.5,14 17.5,14",
    k: "17.5,3.5",
  },

  /* ---------- theme ---------- */
  sun: {
    p: [
      "~16.3,12 15.04,15.04 12,16.3 8.96,15.04 7.7,12 8.96,8.96 12,7.7 15.04,8.96z",
      "12,2.2 12,4.6",
      "12,19.4 12,21.8",
      "2.2,12 4.6,12",
      "19.4,12 21.8,12",
      "5.1,5.1 6.8,6.8",
      "17.2,17.2 18.9,18.9",
      "5.1,18.9 6.8,17.2",
      "17.2,6.8 18.9,5.1",
    ],
    n: "12,2.5 21.5,12 12,21.5 2.5,12",
    m: "17.3,6.7 17.3,17.3 6.7,17.3 6.7,6.7",
    k: "12,12",
  },
  moon: {
    p: [
      "~12.5,3 7.5,4.8 4,9 3.6,14 6.2,18.2 10.5,20.4 15.5,20 19.2,17 21,12.5",
      "~21,12.5 16.5,14 12.5,12.3 10.6,8.3 12.5,3",
    ],
    n: "12.5,3 3.5,13.5 10.5,20.5 21,12.5",
    m: "4,8.5 6,18 15.5,20 16.5,14",
    k: "12.5,12.5",
  },
  monitor: {
    p: ["3,4 21,4 21,16 3,16z", "12,16 12,20.5", "7.5,20.5 16.5,20.5"],
    n: "3,4 21,4 7.5,20.5 16.5,20.5",
    m: "3,16 21,16",
    k: "12,16",
  },

  /* ---------- sections and content kinds ---------- */
  briefcase: {
    p: ["3,8 21,8 21,20 3,20z", "9,8 9,4 15,4 15,8", "3,13.5 21,13.5"],
    n: "3,8 21,8 21,20 3,20",
    m: "9,4 15,4",
    k: "12,13.5",
  },
  hammer: {
    p: ["9.5,7 13,3.5 20.5,11 17,14.5z", "13.25,10.75 4,20"],
    n: "9.5,7 13,3.5 20.5,11 17,14.5 4,20",
    m: "",
    k: "13.25,10.75",
  },
  "try-square": {
    p: [
      "4,3.5 9,3.5 9,15 20.5,15 20.5,20 4,20z",
      "4,8 6.5,8",
      "4,12 6.5,12",
      "13,15 13,17.5",
      "16.5,15 16.5,17.5",
    ],
    n: "4,3.5 20.5,15 20.5,20 4,20",
    m: "9,3.5",
    k: "9,15",
  },
  bench: {
    p: ["3,6 21,6 21,10 3,10z", "6,10 6,20.5", "18,10 18,20.5", "6,16 18,16"],
    n: "3,6 21,6 6,20.5 18,20.5",
    m: "3,10 21,10 6,16 18,16",
    k: "12,16",
  },
  nozzle: {
    p: ["8,3 16,3 16,8 12,12 8,8z", "4,16 20,16", "5.5,20.5 18.5,20.5"],
    n: "8,3 16,3 4,16 20,16 5.5,20.5 18.5,20.5",
    m: "8,8 16,8",
    k: "12,12",
  },
  camera: {
    p: [
      "3,7.5 7.5,7.5 9.5,4.5 14.5,4.5 16.5,7.5 21,7.5 21,19.5 3,19.5z",
      "~16.2,13.3 14.97,16.27 12,17.5 9.03,16.27 7.8,13.3 9.03,10.33 12,9.1 14.97,10.33z",
    ],
    n: "3,7.5 21,7.5 21,19.5 3,19.5",
    m: "9.5,4.5 14.5,4.5",
    k: "12,13.2",
  },
  image: {
    p: ["3,5 21,5 21,19 3,19z", "3,16.5 8.5,10.5 13,15 15.5,12.5 21,19"],
    n: "3,5 21,19 3,19 8.5,10.5",
    m: "21,5 13,15",
    d: "16,9",
    k: "16,9",
  },
  film: {
    p: ["3,6 15.5,6 15.5,18 3,18z", "15.5,10.5 21,7.5 21,16.5 15.5,13.5"],
    n: "3,6 3,18 15.5,18 21,7.5 21,16.5",
    m: "15.5,6",
    k: "15.5,12",
  },
  play: { p: ["7,4.5 19.5,12 7,19.5z"], n: "7,4.5 7,19.5", m: "", k: "19.5,12" },
  layers: {
    p: ["12,3.5 21,8 12,12.5 3,8z", "3,12.5 12,17 21,12.5", "3,17 12,21.5 21,17"],
    n: "12,3.5 3,8 21,8 3,17 21,17",
    m: "3,12.5 21,12.5 12,17 12,21.5",
    k: "12,12.5",
  },
  box: {
    p: ["12,2.5 20.5,7 20.5,17 12,21.5 3.5,17 3.5,7z", "3.5,7 12,12 20.5,7", "12,12 12,21.5"],
    n: "12,2.5 20.5,7 20.5,17 12,21.5 3.5,17 3.5,7",
    m: "",
    k: "12,12",
  },
  code: {
    p: ["8.5,6 3,12 8.5,18", "15.5,6 21,12 15.5,18"],
    n: "8.5,6 8.5,18 15.5,6 15.5,18 21,12",
    m: "",
    k: "3,12",
  },
  terminal: {
    p: ["3,4 21,4 21,20 3,20z", "7,9 10.5,12 7,15", "12.5,15.5 17,15.5"],
    n: "3,4 21,4 21,20 3,20",
    m: "7,9 7,15 10.5,12",
    k: "17,15.5",
  },
  file: {
    p: ["5,3 14,3 19,8 19,21 5,21z", "14,3 14,8 19,8", "8.5,13 15.5,13", "8.5,17 13,17"],
    n: "5,3 5,21 19,21 19,8",
    m: "14,3",
    k: "14,8",
  },
  book: {
    p: [
      "12,6.5 12,20.5",
      "~12,6.5 8,4.6 3,5",
      "3,5 3,18.5",
      "~3,18.5 8,18.6 12,20.5",
      "~12,6.5 16,4.6 21,5",
      "21,5 21,18.5",
      "~21,18.5 16,18.6 12,20.5",
    ],
    n: "3,5 21,5 3,18.5 21,18.5 12,20.5",
    m: "8,4.5 16,4.5 8,18.5 16,18.5",
    k: "12,6.5",
  },
  graduation: {
    p: [
      "12,4.5 20.5,9.5 12,14.5 3.5,9.5z",
      "~6.5,11.5 6.5,17 12,20 17.5,17 17.5,11.5",
      "20.5,9.5 20.5,15.5",
    ],
    n: "12,4.5 3.5,9.5 20.5,9.5 12,14.5 12,20",
    m: "",
    k: "20.5,15.5",
  },
  mic: {
    p: [
      "~9,6 12,3 15,6 15,11 12,14 9,11z",
      "~5.5,10.5 6.6,14.2 12,17.4 17.4,14.2 18.5,10.5",
      "12,17.4 12,21",
      "8,21 16,21",
    ],
    n: "5.5,10.5 18.5,10.5 8,21 16,21",
    m: "9,5 15,5 8,16 16,16",
    k: "12,17.2",
  },
  pen: {
    p: ["12,3 18,11 12,21 6,11z", "12,12.5 12,21"],
    n: "12,3 18,11 6,11 12,21",
    m: "",
    k: "12,12.5",
  },
  quote: {
    p: ["~6.5,16 4,13.5 4.5,9.5 8.5,5.5", "~16,16 13.5,13.5 14,9.5 18,5.5"],
    n: "16,16 8.5,5.5 18,5.5",
    m: "",
    k: "6.5,16",
  },
  rss: {
    p: ["~5,11.5 9,12.6 11.9,15.5 13,19.5", "~5,4.5 10.7,5.6 15.6,8.9 18.9,13.8 20,19.5"],
    n: "5,11.5 13,19.5 5,4.5 20,19.5 15.6,8.9",
    m: "10.7,5.6 18.9,13.8",
    d: "5,19.5",
    k: "5,19.5",
  },

  /* ---------- people and contact ---------- */
  user: {
    p: [
      "~16.2,7.5 14.97,10.47 12,11.7 9.03,10.47 7.8,7.5 9.03,4.53 12,3.3 14.97,4.53z",
      "~4,21 5.6,17 9,15.2 15,15.2 18.4,17 20,21",
    ],
    n: "4,21 20,21 9,15 15,15",
    m: "8.5,5.5 15.5,5.5 8.5,9.5 15.5,9.5",
    k: "12,7.5",
  },
  mail: {
    p: ["3,5 21,5 21,19 3,19z", "3,5 12,12.5 21,5"],
    n: "3,5 21,5 21,19 3,19",
    m: "",
    k: "12,12.5",
  },
  message: {
    p: ["3.5,4.5 20.5,4.5 20.5,16 11,16 6.5,20.5 6.5,16 3.5,16z"],
    n: "3.5,4.5 20.5,4.5 20.5,16 3.5,16",
    m: "11,16",
    k: "6.5,20.5",
  },
  at: {
    p: [
      "~16,12 14.83,14.83 12,16 9.17,14.83 8,12 9.17,9.17 12,8 14.83,9.17z",
      "~16,9 16,14 17.2,16.4 19.4,16.4 20.8,14 20.8,10 18.5,5.6 14.5,3.2 9.5,3.2 5.5,5.6 3.2,10 3.2,14 5.5,18.4 9.5,20.8 14.5,20.8 18,19.3",
    ],
    n: "3,10 9.5,3 18.5,5.5 5.5,18.5 21,14",
    m: "14.5,3 5.5,5.5 3,14 9.5,21 14.5,21 21,10",
    k: "18,19.5",
  },
  heart: {
    p: [
      "~12,7.2 9.6,4.6 6.2,4.4 3.4,7.6 4.8,12.8 12,20.5",
      "~12,7.2 14.4,4.6 17.8,4.4 20.6,7.6 19.2,12.8 12,20.5",
    ],
    n: "12,20.5 3,8.5 21,8.5",
    m: "8.5,4 15.5,4 4.5,13 19.5,13",
    k: "12,7",
  },
  lock: {
    p: ["5,11 19,11 19,21 5,21z", "~8,11 8,7.2 10,4.4 14,4.4 16,7.2 16,11"],
    n: "5,11 19,11 19,21 5,21",
    m: "10,4 14,4",
    d: "12,16",
    k: "12,16",
  },

  /* ---------- facts on a card ---------- */
  pin: {
    p: ["~12,21.5 6.6,15 5,9.8 7,5.2 12,3 17,5.2 19,9.8 17.4,15 12,21.5"],
    n: "12,21.5 5,9.5 19,9.5 12,3",
    m: "7,5 17,5 6.5,15 17.5,15",
    d: "12,9.5",
    k: "12,9.5",
  },
  calendar: {
    p: ["3.5,5 20.5,5 20.5,20.5 3.5,20.5z", "3.5,10 20.5,10", "8,2.5 8,6.5", "16,2.5 16,6.5"],
    n: "3.5,5 20.5,5 20.5,20.5 3.5,20.5",
    m: "3.5,10 20.5,10",
    d: "15.5,15.3",
    k: "15.5,15.3",
  },
  clock: {
    p: [
      "~21,12 18.36,18.36 12,21 5.64,18.36 3,12 5.64,5.64 12,3 18.36,5.64z",
      "12,7 12,12 15.5,14.5",
    ],
    n: "12,3 21,12 12,21 3,12",
    m: "18.4,5.6 18.4,18.4 5.6,18.4 5.6,5.6",
    k: "12,12",
  },
  star: {
    p: ["12,2.5 14.5,9.2 21.6,9.5 16,13.9 17.9,20.7 12,16.8 6.1,20.7 8,13.9 2.4,9.5 9.5,9.2z"],
    n: "21.3,9.5 17.9,20.7 6.1,20.7 2.7,9.5",
    m: "14.5,9.2 16,13.9 12,16.8 8,13.9 9.5,9.2",
    k: "12,2.8",
  },
};

/** Brand marks keep their own outlines; the only icons not drawn as graphs. */
const BRANDS: Record<string, string> = {
  github:
    '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  linkedin:
    '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/>',
};

/** Other names the site uses for the same glyph. */
export const ALIASES: Record<string, string> = {
  professional: "briefcase",
  workshop: "try-square",
  studio: "camera",
  software: "layers",
  research: "file",
  speaking: "mic",
  builds: "bench",
  designs: "nozzle",
  blog: "pen",
  about: "user",
  contact: "mail",
  clients: "lock",
  external: "arrow-up-right",
  place: "pin",
  date: "calendar",
  pinned: "star",
  theme: "sun",
  photo: "image",
  video: "film",
};

/** How far every form leans, like the monogram's handwriting (option D, 2026-11-22). */
export const SLANT_DEG = 10;
const SLANT = Math.tan((SLANT_DEG * Math.PI) / 180);
const leanLine = (s: string): string =>
  s.replace(
    /(-?[\d.]+),(-?[\d.]+)/g,
    (_, x: string, y: string) => `${+(+x - (+y - 12) * SLANT).toFixed(2)},${y}`,
  );

/** The glyphs with the monogram's lean applied. */
export const GLYPHS: Record<string, Glyph> = Object.fromEntries(
  Object.entries(UPRIGHT).map(([k, g]) => [
    k,
    { ...g, p: g.p.map(leanLine), ...(g.d ? { d: leanLine(g.d) } : {}) },
  ]),
);

const pts = (s: string | undefined): Point[] =>
  s
    ? s
        .trim()
        .split(/\s+/)
        .map((q) => q.split(",").map(Number) as Point)
    : [];
const r2 = (v: number): number => +v.toFixed(2);

/** Dot spacing, dot radius and base line width for each detail level, in grid units. */
const DETAIL: Record<IconSize, { gap: number; r: number; w: number }> = {
  sm: { gap: 5.0, r: 1.45, w: 0.8 },
  md: { gap: 4.6, r: 1.3, w: 0.7 },
  lg: { gap: 4.2, r: 1.15, w: 0.6 },
};
/** Line thickness options, as multiples of the base width. */
export const WEIGHTS = { hairline: 1, light: 1.5, medium: 2, bold: 2.5 } as const;
/** The line thickness every icon uses. */
export const DEFAULT_WEIGHT: keyof typeof WEIGHTS = "medium";
/** Marker nib per detail level: [nib length, copy width, copies]. Smaller icons get a bolder nib. */
const MARKER_NIB: Record<IconSize, [number, number, number]> = {
  sm: [1.9, 0.9, 7],
  md: [1.8, 0.8, 8],
  lg: [1.7, 0.7, 9],
};

const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Reads a point that the loop bounds guarantee is there. */
const at0 = <T>(list: readonly T[], i: number): T => list[i] as T;

/**
 * Turns one line of glyph data into runs. A line starting with "~" is a smooth curve through its
 * points and makes one run; any other line makes one run per edge.
 */
export const runsOf = (line: string): Run[] => {
  const smooth = line.trim().startsWith("~");
  const closed = line.trim().endsWith("z");
  const v = pts(line.replace(/^\s*~/, "").replace(/z\s*$/, ""));
  if (!smooth) {
    const w = closed ? [...v, at0(v, 0)] : v;
    return w.slice(0, -1).map((p, i) => {
      const q = at0(w, i + 1);
      return { d: `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`, fine: [p, q], closed: false };
    });
  }
  const n = v.length;
  const at = (i: number): Point =>
    at0(v, closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  const first = at0(v, 0);
  let d = `M${first[0]} ${first[1]}`;
  const fine: Point[] = [first];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r2(c1[0])} ${r2(c1[1])} ${r2(c2[0])} ${r2(c2[1])} ${p2[0]} ${p2[1]}`;
    for (let s = 1; s <= 16; s++) {
      const t = s / 16;
      const u = 1 - t;
      const point = (k: 0 | 1): number =>
        u * u * u * p1[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p2[k];
      fine.push([point(0), point(1)]);
    }
  }
  return [{ d: d + (closed ? "Z" : ""), fine, closed }];
};

/** Points at even steps along a closely sampled line. */
const evenly = (fine: Point[], count: number, closed: boolean): { out: Point[]; total: number } => {
  const len = [0];
  for (let i = 1; i < fine.length; i++)
    len.push(at0(len, i - 1) + dist(at0(fine, i - 1), at0(fine, i)));
  const total = at0(len, len.length - 1);
  const out: Point[] = [];
  const steps = closed ? count : count + 1;
  for (let j = 0; j < steps; j++) {
    const target = (total * j) / count;
    let i = 1;
    while (i < len.length - 1 && at0(len, i) < target) i++;
    const t = (target - at0(len, i - 1)) / (at0(len, i) - at0(len, i - 1) || 1);
    const a = at0(fine, i - 1);
    const b = at0(fine, i);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { out, total };
};

/** The dots of one glyph: one on every corner and line end, and evenly spaced dots between. */
export const dotsOf = (g: Glyph, size: IconSize = "sm"): Dot[] => {
  const { gap, r } = DETAIL[size];
  const out: Dot[] = [];
  const add = (p: Point, force: boolean): void => {
    if (out.some((q) => dist(p, q) < (force ? 0.6 : 2 * r + 0.9))) return;
    const dot: Dot = [r2(p[0]), r2(p[1])];
    if (force) dot.node = true;
    out.push(dot);
  };
  const runs = g.p.flatMap(runsOf);
  for (const run of runs) {
    if (!run.closed) {
      add(at0(run.fine, 0), true);
      add(at0(run.fine, run.fine.length - 1), true);
    }
  }
  if (g.d) for (const p of pts(g.d)) add(p, true);
  for (const run of runs) {
    const total = evenly(run.fine, 1, false).total;
    const count = Math.max(run.closed ? 3 : 1, Math.round(total / gap));
    const { out: spots } = evenly(run.fine, count, run.closed);
    for (const p of run.closed ? spots : spots.slice(1, -1)) add(p, false);
  }
  return out;
};

/**
 * The inner SVG of one glyph: one chisel marker stroke in a single color, like the monogram, with
 * ink dots at every corner and line end.
 *
 * @param name Glyph or alias name.
 * @param size Detail level.
 * @param ink Stroke and dot color.
 * @param weight Line thickness option.
 * @returns The SVG group markup.
 */
export const glyph = (
  name: string,
  size: IconSize = "sm",
  ink = "currentColor",
  weight: keyof typeof WEIGHTS = DEFAULT_WEIGHT,
): string => {
  const key = ALIASES[name] ?? name;
  const brand = BRANDS[key];
  if (brand)
    return `<g fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${brand}</g>`;
  const g = GLYPHS[key];
  if (!g) throw new Error(`Unknown icon: ${name}`);
  const d = g.p
    .flatMap(runsOf)
    .map((run) => run.d)
    .join("");
  const k = WEIGHTS[weight] / 2;
  const [nibBase, thinBase, n] = MARKER_NIB[size];
  const nib = nibBase * k;
  const thin = thinBase * k;
  let copies = "";
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * nib;
    copies += `<path d="${d}" transform="translate(${r2(t * 0.7)} ${r2(-t * 0.7)})"/>`;
  }
  const joints = dotsOf(g, size).filter((p) => p.node);
  return (
    `<g class="icon-lines" fill="none" stroke="${ink}" stroke-width="${r2(thin)}" stroke-linecap="round" stroke-linejoin="round">${copies}</g>` +
    `<g class="icon-dots" fill="${ink}" stroke="none">${joints.map((p) => `<circle class="n" cx="${p[0]}" cy="${p[1]}" r="${r2(nib * 0.8)}"/>`).join("")}</g>`
  );
};

/**
 * An inline icon. Decorative unless a label is given.
 *
 * @param name Glyph or alias name.
 * @param label Accessible name; empty for decorative icons.
 * @param size Detail level; the rendered size still comes from CSS.
 * @returns The SVG markup.
 */
export const icon = (name: string, label = "", size: IconSize = "sm"): string =>
  `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="20" height="20" ${
    label
      ? `role="img" aria-label="${label.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}"`
      : 'aria-hidden="true"'
  } focusable="false">${glyph(name, size)}</svg>`;

/** Every icon name, drawn and brand. */
export const NAMES: readonly string[] = [...Object.keys(GLYPHS), ...Object.keys(BRANDS)];
