// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a file keeps: every fact and the field it came from, with the Lightroom rating and color
 * label, and the files it pairs with.
 *
 * @module
 */

import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { existing, withExifTool } from "../shared/run.ts";
import { readFiles, shown } from "./engine.ts";
import { FACT_NAMES, factText, type Read } from "./facts.ts";
import { gather, kindOf, stemOf } from "./files.ts";

/** The other files in a file's folder with its name: its RAW, export, video or sidecar. */
const partners = (file: string): string[] => {
  const stem = stemOf(file).toLowerCase();
  return readdirSync(dirname(file))
    .filter(
      (f) =>
        f !== basename(file) &&
        (stemOf(f).toLowerCase() === stem ||
          f.toLowerCase() === `${basename(file).toLowerCase()}.xmp`),
    )
    .map((f) => join(dirname(file), f));
};

/** One file's facts as a JSON-ready object. */
export const describe = (r: Read): Record<string, unknown> => ({
  file: shown(r.info.file),
  kind: r.info.kind,
  type: r.info.type,
  camera:
    r.info.model && r.info.make && r.info.model.startsWith(r.info.make)
      ? r.info.model
      : [r.info.make, r.info.model].filter(Boolean).join(" ") || undefined,
  lens: r.info.lens,
  serial: r.info.serial,
  sidecar: r.info.sidecar ? shown(r.info.sidecar) : undefined,
  pairs: partners(r.info.file)
    .filter((f) => kindOf(f) !== "sidecar")
    .map(shown),
  facts: Object.fromEntries(
    FACT_NAMES.filter((f) => factText(r.facts, f) !== "").map((f) => [
      f,
      { value: r.facts[f], from: r.sources[f] ?? "" },
    ]),
  ),
  utc: r.info.utc,
});

/**
 * Every fact files keep, each with the field it came from, with the Lightroom rating and color
 * label and the files each pairs with.
 */
export const showFiles = async (
  paths: readonly string[],
): Promise<{ files: Record<string, unknown>[]; skipped: string[] }> => {
  const files = gather(existing(paths, "files"));
  return withExifTool(async (tool) => {
    const { reads } = await readFiles(tool, files);
    const read = new Set(reads.map((r) => r.info.file));
    return { files: reads.map(describe), skipped: files.filter((f) => !read.has(f)).map(shown) };
  });
};
