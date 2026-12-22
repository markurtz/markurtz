// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tags on files: listed with how many files carry each and look-alike tags side by side, and
 * renamed, merged or retired in every record and in the site's lists, and nothing else.
 *
 * A tag is written `group|path`, such as `what|Animals|Birds|Penguin`; a plain name is a what.
 *
 * @module
 */

import { existsSync } from "node:fs";
import type { Section } from "@markurtz/page-format/schema";
import {
  fileNumber,
  PAGE_NAME,
  TAG_GROUPS,
  type MediaRecord,
  type RecordFile,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { isUnder, levelsOf, tagLeaf, unreleased } from "@markurtz/media-contract/tags";
import { byOf, InputError, type Job } from "../shared/job.ts";
import { andList } from "../shared/words.ts";
import { readTagLists, writeTagLists, type TagLists } from "./labels.ts";
import { itemFileOf, readFacts } from "./items.ts";
import { allRecords, itemOf, withRun, writeRecord } from "./records.ts";

/** A tag: its group and name. */
export interface Tag {
  readonly group: TagGroup;
  readonly name: string;
}

/** A tag as typed: `group|path`, or a plain name for a what. */
export const tagOf = (word: string): Tag => {
  const at = word.indexOf("|");
  if (at < 0) return { group: "what", name: word.trim() };
  const group = TAG_GROUPS.find((g) => g === word.slice(0, at).trim().toLowerCase());
  const name = word
    .slice(at + 1)
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("|");
  if (!group || !name)
    throw new InputError(`"${word}" is not a tag: use who|name, what|name or scene|name`);
  return { group, name };
};

/** A tag as people type it. */
export const tagText = (t: Tag): string => `${t.group}|${t.name}`;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A name folded for spotting near-identical tags: case, spaces, dashes and a plural s ignored. */
export const fold = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "")
    .replace(/(?:es|s)$/, "");

/** Whether two names are within one letter of each other (a change, an extra or a missing one). */
const oneApart = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};

/** Whether two names in a group look like the same tag. */
export const lookAlike = (a: string, b: string): boolean => {
  const [x, y] = [fold(a), fold(b)];
  return x === y || (Math.min(x.length, y.length) >= 4 && oneApart(x, y));
};

/** How many files carry each tag, by group; tags in the site's lists start at 0. */
export const tagCounts = (
  records: readonly { record: MediaRecord }[],
  lists: TagLists,
): Record<TagGroup, Map<string, number>> => {
  const out = Object.fromEntries(
    TAG_GROUPS.map((g) => [g, new Map(lists[g].map((t) => [t, 0]))]),
  ) as Record<TagGroup, Map<string, number>>;
  for (const { record } of records)
    for (const f of record.files)
      for (const g of TAG_GROUPS)
        for (const t of f.tags?.[g] ?? []) {
          const known = [...out[g].keys()].find((k) => same(k, t)) ?? t;
          out[g].set(known, (out[g].get(known) ?? 0) + 1);
        }
  return out;
};

/** A tag in a list: how many files carry it, and the tags in its group that look like it. */
export interface TagRow {
  readonly tag: string;
  readonly files: number;
  readonly alike: readonly string[];
}

/**
 * The tags on files, by group, most used first, with look-alike tags side by side.
 *
 * @throws InputError for a group that isn't one.
 */
export const listTags = (group?: string): Partial<Record<TagGroup, TagRow[]>> => {
  if (group !== undefined && !TAG_GROUPS.some((g) => g === group))
    throw new InputError(`no group "${group}": the groups are ${TAG_GROUPS.join(", ")}`);
  const counts = tagCounts(allRecords(), readTagLists());
  const result: Partial<Record<TagGroup, TagRow[]>> = {};
  for (const g of TAG_GROUPS.filter((x) => group === undefined || x === group)) {
    const tags = [...counts[g].entries()].toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b));
    result[g] = tags.map(([tag, files]) => ({
      tag,
      files,
      alike: tags.map(([t]) => t).filter((t) => t !== tag && lookAlike(t, tag)),
    }));
  }
  return result;
};

/**
 * A path with a `from` tag, or the level it sits under, moved to `into`: `Animals|Seals|Harbor`
 * becomes `Animals|Seal|Harbor` when `Animals|Seals` is renamed. Undefined drops it (no `into`);
 * a path under no `from` tag stays as it is.
 */
const moved = (path: string, from: readonly Tag[], into: Tag | undefined): string | undefined => {
  const x = from.find((t) => isUnder(path, t.name));
  if (!x) return path;
  if (!into) return undefined;
  const below = levelsOf(path)
    .slice(levelsOf(x.name).length)
    .map((level) => level.split("|").at(-1));
  return [into.name, ...below].join("|");
};

/** Paths with every `from` tag moved to `into`, each once (case ignored), in their order. */
export const movedAll = (paths: readonly string[], from: readonly Tag[], into: Tag | undefined) =>
  paths
    .map((t) => moved(t, from, into))
    .filter((t): t is string => t !== undefined)
    .filter((t, i, all) => all.findIndex((x) => same(x, t)) === i);

/** One file's tags with every `from` tag moved to `into` (or dropped, with no `into`). */
const swap = (f: RecordFile, from: readonly Tag[], into: Tag | undefined): RecordFile => {
  const group = from[0]?.group as TagGroup;
  const own = f.tags?.[group] ?? [];
  if (!own.some((t) => from.some((x) => isUnder(t, x.name)))) return f;
  const next = movedAll(own, from, into);
  const tags = { ...f.tags, [group]: next };
  if (!next.length) delete tags[group];
  const { tags: _old, ...rest } = f;
  return Object.keys(tags).length ? { ...rest, tags } : rest;
};

/** What a change of tags did, or with `dryRun` would do. */
export interface TagChange {
  readonly from: readonly string[];
  readonly into?: string;
  /** The files it changes, by item. */
  readonly items: readonly { readonly path: string; readonly numbers: readonly number[] }[];
  readonly files: number;
  readonly written: boolean;
}

/**
 * Swaps tags in every record and in the site's lists.
 *
 * @param from The tags to take away, all in one group.
 * @param into The tag they become, or undefined to drop them.
 */
const change = (from: readonly Tag[], into: Tag | undefined, verb: string, job: Job): TagChange => {
  const lists = readTagLists();
  const group = (from[0] as Tag).group;
  const known = [...tagCounts(allRecords(), lists)[group].keys()];
  for (const t of from)
    if (!known.some((k) => isUnder(k, t.name))) throw new InputError(`no tag ${tagText(t)}`);
  // A section's rule names its tags as written: one renamed or taken away leaves it empty.
  const ruled = allRecords().flatMap(({ path }) => {
    const file = itemFileOf(itemOf(path));
    const page = file?.endsWith(PAGE_NAME) && existsSync(file) ? readFacts(file) : {};
    const sections = page["sections"];
    return (Array.isArray(sections) ? (sections as Section[]) : []).flatMap((s) =>
      from
        .filter((t) => (s.rule?.[group] ?? []).some((v) => isUnder(String(v), t.name)))
        .map((t) => `${tagText(t)} picks the pictures of section "${s.id}" on ${path}'s page`),
    );
  });
  if (ruled.length) throw new InputError(`${ruled.join("; ")}: change the section's rule first`);
  const changed = allRecords().flatMap(({ path, record }) => {
    const numbers = record.files.filter((f) => swap(f, from, into) !== f).map((f) => f.n);
    return numbers.length ? [{ path, record, numbers }] : [];
  });
  // A page never names a person with no model release: a pet renamed into a family, say.
  const unsigned = changed.flatMap(({ path, record, numbers }) =>
    record.draft
      ? []
      : record.files
          .filter((f) => !f.draft && numbers.includes(f.n))
          .map((f) => swap(f, from, into))
          .filter((f) => unreleased(f).length)
          .map(
            (f) =>
              `${path} file ${fileNumber(f.n)} would name ${andList(unreleased(f).map(tagLeaf))}`,
          ),
  );
  if (unsigned.length)
    throw new InputError(
      `${unsigned.join("; ")} with no model release: set the release in the files and sync them first`,
    );
  const files = changed.reduce((n, c) => n + c.numbers.length, 0);
  const result = (written: boolean): TagChange => ({
    from: from.map(tagText),
    ...(into ? { into: tagText(into) } : {}),
    items: changed.map(({ path, numbers }) => ({ path, numbers })),
    files,
    written,
  });
  if (job.dryRun === true) return result(false);
  const note = `tags: ${verb} ${from.map(tagText).join(", ")}${into ? ` into ${tagText(into)}` : ""}`;
  for (const { path, record } of changed)
    writeRecord(
      path,
      withRun(
        { ...record, files: record.files.map((f) => swap(f, from, into)) },
        byOf(job, `tags ${verb}`),
        [note],
      ),
    );
  lists[group] = movedAll(lists[group], from, into);
  writeTagLists(lists);
  return result(true);
};

/**
 * A renamed tag's path. A name with no `|` renames the tag's last level in place
 * (`Animals|Seals` to `Seal` is `Animals|Seal`); a path, with or without its group, is the whole
 * new path.
 */
export const newName = (from: Tag, word: string): string => {
  if (!word.trim()) return "";
  if (!word.includes("|")) return [...levelsOf(from.name).slice(-2, -1), word.trim()].join("|");
  const head = word.slice(0, word.indexOf("|")).trim().toLowerCase();
  const typed = tagOf(TAG_GROUPS.some((g) => g === head) ? word : `${from.group}|${word}`);
  if (typed.group !== from.group) throw new InputError("a rename keeps a tag in its group");
  return typed.name;
};

/**
 * Renames a tag, or a level and every path under it, in every record and the site's lists.
 *
 * @param tag The tag, as `group|path` or a plain name for a what.
 * @param name Its new name: a last level alone, or a whole path in the same group.
 */
export const renameTag = (tag: string, name: string, job: Job = {}): TagChange => {
  const from = tagOf(tag);
  const into = { group: from.group, name: newName(from, name) };
  if (!into.name) throw new InputError("say the tag's new name");
  const known = [...tagCounts(allRecords(), readTagLists())[from.group].keys()];
  if (!same(from.name, into.name) && known.some((k) => isUnder(k, into.name)))
    throw new InputError(`${tagText(into)} is a tag already: merge the two instead`);
  return change([from], into, "rename", job);
};

/** Merges tags of one group into one of them (or a new one), in every record and the site's lists. */
export const mergeTags = (tags: readonly string[], into: string, job: Job = {}): TagChange => {
  const target = tagOf(into);
  const from = tags
    .map(tagOf)
    .filter((t) => !same(t.name, target.name) || t.group !== target.group);
  if (from.some((t) => t.group !== target.group))
    throw new InputError("merge tags from one group at a time");
  if (!from.length) throw new InputError("name a tag to merge into another");
  return change(from, target, "merge", job);
};

/** Takes tags of one group off every file and out of the site's lists. */
export const retireTags = (tags: readonly string[], job: Job = {}): TagChange => {
  if (!tags.length) throw new InputError("name the tags to retire");
  const from = tags.map(tagOf);
  if (from.some((t) => t.group !== (from[0] as Tag).group))
    throw new InputError("retire tags from one group at a time");
  return change(from, undefined, "retire", job);
};
