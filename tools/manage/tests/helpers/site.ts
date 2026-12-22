// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A copy of the site's content in a scratch folder, for the catalog to change: MEDIA_SITE points
// the media app at it.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Document } from "yaml";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { quoteAmbiguous } from "../../src/catalog/records.ts";

/** The real site. */
export const SITE = resolve(import.meta.dirname, "../../../../apps/web");

/**
 * A scratch site with a copy of the real content and no records; returns its folder.
 *
 * @param readable Keep the talks' and papers' records too, so the site can read the copy (a talk
 *   with only slides needs its record).
 */
export const siteCopy = (readable = false): string => {
  const dir = mkdtempSync(join(tmpdir(), "media-site-"));
  const professional = join("src", "content", "professional");
  cpSync(join(SITE, "src/content"), join(dir, "src/content"), {
    recursive: true,
    filter: (from) => !from.endsWith(RECORD_NAME) || (readable && from.includes(professional)),
  });
  return dir;
};

/** A picture's record entry, ready for the site. */
export const imageEntry = (n: number, extra: Record<string, unknown> = {}) => ({
  n,
  kind: "image",
  name: `IMG_${String(n).padStart(4, "0")}.jpg`,
  fingerprint: "a".repeat(64),
  version: "0123abcd",
  width: 1600,
  height: 1067,
  widths: [480, 960, 1600],
  preview: "data:image/webp;base64,UklGRg==",
  alt: "A penguin on a rock",
  license: "CC BY-NC 4.0",
  ...extra,
});

/**
 * Writes a record into a scratch site, in its item's page folder, its times quoted as the media app
 * writes them.
 */
export const putRecord = (site: string, path: string, record: Record<string, unknown>): string => {
  const file = join(site, "src/content", path, RECORD_NAME);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, quoteAmbiguous(new Document(record)).toString());
  return file;
};

/** A file in the scratch site's content, as text. */
export const content = (site: string, file: string): string =>
  readFileSync(join(site, "src/content", file), "utf8");
