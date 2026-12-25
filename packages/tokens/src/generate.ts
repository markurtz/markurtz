// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes `src/tokens.css` and `src/index.ts` in this package from `tokens.json` (W3C Design Tokens), so the tokens have one source for CSS, scripts, the manifest and the page head. With
 * `--check` it writes nothing and fails when either is out of date.
 * `repo:format` runs it:
 * `node packages/tokens/src/generate.ts [--check]`.
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repo's root, found from this file so the generator runs the same from any folder. */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** The token file, relative to the repo. */
export const SOURCE = "packages/tokens/tokens.json";
/** The generated CSS, relative to the repo. */
export const OUTPUT = "packages/tokens/src/tokens.css";
/** The generated TypeScript module, relative to the repo. */
export const OUTPUT_TS = "packages/tokens/src/index.ts";
/** The browser's root font size, for px to rem. */
export const ROOT_PX = 16;

export type Hex = { colorSpace: string; components?: readonly number[]; hex: string };

/**
 * A palette color's hex, uppercase, once its components agree with it: the token format's color is
 * its `components` (each channel from 0 to 1), and `hex` is the fallback, so one that drifted from
 * the other would give two colors.
 *
 * @param name The palette color's name, for the error.
 * @param token The palette color.
 * @returns Its hex.
 */
export const paletteHex = (name: string, token: Token): string => {
  const { components, hex } = token.$value as Hex;
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const same =
    components?.length === 3 && components.every((c, i) => Math.round(c * 255) === channels[i]);
  if (!same)
    throw new Error(
      `color.palette.${name}: components must be the three channels of ${hex}, each from 0 to 1`,
    );
  return hex.toUpperCase();
};
export type Token = { $type?: string; $value: unknown; $description?: string };
export type Group = { [key: string]: Group | Token | unknown };

/** Rounds half to even, so ties match the original Python generator. */
export const fixed = (value: number, places = 3): string => {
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
export const oklch = (hex: string): string => {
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

export const isToken = (value: unknown): value is Token =>
  typeof value === "object" && value !== null && "$value" in value;
export const entries = (group: unknown): [string, Token][] =>
  Object.entries(group as Group).filter(
    (e): e is [string, Token] => !e[0].startsWith("$") && isToken(e[1]),
  );

/** A family name, quoted when it has a space. */
export const family = (name: string): string => (/\s/.test(name) ? `"${name}"` : name);
/** A dimension token's value. */
export const dim = (token: Token): { value: number; unit: string } =>
  token.$value as { value: number; unit: string };
/** The palette name an alias such as `{color.palette.teal-500}` names, checked against the palette. */
export const paletteName = (value: unknown, palette: Group): string => {
  const name = /^\{color\.palette\.([\w-]+)\}$/.exec(String(value))?.[1];
  if (name === undefined || !isToken(palette[name]))
    throw new Error(`Unsupported color alias: ${String(value)}`);
  return name;
};
/** An alias as a custom property. */
export const alias = (value: unknown, palette: Group): string =>
  `var(--palette-${paletteName(value, palette)})`;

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
    const hex = paletteHex(name, token);
    lines.push(`  --palette-${name}: ${hex}; /* ${oklch(hex)} */`);
  }
  const theme = (mode: string): string[] =>
    entries(color[mode]).map(
      ([name, token]) => `--color-${name}: ${alias(token.$value, color["palette"] as Group)};`,
    );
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
    // clamp() takes its smaller bound first; a step below the base shrinks as the window grows,
    // so its size at the widest window is the smaller one.
    const [low, high] = min <= max ? [min, max] : [max, min];
    lines.push(
      `  --text-${name}: clamp(${fixed(low / ROOT_PX)}rem, ${fixed(intercept / ROOT_PX)}rem + ${fixed(slope * 100)}vw, ${fixed(high / ROOT_PX)}rem);`,
    );
  }
  lines.push("  --leading-body: 1.6;", "  --leading-heading: 1.1;");
  for (const [name, token] of entries(tokens["space"])) {
    const { value } = dim(token);
    lines.push(`  --space-${name}: ${value / ROOT_PX}rem; /* ${value}px */`);
  }
  for (const [name, token] of entries(tokens["radius"]))
    lines.push(`  --radius-${name}: ${dim(token).value}${dim(token).unit};`);
  for (const [name, token] of entries(tokens["size"]))
    lines.push(`  --${name}: ${dim(token).value}${dim(token).unit};`);
  for (const [name, token] of entries(tokens["duration"]))
    lines.push(`  --duration-${name}: ${dim(token).value}${dim(token).unit};`);
  for (const [name, token] of entries(tokens["easing"])) {
    const curve = (token.$value as number[]).map((n) => String(n).replace(/^0\./, ".")).join(",");
    lines.push(`  --ease-${name}: cubic-bezier(${curve});`);
  }
  const dark = theme("dark");
  const darkExtra = [
    "--shadow-overlay: 0 12px 32px color-mix(in srgb, var(--palette-black) 50%, transparent);",
    "color-scheme: dark;",
  ];
  return `/* SPDX-License-Identifier: Apache-2.0 */
/* SPDX-FileCopyrightText: Copyright contributors to the markurtz project */
/* Mark Kurtz brand tokens. Generated from ${SOURCE} (W3C Design Tokens 2025.10) by packages/tokens/src/generate.ts. Edit the JSON, not this file. */
:root {
${lines.join("\n")}
  --shadow-overlay: 0 12px 32px color-mix(in srgb, var(--palette-navy-950) 18%, transparent), 0 2px 6px color-mix(in srgb, var(--palette-navy-950) 8%, transparent);
  --focus-ring: 2px solid var(--color-link);
  --focus-ring-band: 2px solid var(--palette-teal-400);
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
  :root { ${entries(tokens["duration"])
    .map(([k]) => `--duration-${k}: 0ms;`)
    .join(" ")} }
}
`;
};

/**
 * Renders the TypeScript module: the palette, and each theme's roles resolved to hex, for code that
 * can't read CSS variables (the art scripts, the manifest, the page head, standalone pages).
 *
 * @param tokens The parsed token file.
 * @returns The module's source.
 */
export const renderTs = (tokens: Record<string, Group>): string => {
  const color = tokens["color"] as Group;
  const palette = Object.fromEntries(
    entries(color["palette"]).map(([name, token]) => [name, paletteHex(name, token)]),
  );
  const roles = (mode: string): string =>
    entries(color[mode])
      .map(([name, token]) => {
        const hex = palette[paletteName(token.$value, color["palette"] as Group)];
        return `  ${JSON.stringify(name)}: ${JSON.stringify(hex)},`;
      })
      .join("\n");
  return `// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// Mark Kurtz brand tokens. Generated from ${SOURCE} by packages/tokens/src/generate.ts. Edit the JSON, not this file.

/** Every palette color, as uppercase hex. */
export const palette = {
${Object.entries(palette)
  .map(([name, hex]) => `  ${JSON.stringify(name)}: ${JSON.stringify(hex)},`)
  .join("\n")}
} as const;

/** The light theme's color roles, resolved to hex. */
export const light = {
${roles("light")}
} as const;

/** The dark theme's color roles, resolved to hex. */
export const dark = {
${roles("dark")}
} as const;
`;
};

/**
 * Formats generated files with the repo's formatter (oxfmt's npm build), in one run, so the files
 * it writes are the ones `mise run format` keeps and the check compares like with like.
 *
 * @param files Each file's name (its kind, by extension) and text.
 * @returns The formatted texts, in the same order.
 */
export const formatted = (files: readonly (readonly [string, string])[]): string[] => {
  const dir = mkdtempSync(join(tmpdir(), "tokens-"));
  try {
    const paths = files.map(([name, text]) => {
      const file = join(dir, name);
      writeFileSync(file, text);
      return file;
    });
    const run = spawnSync(
      "pnpm",
      ["exec", "oxfmt", "-c", join(REPO, ".config/oxfmtrc.json"), "--write", ...paths],
      { cwd: REPO, encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(`oxfmt failed: ${run.error?.message ?? run.stderr}`);
    return paths.map((file) => readFileSync(file, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** Writes or checks both generated files. Returns the exit code. */
export const main = (check: boolean, root = REPO): number => {
  const tokens = JSON.parse(readFileSync(join(root, SOURCE), "utf8")) as Record<string, Group>;
  const [css = "", ts = ""] = formatted([
    ["tokens.css", render(tokens)],
    ["index.ts", renderTs(tokens)],
  ]);
  const outputs: [string, string][] = [
    [OUTPUT, css],
    [OUTPUT_TS, ts],
  ];
  let status = 0;
  for (const [name, text] of outputs) {
    const file = join(root, name);
    if (check) {
      let current = "";
      try {
        current = readFileSync(file, "utf8");
      } catch {
        /* missing counts as out of date */
      }
      if (current === text) continue;
      console.error(`${name} is out of date with ${SOURCE}: run \`mise run format\`.`);
      status = 1;
    } else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      console.log(`Wrote ${name}`);
    }
  }
  return status;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.includes("--check"));
