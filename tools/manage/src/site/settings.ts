// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * site.yaml, as the panel's Settings and the recipe editor change it: edits by key path, each over
 * the version read, keeping its comments and the lines no edit touches, laid out by the repo's
 * formatter. Renaming and merging a label, which changes every page that uses it, is in
 * `labels.ts`.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Document, isMap, parseDocument } from "yaml";
import { readSite, SITE_NAME } from "@markurtz/content/site";
import { keepLines } from "../catalog/items.ts";
import { InputError } from "../shared/job.ts";
import { formatYaml, writeWhole } from "../shared/yaml.ts";
import { type Edit, nodeFor, siteFileIn, StaleError, stampOf } from "./document.ts";

/**
 * Writes site.yaml as a changed document of the version `was`, refusing a result the site wouldn't
 * read.
 *
 * @throws InputError for a result the site refuses.
 */
export const writeSiteDoc = (content: string, was: string, doc: Document): void => {
  const file = join(content, SITE_NAME);
  try {
    readSite(doc.toJS());
  } catch (error) {
    throw new InputError(
      `${SITE_NAME} would be refused: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    );
  }
  const now = formatYaml(
    file,
    keepLines(was, doc.toString({ lineWidth: 0, flowCollectionPadding: false })),
  );
  if (now !== was) writeWhole(file, now);
};

/** The keys of site.yaml an edit may change. */
const SITE_KEYS = new Set(["labels", "filters", "weights"]);

/**
 * Writes edits into site.yaml over the version read as `stamp`, refusing a result the site
 * wouldn't read.
 *
 * @throws StaleError when the file changed since it was read; InputError for an edit of a key the
 *   file has no place for, or a result the site refuses.
 */
export const writeSettings = (
  content: string,
  stamp: string,
  edits: readonly Edit[],
): ReturnType<typeof siteFileIn> => {
  const file = join(content, SITE_NAME);
  // No settings file yet reads as an empty one, as siteFileIn gives it: the first write makes it.
  const was = existsSync(file) ? readFileSync(file, "utf8") : "labels: {}\n";
  if (stampOf(was) !== stamp) throw new StaleError(`${SITE_NAME} changed since the panel read it`);
  const doc = parseDocument(was);
  if (!isMap(doc.contents)) throw new InputError(`${SITE_NAME} isn't a settings file`);
  for (const { path, value } of edits) {
    if (typeof path[0] !== "string" || !SITE_KEYS.has(path[0]) || path.length < 2)
      throw new InputError(`${SITE_NAME} has no place for ${path.join(".")}`);
    if (value === undefined || value === null || value === "") doc.deleteIn(path);
    else doc.setIn(path, nodeFor(doc, path, value));
  }
  writeSiteDoc(content, was, doc);
  return siteFileIn(content);
};
