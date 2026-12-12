// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Builds dist/: each icon as an SVG file (dist/svg/<name>.svg), every glyph in one sprite
 * (dist/sprite.svg) and the names as a type (dist/names.d.ts) with the list (dist/icons.json).
 * dist/ is never committed. Run with `pnpm --filter @markurtz/icons build`.
 *
 * @module
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ICON_NAMES, ICONS, sprite, svgFile } from "./index.ts";

/**
 * Writes the library's files.
 *
 * @param out Where to write them.
 * @returns The files written, relative to out.
 */
export const build = (out: string): string[] => {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "svg"), { recursive: true });
  const files: Record<string, string> = {
    "sprite.svg": sprite(),
    "names.d.ts": `export type IconName =\n${ICON_NAMES.map((n) => `  | ${JSON.stringify(n)}`).join("\n")};\n`,
    "icons.json": `${JSON.stringify(ICONS, null, 2)}\n`,
    ...Object.fromEntries(ICON_NAMES.map((n) => [`svg/${n}.svg`, svgFile(n)])),
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(join(out, file), text);
  return Object.keys(files);
};

/* v8 ignore if -- runs only as a command */
if (import.meta.main) {
  const written = build(join(import.meta.dirname, "..", "dist"));
  console.log(`Wrote ${written.length} files to dist/`);
}
