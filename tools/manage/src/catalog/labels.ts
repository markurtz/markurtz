// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tags the site allows on files, by group, from its settings file (`labels.media` in
 * src/content/site.yaml). A tag typed on purpose (catalog's set, an edit in the panel) joins its
 * list. A tag a picture's file brings that the lists lack never joins by itself: it is held off the
 * picture's record, so the site still builds, and the album's page suggests it until it is added.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isSeq, parse, parseDocument, type Document } from "yaml";
import { type MediaRecord, TAG_GROUPS, type TagGroup } from "@markurtz/media-contract/records";
import { publicPath } from "@markurtz/media-contract/tags";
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

/** A tag as a list spells it, whatever its case; undefined when the list lacks it. */
const listed = (list: readonly string[], name: string): string | undefined =>
  list.find((x) => x.toLowerCase() === name.toLowerCase());

/** Whether a list has a tag, whatever its case: one rule for every check of the lists. */
const inList = (list: readonly string[], name: string): boolean => listed(list, name) !== undefined;

/** The tags not yet in the site's lists, added to them; returns the new ones as `group|name`. */
export const learnTags = (
  tags: readonly { group: TagGroup; name: string }[],
  dry: boolean,
): string[] => {
  const lists: TagLists = readTagLists();
  const fresh: string[] = [];
  for (const t of tags)
    if (!inList(lists[t.group], t.name)) {
      lists[t.group].push(t.name);
      fresh.push(`${t.group}|${t.name}`);
    }
  if (fresh.length && !dry) writeTagLists(lists);
  return fresh;
};

/** A file's tags, by group, as a record holds them. */
type FileTags = NonNullable<MediaRecord["files"][number]["tags"]>;

/**
 * A file's tags with those the site's lists lack taken off, unless the file had them already.
 *
 * @param tags The tags it is to have.
 * @param lists The site's lists.
 * @param had The tags it has now, which stay whatever the lists say.
 * @returns The tags it may have; none when none are left.
 */
export const listedTags = (
  tags: FileTags | undefined,
  lists: TagLists,
  had: FileTags = {},
): FileTags | undefined => {
  if (!tags) return undefined;
  const kept = Object.fromEntries(
    TAG_GROUPS.flatMap((g) => {
      // A tag the lists have in another case is written as the lists spell it.
      const names = [
        ...new Set(
          (tags[g] ?? []).flatMap((name) => {
            if ((had[g] ?? []).includes(name)) return [name];
            return listed(lists[g], name) ?? [];
          }),
        ),
      ];
      return names.length ? [[g, names]] : [];
    }),
  ) as FileTags;
  return Object.keys(kept).length ? kept : undefined;
};

/**
 * A record as it may be written: each tag it adds to a file that the site's lists lack is taken
 * off, so the site still builds; the album's page suggests it until it is added to its list. A tag
 * the file had already stays as it was. Every record write passes through here.
 *
 * @param record The record about to be written.
 * @param was The record it replaces, if any.
 * @returns The record to write: the same one when nothing is held.
 */
export const holdUnlisted = (record: MediaRecord, was?: MediaRecord): MediaRecord => {
  if (!record.files.some((f) => f.tags)) return record;
  const lists = readTagLists();
  const had = new Map((was?.files ?? []).map((f) => [f.n, f.tags ?? {}]));
  let changed = false;
  const files = record.files.map((f) => {
    const tags = listedTags(f.tags, lists, had.get(f.n));
    if (JSON.stringify(tags) === JSON.stringify(f.tags)) return f;
    changed = true;
    const { tags: _, ...rest } = f;
    return tags ? { ...rest, tags } : rest;
  });
  return changed ? ({ ...record, files } as MediaRecord) : record;
};

/**
 * Whether words can stand as a tag in the site's lists: one line, each level of its path written
 * once trimmed, none empty or only organizing Lightroom's tree, as `Crew|Ana`.
 */
export const isPlainTag = (name: string): boolean =>
  name !== "" && !/\p{Cc}/u.test(name) && publicPath(name) === name;

/**
 * Whether words can stand as a name in a list of the site's: one line, trimmed, not empty.
 */
export const isPlainName = (name: string): boolean =>
  name !== "" && !/\p{Cc}/u.test(name) && name.trim() === name;

/**
 * Adds a tag to its group's list, as accepting its suggestion does; the next sync puts it on the
 * pictures whose files carry it.
 *
 * @param tag `group|path`, such as `what|Animals|Penguins`.
 * @returns Whether the list lacked it.
 */
export const acceptTag = (tag: string): boolean => {
  const at = tag.indexOf("|");
  const group = TAG_GROUPS.find((g) => g === tag.slice(0, at));
  const name = tag.slice(at + 1);
  if (!group || !isPlainTag(name))
    throw new Error(`"${tag}" is not a tag: use who|name, what|name or scene|name`);
  const lists = readTagLists();
  if (inList(lists[group], name)) return false;
  lists[group].push(name);
  writeTagLists(lists);
  return true;
};
