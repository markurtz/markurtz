// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Copies each project's logo into `src/assets/logos/` from the address its record names in
 * `logoFrom`, so the site never loads a logo from elsewhere. Each logo is saved unchanged as
 * `<logo>-light` and, if the project has one, `<logo>-dark`, keeping its SVG or PNG form. `keep`
 * keeps only a logo's mark, the left part that many pixels wide, trimmed and centered on a square.
 * A project with no `logoFrom` keeps the files it has. A rerun picks up changes.
 *
 * @module
 */

import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { parse } from "yaml";

/** Where the logos are saved, from the site's folder. */
export const LOGOS = "src/assets/logos";
/** Where the project records are, from the site's folder. */
export const RECORDS = "src/content/software";

/** A record's logo fields. */
export interface LogoSource {
  readonly logo: string;
  readonly logoFrom?: { light: string; dark?: string; keep?: number } | undefined;
}

/** The file type an address or a response names: SVG or PNG. */
export const kindOf = (address: string, type = ""): "svg" | "png" => {
  if (/svg/.test(type) || /\.svg(?:$|\?)/i.test(address)) return "svg";
  if (/png/.test(type) || /\.png(?:$|\?)/i.test(address)) return "png";
  throw new Error(`${address}: not an SVG or PNG`);
};

/** A logo's mark: the left `keep` pixels, trimmed and centered on a square, as PNG. */
export const markOf = async (png: Buffer, keep: number): Promise<Buffer> => {
  const { height = 0 } = await sharp(png).metadata();
  const left = await sharp(png).extract({ left: 0, top: 0, width: keep, height }).png().toBuffer();
  const trimmed = await sharp(left).trim().png().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = trimmed.info;
  const side = Math.max(w, h);
  return sharp(trimmed.data)
    .extend({
      top: Math.floor((side - h) / 2),
      bottom: Math.ceil((side - h) / 2),
      left: Math.floor((side - w) / 2),
      right: Math.ceil((side - w) / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
};

/**
 * Copies every logo with a source. Returns the exit code.
 *
 * @param site The site's folder.
 * @param get Fetches an address; the network by default.
 */
export const main = async (
  site = ".",
  get: (address: string) => Promise<Response> = (a) => fetch(a, { redirect: "follow" }),
): Promise<number> => {
  const records = readdirSync(join(site, RECORDS))
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => parse(readFileSync(join(site, RECORDS, f), "utf8")) as LogoSource);
  let failed = 0;
  /* oxlint-disable no-await-in-loop -- one logo at a time, so a failure names the file it was for */
  for (const { logo, logoFrom } of records) {
    if (!logoFrom || logo === "none") continue;
    for (const [mode, address] of [
      ["light", logoFrom.light],
      ["dark", logoFrom.dark],
    ] as const) {
      if (!address) continue;
      const res = await get(address);
      if (!res.ok) {
        console.error(`${logo}-${mode}: ${address} answered ${res.status}`);
        failed++;
        continue;
      }
      let kind = kindOf(address, res.headers.get("content-type") ?? "");
      let body: Buffer = Buffer.from(await res.arrayBuffer());
      if (logoFrom.keep) {
        body = await markOf(
          kind === "svg" ? await sharp(body).png().toBuffer() : body,
          logoFrom.keep,
        );
        kind = "png";
      }
      for (const old of ["svg", "png"])
        rmSync(join(site, LOGOS, `${logo}-${mode}.${old}`), { force: true });
      writeFileSync(join(site, LOGOS, `${logo}-${mode}.${kind}`), body);
      console.log(`${logo}-${mode}.${kind} from ${address}`);
    }
  }
  /* oxlint-enable no-await-in-loop */
  return failed > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  // The site's folder, found from this file.
  process.exitCode = await main(resolve(dirname(fileURLToPath(import.meta.url)), "../.."));
