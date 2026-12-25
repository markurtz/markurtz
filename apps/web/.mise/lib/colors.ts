// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The color check: every color in the site comes from
 * `packages/tokens/tokens.json`. The site's lint runs it: `node .mise/lib/colors.ts`, from apps/web/.
 *
 * - In CSS (stylesheets, and `<style>` blocks in Astro files) there is no color literal at all
 *   outside the generated token files: every color is a `var()`, or a `color-mix()` of one. A
 *   color inside a data URI (`%23…`) counts, and so does one in a custom property.
 * - Everywhere else (scripts, markup, SVG files with their `<style>` blocks, the webmanifest,
 *   YAML) a hex or `rgb()` color must equal a palette token: a picture file can't read the page's
 *   variables. A color with transparency is mixed from a token instead.
 * - Named colors are flagged in CSS and SVG, except `transparent` and `currentColor`.
 *
 * It prints `file:line: value: reason` for each problem and exits 1 when there is one.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The token file. */
export const SOURCE = "packages/tokens/tokens.json";
/** Files the tokens are written to, which hold the literals by design. */
const GENERATED = new Set([
  SOURCE,
  "packages/tokens/src/tokens.css",
  "packages/tokens/src/index.ts",
]);
/** Where the site's own colors live. */
const SCOPE = /^(apps\/web\/(src|public)|packages\/[^/]+\/src)\//;
/** Other projects' logos, which keep their owners' colors. */
const THEIRS = /^apps\/web\/src\/assets\/logos\//;
/** The kinds of file that can hold a color. */
const KINDS = /\.(css|astro|[cm]?[jt]s|svg|webmanifest|ya?ml)$/;
/** Hex colors. Three- and four-digit forms only count in CSS and SVG, where `#221` isn't prose. */
const HEX_LONG = /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6})(?![\w-])/gi;
const HEX_ANY = /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
/** Functional colors with literal channels (`rgb(${…})` or `rgb(mix(…))` is computed, so it's skipped). */
const FUNCTIONAL =
  /\b(?:(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?=\s*[\d.])|color\((?=\s*[a-z][\w-]*\s+[\d.]))[^)]*\)/gi;
/** Hex colors inside a data URI, where the `#` is written `%23`. */
const HEX_ENCODED = /%23(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
/** CSS named colors that are a color (`transparent` and `currentColor` aren't). */
const NAMED = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(
    " ",
  ),
);
/** Properties whose value is (or holds) a color, for the named-color rule: custom ones too. */
const COLOR_PROPERTY =
  /(?:^|[\s;{])(?:--[\w-]+|color|background(?:-color|-image)?|border(?:-[a-z]+)*-color|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|outline(?:-color)?|fill|stroke|stop-color|flood-color|lighting-color|caret-color|accent-color|column-rule(?:-color)?|text-decoration(?:-color)?|text-emphasis-color|box-shadow|text-shadow|scrollbar-color|-webkit-text-fill-color)\s*:\s*([^;}]*)/gi;
/** SVG presentation attributes that take a color. */
const COLOR_ATTRIBUTE = /\b(?:fill|stroke|stop-color|flood-color|lighting-color|color)="([^"]*)"/gi;

/** One problem. */
export interface Problem {
  file: string;
  line: number;
  value: string;
  reason: string;
}

/** The palette's colors as lowercase six-digit hex. */
export const tokenColors = (json: string): Set<string> => {
  const found = new Set<string>();
  const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null) return;
    const value = (node as { $value?: { hex?: unknown } }).$value;
    if (typeof value?.hex === "string") found.add(value.hex.toLowerCase());
    for (const child of Object.values(node)) walk(child);
  };
  walk(JSON.parse(json));
  return found;
};

/** A hex color as lowercase `#rrggbb`, with its alpha (1 when opaque). */
const parseHex = (text: string): { hex: string; alpha: number } => {
  let digits = text.slice(1).toLowerCase();
  if (digits.length <= 4) digits = [...digits].map((d) => d + d).join("");
  const alpha = digits.length === 8 ? Number.parseInt(digits.slice(6), 16) / 255 : 1;
  return { hex: `#${digits.slice(0, 6)}`, alpha };
};

/** An `rgb()` color with literal channels as `#rrggbb` and alpha, or nothing for other forms. */
const parseRgb = (text: string): { hex: string; alpha: number } | undefined => {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+%?))?\s*\)$/i.exec(
    text,
  );
  if (!m) return undefined;
  const hex = `#${[m[1], m[2], m[3]].map((c) => Math.round(Number(c)).toString(16).padStart(2, "0")).join("")}`;
  const a = m[4];
  const alpha = a === undefined ? 1 : a.endsWith("%") ? Number(a.slice(0, -1)) / 100 : Number(a);
  return { hex, alpha };
};

/** Blanks comments, keeping line breaks so line numbers still match. */
const blank = (text: string, pattern: RegExp): string =>
  text.replace(pattern, (c) => c.replace(/[^\n]/g, " "));
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(?<![:"'`\w])\/\/[^\n]*/g;
const MARKUP_COMMENT = /<!--[\s\S]*?-->/g;

/** The parts of a file that are CSS, with everything else blanked. */
const cssParts = (file: string, text: string): string => {
  if (file.endsWith(".css")) return text;
  if (!/\.(astro|svg)$/.test(file)) return "";
  let css = text.replace(/[^\n]/g, " ");
  // A `<style>` inside a comment isn't one.
  for (const m of blank(text, MARKUP_COMMENT).matchAll(/(<style[^>]*>)([\s\S]*?)<\/style>/g)) {
    const start = m.index + (m[1] as string).length;
    const body = m[2] as string;
    css = css.slice(0, start) + body + css.slice(start + body.length);
  }
  return css;
};

const lineOf = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/**
 * Checks one file's text.
 *
 * @param file The file's path, relative to the repo; its extension decides the rules.
 * @param text The file's contents.
 * @param tokens The palette's colors, from `tokenColors`.
 * @returns Every problem, in file order.
 */
export const checkFile = (file: string, text: string, tokens: Set<string>): Problem[] => {
  if (GENERATED.has(file)) return [];
  const problems: Problem[] = [];
  const add = (index: number, value: string, reason: string, source = text): void => {
    problems.push({ file, line: lineOf(source, index), value, reason });
  };
  const css = blank(cssParts(file, text), BLOCK_COMMENT);
  const rest = blank(
    blank(
      blank(file.endsWith(".css") ? "" : text, BLOCK_COMMENT),
      /\.(astro|svg)$/.test(file) ? MARKUP_COMMENT : /$^/,
    ),
    /\.(css|svg|webmanifest|ya?ml)$/.test(file) ? /$^/ : LINE_COMMENT,
  );
  // An SVG file's styles keep token literals, so only the named-color rule reads them as CSS.
  const strict = file.endsWith(".svg") ? "" : css;
  const inCss = (index: number): boolean => strict[index] !== undefined && strict[index] !== " ";

  // CSS: no literals at all.
  for (const pattern of [HEX_ANY, HEX_ENCODED, FUNCTIONAL])
    for (const m of strict.matchAll(pattern))
      add(m.index, m[0], "a color literal in CSS: use var(--palette-…), or color-mix() of one");
  for (const m of css.matchAll(COLOR_PROPERTY)) {
    const value = m[1] as string;
    const offset = m.index + (m[0] as string).length - value.length;
    for (const w of value.matchAll(/(?<![\w-])[a-z]+(?![\w-(])/gi))
      if (NAMED.has((w[0] as string).toLowerCase()))
        add(offset + w.index, w[0] as string, "a named color: use a token");
  }

  // Everywhere else: token values only.
  const hexes = /\.(svg|astro)$/.test(file) ? HEX_ANY : HEX_LONG;
  for (const m of rest.matchAll(hexes)) {
    if (inCss(m.index)) continue;
    const { hex, alpha } = parseHex(m[0]);
    if (!tokens.has(hex))
      add(m.index, m[0], "not a token color: add it to packages/tokens/tokens.json or use one");
    else if (alpha < 1)
      add(m.index, m[0], "a token with transparency: mix it from the token instead");
  }
  for (const m of rest.matchAll(HEX_ENCODED)) {
    if (inCss(m.index)) continue;
    if (!tokens.has(parseHex(`#${m[0].slice(3)}`).hex))
      add(m.index, m[0], "not a token color: add it to packages/tokens/tokens.json or use one");
  }
  for (const m of rest.matchAll(FUNCTIONAL)) {
    if (inCss(m.index)) continue;
    const rgb = parseRgb(m[0]);
    if (!rgb) add(m.index, m[0], "a color literal: use a token");
    else if (!tokens.has(rgb.hex))
      add(m.index, m[0], "not a token color: add it to packages/tokens/tokens.json or use one");
    else if (rgb.alpha < 1)
      add(m.index, m[0], "a token with transparency: mix it from the token instead");
  }
  if (file.endsWith(".svg"))
    for (const m of rest.matchAll(COLOR_ATTRIBUTE)) {
      const value = (m[1] as string).trim();
      if (NAMED.has(value.toLowerCase())) add(m.index, value, "a named color: use a token");
    }
  return problems.toSorted((a, b) => a.line - b.line);
};

/** The files the check covers: tracked and untracked-but-not-ignored ones in scope. */
export const files = (root = "."): string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => SCOPE.test(f) && !THEIRS.test(f) && KINDS.test(f) && existsSync(join(root, f)));

/** Runs the check over the repo. Returns the exit code. */
export const main = (root = "."): number => {
  const tokens = tokenColors(readFileSync(join(root, SOURCE), "utf8"));
  const problems = files(root).flatMap((f) =>
    checkFile(f, readFileSync(join(root, f), "utf8"), tokens),
  );
  for (const p of problems) console.error(`${p.file}:${p.line}: ${p.value}: ${p.reason}`);
  if (problems.length > 0) console.error(`${problems.length} color(s) don't come from the tokens.`);
  return problems.length > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  // The repo's root, found from this file: the scope and the tokens are named from there.
  process.exitCode = main(resolve(dirname(fileURLToPath(import.meta.url)), "../../../.."));
