// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tags the site allows on files, by group, from its labels file (`media:` in
 * src/content/labels.yaml). A tag catalog adds joins its list, so the site takes it.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isSeq, parseDocument, type Document } from "yaml";
import { TAG_GROUPS, type TagGroup } from "@markurtz/media-contract/records";
import { contentDir } from "../shared/site.ts";
import { quoteAmbiguous } from "./records.ts";

/** The tag lists, by group. */
export type TagLists = Record<TagGroup, string[]>;

const file = (): string => join(contentDir(), "labels.yaml");

/** The labels file as a document, which keeps its comments when written back. */
const open = (): Document => parseDocument(readFileSync(file(), "utf8"));

/** The tags the site allows on files, by group. */
export const readTagLists = (): TagLists => {
  const media = (open().toJS() as { media?: Partial<TagLists> }).media ?? {};
  return Object.fromEntries(TAG_GROUPS.map((g) => [g, [...(media[g] ?? [])]])) as TagLists;
};

/** Writes the tag lists back into the labels file, leaving the rest of it as it was. */
export const writeTagLists = (lists: TagLists): void => {
  const doc = open();
  if (!isMap(doc.get("media"))) doc.set("media", doc.createNode({}));
  for (const g of TAG_GROUPS) {
    const node = quoteAmbiguous(doc.createNode(lists[g]));
    if (isSeq(node)) node.flow = lists[g].length === 0;
    doc.setIn(["media", g], node);
  }
  writeFileSync(file(), doc.toString({ lineWidth: 0 }));
};

/** The tags not yet in the site's lists, added to them; returns the new ones as `group|name`. */
export const learnTags = (
  tags: readonly { group: TagGroup; name: string }[],
  dry: boolean,
): string[] => {
  const lists: TagLists = readTagLists();
  const fresh: string[] = [];
  for (const t of tags)
    if (!lists[t.group].some((x) => x.toLowerCase() === t.name.toLowerCase())) {
      lists[t.group].push(t.name);
      fresh.push(`${t.group}|${t.name}`);
    }
  if (fresh.length && !dry) writeTagLists(lists);
  return fresh;
};
