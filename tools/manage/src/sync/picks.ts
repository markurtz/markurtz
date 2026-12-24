// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Picks by fingerprint, made good. An album's or project's page names a picture not yet sent by
 * its fingerprint, in a section's items, its covers or where a block sits; once a send gives the
 * picture its number, the number takes its place, so a pin made before the send stays pinned.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { isFingerprint } from "@markurtz/content/schema";
import { parseDocument, visit } from "yaml";
import { itemFileOf, keepLines } from "../catalog/items.ts";
import { itemOf } from "../catalog/records.ts";
import { formatYamlAsync, writeWhole } from "../shared/yaml.ts";

/** How the page document is printed before the formatter: as the panel's own writes print it. */
const PRINT = { lineWidth: 0, flowCollectionPadding: false } as const;

/**
 * Puts each sent picture's number where its page names it by fingerprint.
 *
 * @param path The item's page path.
 * @param numbers Each picture sent, by its fingerprint, with the number it has now.
 * @returns How many picks took their numbers.
 */
export const pinNumbers = async (
  path: string,
  numbers: ReadonlyMap<string, number>,
): Promise<number> => {
  const item = itemOf(path);
  if (item.kind === "gallery" || !numbers.size) return 0;
  const file = itemFileOf(item);
  if (file === undefined || !existsSync(file)) return 0;
  const was = readFileSync(file, "utf8");
  // A page that names no fingerprint at all is left as it is, unread.
  if (![...numbers.keys()].some((fp) => was.includes(fp))) return 0;
  const doc = parseDocument(was);
  let pinned = 0;
  visit(doc, {
    Scalar(_key, node) {
      const value = node.value;
      const n = typeof value === "string" && isFingerprint(value) ? numbers.get(value) : undefined;
      if (n === undefined) return undefined;
      pinned += 1;
      // A new node, so a quoted fingerprint doesn't leave its number quoted.
      return doc.createNode(n);
    },
  });
  if (!pinned) return 0;
  writeWhole(file, await formatYamlAsync(file, keepLines(was, doc.toString(PRINT))));
  return pinned;
};
