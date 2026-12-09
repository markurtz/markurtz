// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes `src/styles/tokens.css` from `design/tokens.json` (W3C Design Tokens), so the tokens have
 * one source (N-053, N-134). With `--check` it writes nothing and fails when the CSS is out of date.
 *
 * Usage: node .config/mise/scripts/tokens.ts [--check]
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The token file, relative to the repo. */
const SOURCE = "design/tokens.json";
/** The generated CSS, relative to the repo. */
const OUTPUT = "src/styles/tokens.css";
/** The browser's root font size, for px to rem. */
const ROOT_PX = 16;

type Hex = { colorSpace: string; hex: string };
type Token = { $type?: string; $value: unknown; $description?: string };
type Group = { [key: string]: Group | Token | unknown };

/** Rounds half to even, so ties match the original Python generator. */
const fixed = (value: number, places = 3): string => {
  const scale = 10 ** places;
  const scaled = value * scale;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const EPS = 1e-9;
  const rounded =
    Math.abs(diff - 0.5) < EPS ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);
  return (rounded / scale).toFixed(places);
};

/** sRGB hex to OKLCH, for the palette comments. */
const oklch = (hex: string): string => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = C < 1e-4 ? 0 : (Math.atan2(B, A) * 180) / Math.PI + (B < 0 ? 360 : 0);
  return C < 1e-4
    ? `oklch(${fixed(L * 100, 1)}% 0 0)`
    : `oklch(${fixed(L * 100, 1)}% ${fixed(C, 3)} ${fixed(H, 1)})`;
};

const isToken = (value: unknown): value is Token =>
  typeof value === "object" && value !== null && "$value" in value;
const entries = (group: unknown): [string, Token][] =>
  Object.entries(group as Group).filter(
    (e): e is [string, Token] => !e[0].startsWith("$") && isToken(e[1]),
  );

/** A family name, quoted when it has a space. */
const family = (name: string): string => (/\s/.test(name) ? `"${name}"` : name);
/** A dimension token's value. */
const dim = (token: Token): { value: number; unit: string } =>
  token.$value as { value: number; unit: string };
/** An alias such as `{color.palette.teal-500}` as a custom property. */
const alias = (value: unknown): string => {
  const m = /^\{color\.palette\.([\w-]+)\}$/.exec(String(value));
  if (!m) throw new Error(`Unsupported color alias: ${String(value)}`);
  return `var(--palette-${m[1]})`;
};

/**
 * Renders the CSS for a token file.
 *
 * @param tokens The parsed token file.
 * @returns The stylesheet.
 */
export const render = (tokens: Record<string, Group>): string => {
  const color = tokens["color"] as Group;
  const font = tokens["font"] as Group;
  const lines: string[] = [];
  for (const [name, token] of entries(color["palette"])) {
    const hex = (token.$value as Hex).hex.toUpperCase();
    lines.push(`  --palette-${name}: ${hex}; /* ${oklch(hex)} */`);
  }
  const theme = (mode: string): string[] =>
    entries(color[mode]).map(([name, token]) => `--color-${name}: ${alias(token.$value)};`);
  lines.push(...theme("light").map((l) => `  ${l}`));
  for (const [name, token] of entries(font["family"]))
    lines.push(`  --font-${name}: ${(token.$value as string[]).map(family).join(", ")};`);
  const sizes = font["size"] as Group;
  const fluid = (sizes["$extensions"] as Record<string, Record<string, unknown>>)[
    "com.markkurtz.fluid"
  ] as {
    minViewport: number;
    maxViewport: number;
    minBase: number;
    maxBase: number;
    minRatio: number;
    maxRatio: number;
    steps: Record<string, number>;
  };
  for (const [name] of entries(sizes)) {
    const step = fluid.steps[name];
    if (step === undefined) throw new Error(`No fluid step for font size "${name}"`);
    const min = fluid.minBase * fluid.minRatio ** step;
    const max = fluid.maxBase * fluid.maxRatio ** step;
    const slope = (max - min) / (fluid.maxViewport - fluid.minViewport);
    const intercept = min - slope * fluid.minViewport;
    lines.push(
      `  --text-${name}: clamp(${fixed(min / ROOT_PX)}rem, ${fixed(intercept / ROOT_PX)}rem + ${fixed(slope * 100)}vw, ${fixed(max / ROOT_PX)}rem);`,
    );
  }
  lines.push("  --leading-body: 1.6;", "  --leading-heading: 1.1;");
  for (const [name, token] of entries(tokens["space"])) {
    const { value } = dim(token);
    lines.push(`  --space-${name}: ${value / ROOT_PX}rem; /* ${value}px */`);
  }
  for (const [name, token] of entries(tokens["radius"]))
    lines.push(`  --radius-${name}: ${dim(token).value}${dim(token).unit};`);
  const size = Object.fromEntries(
    entries(tokens["size"]).map(([k, v]) => [k, `${dim(v).value}${dim(v).unit}`]),
  );
  lines.push(
    `  --frame: ${size["frame"]};`,
    `  --measure: ${size["measure"]};`,
    `  --target: ${size["target"]};`,
  );
  for (const [name, token] of entries(tokens["duration"]))
    lines.push(`  --duration-${name}: ${dim(token).value}${dim(token).unit};`);
  for (const [name, token] of entries(tokens["easing"])) {
    const curve = (token.$value as number[]).map((n) => String(n).replace(/^0\./, ".")).join(",");
    lines.push(`  --ease-${name}: cubic-bezier(${curve});`);
  }
  const dark = theme("dark");
  const darkExtra = ["--shadow-overlay: 0 12px 32px rgb(0 0 0 / .5);", "color-scheme: dark;"];
  return `/* SPDX-License-Identifier: Apache-2.0 */
/* SPDX-FileCopyrightText: Copyright contributors to the markurtz project */
/* Mark Kurtz brand tokens. Generated from ${SOURCE} (W3C Design Tokens 2025.10) by .config/mise/scripts/tokens.ts. Edit the JSON, not this file. */
:root {
${lines.join("\n")}
  --shadow-overlay: 0 12px 32px rgb(11 18 32 / .18), 0 2px 6px rgb(11 18 32 / .08);
  --focus-ring: 2px solid var(--color-mark);
  --focus-offset: 2px;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${[...dark, ...darkExtra].map((l) => `    ${l}`).join("\n")}
  }
}
:root[data-theme="dark"] {
${[...dark, ...darkExtra].map((l) => `  ${l}`).join("\n")}
}
@media (prefers-reduced-motion: reduce) {
  :root { --duration-fast: 0ms; --duration-base: 0ms; --duration-slow: 0ms; }
}
`;
};

/**
 * Formats the CSS with the repo's formatter (oxfmt, from mise), so the file it writes is the one
 * `mise run format` keeps and the check compares like with like.
 */
const formatted = (css: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "tokens-"));
  try {
    const file = join(dir, "tokens.css");
    writeFileSync(file, css);
    const run = spawnSync("oxfmt", ["-c", ".config/oxfmtrc.json", "--write", file], {
      encoding: "utf8",
    });
    if (run.status !== 0) throw new Error(`oxfmt failed: ${run.error?.message ?? run.stderr}`);
    return readFileSync(file, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** Writes or checks the CSS. Returns the exit code. */
const main = (args: readonly string[]): number => {
  const css = formatted(render(JSON.parse(readFileSync(SOURCE, "utf8")) as Record<string, Group>));
  if (args.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(OUTPUT, "utf8");
    } catch {
      /* missing counts as out of date */
    }
    if (current === css) return 0;
    console.error(`${OUTPUT} is out of date with ${SOURCE}: run \`mise run format\`.`);
    return 1;
  }
  writeFileSync(OUTPUT, css);
  console.log(`Wrote ${OUTPUT}`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
