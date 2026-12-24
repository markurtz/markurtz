// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tags the site allows on files, by group, from its settings file (`labels.media` in
 * src/content/site.yaml). A tag catalog adds joins its list, so the site takes it.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isSeq, parse, parseDocument, type Document } from "yaml";
import { TAG_GROUPS, type TagGroup } from "@markurtz/media-contract/records";
import { labelsFrom, type LabelOf } from "@markurtz/content/kinds";
import { readSite, type Site, SITE_NAME, valuesOf } from "@markurtz/content/site";
import { contentDir } from "../shared/site.ts";
import { writeYaml } from "../shared/yaml.ts";
import { quoteAmbiguous } from "./records.ts";

/** The tag lists, by group. */
export type TagLists = Record<TagGroup, string[]>;

const file = (): string => join(contentDir(), SITE_NAME);

/** The settings file as a document, which keeps its comments when written back. */
const open = (): Document => parseDocument(readFileSync(file(), "utf8"));

/**
 * The values a list of the site's labels allows, such as `projects.tag`; none when the site has no
 * such list.
 */
export const labelValues = (path: string): string[] => [...valuesOf(siteSettings(), path)];

/** The settings last read, by their file's words: every page's check reads them. */
let settingsRead: { readonly file: string; readonly text: string; readonly site: Site } | undefined;

/** The site's settings, as the site reads them; none when it has no settings file. */
const siteSettings = (): Site => {
  const at = file();
  if (!existsSync(at)) return readSite({ labels: {} });
  const text = readFileSync(at, "utf8");
  if (settingsRead?.file === at && settingsRead.text === text) return settingsRead.site;
  const site = readSite(parse(text));
  settingsRead = { file: at, text, site };
  return site;
};

/** The checks of the labels a page's keys take, as the site's build makes them. */
export const labelChecks = (): LabelOf => labelsFrom(siteSettings());

/** The tags the site allows on files, by group. */
export const readTagLists = (): TagLists => {
  const site = open().toJS() as { labels?: { media?: Partial<TagLists> } } | null;
  const media = site?.labels?.media ?? {};
  return Object.fromEntries(TAG_GROUPS.map((g) => [g, [...(media[g] ?? [])]])) as TagLists;
};

/** Writes the tag lists back into the settings file, leaving the rest of it as it was. */
export const writeTagLists = (lists: TagLists): void => {
  const doc = open();
  if (!isMap(doc.getIn(["labels", "media"]))) doc.setIn(["labels", "media"], doc.createNode({}));
  for (const g of TAG_GROUPS) {
    const node = quoteAmbiguous(doc.createNode(lists[g]));
    if (isSeq(node)) node.flow = lists[g].length === 0;
    doc.setIn(["labels", "media", g], node);
  }
  writeYaml(file(), doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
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
