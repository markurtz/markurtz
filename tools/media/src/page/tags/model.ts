// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Tags as fast tagging works with them: each a full path in its group (`who|Family|Ana`), any
 * number of them in each of Who, What and Scene on a picture, and the collected change that puts
 * some on or takes some off a set of pictures.
 *
 * @module
 */

import type { Facts } from "../../meta/facts.ts";
import type { Change, FactValue, Picture } from "../api.ts";
import { sameRef } from "../changes/model.ts";
import { refersTo, refOf } from "../store/media.ts";

/** The tag groups, in the order they show. */
export const TAG_GROUPS = ["who", "what", "scene"] as const;

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

/** Each group's name. */
export const GROUP_NAMES: Readonly<Record<TagGroup, string>> = {
  who: "Who",
  what: "What",
  scene: "Scene",
};

/** A tag's group and its path in the group; none for text that isn't a tag. */
export const partsOf = (tag: string): { group: TagGroup; path: string } | undefined => {
  const at = tag.indexOf("|");
  const group = tag.slice(0, at) as TagGroup;
  const path = tag.slice(at + 1);
  return TAG_GROUPS.includes(group) && path.trim() ? { group, path } : undefined;
};

/** A tag as people read it: `Who › Family › Ana`. */
export const tagText = (tag: string): string => {
  const parts = partsOf(tag);
  return parts ? [GROUP_NAMES[parts.group], ...parts.path.split("|")].join(" › ") : tag;
};

/** A tag's last part: `Ana`. */
export const leafOf = (tag: string): string => tag.slice(tag.lastIndexOf("|") + 1);

/** Every tag on a picture, as full paths. */
export const tagsOn = (p: Picture): string[] =>
  TAG_GROUPS.flatMap((g) => (p.facts[g] ?? []).map((path) => `${g}|${path}`));

/** How many of some pictures carry each tag, most carried first, then by name. */
export const tagCounts = (pictures: readonly Picture[]): [string, number][] => {
  const counts = new Map<string, number>();
  for (const p of pictures)
    for (const t of new Set(tagsOn(p))) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

/** Whether every one of some pictures (at least one) carries a tag. */
export const allHave = (pictures: readonly Picture[], tag: string): boolean =>
  pictures.length > 0 && pictures.every((p) => tagsOn(p).includes(tag));

let made = 0;

/** A change's title: what it puts on and takes off, by group when it is one group. */
const titleOf = (add: readonly string[], remove: readonly string[]): string => {
  const groups = new Set([...add, ...remove].map((t) => partsOf(t)?.group));
  const words = [
    ...(add.length ? [`add ${add.map(leafOf).join(", ")}`] : []),
    ...(remove.length ? [`take off ${remove.map(leafOf).join(", ")}`] : []),
  ].join("; ");
  const [one] = groups;
  return `${groups.size === 1 && one ? GROUP_NAMES[one] : "Tags"}: ${words}`;
};

/** A tag change's title, with how many pictures it is for. */
const tagTitle = (add: readonly string[], remove: readonly string[], n: number): string =>
  `${titleOf(add, remove)} (${n} ${n === 1 ? "picture" : "pictures"})`;

/** The pictures as the files have them, by the pictures shown with tags collected on them. */
const RAW = new WeakMap<Picture, Picture>();

/** A picture as its files have it, for one shown with the tags collected on it. */
export const rawOf = (p: Picture): Picture => RAW.get(p) ?? p;

/** Whether two lists hold the same tags. */
const sameTags = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((t) => b.includes(t));

/**
 * A tag change met by the ones collected already: where it takes back what one of them puts on
 * (or puts back what one takes off), on the same pictures, the two cancel for those pictures, so
 * toggling a tag twice leaves nothing to write.
 *
 * @param change The new change.
 * @returns The collected changes made smaller (none of their pictures left: to drop), and what is
 *   left of the new change, if anything.
 */
export const cancelOut = (
  changes: readonly Change[],
  change: Change,
): { readonly smaller: readonly Change[]; readonly made?: Change } => {
  let targets = change.targets;
  const smaller: Change[] = [];
  for (const c of changes) {
    const opposite =
      c.source === "edit" &&
      !Object.keys(c.set).length &&
      sameTags(c.add, change.remove) &&
      sameTags(c.remove, change.add);
    if (!opposite) continue;
    const both = c.targets.filter((t) => targets.some((m) => sameRef(m.ref, t.ref)));
    if (!both.length) continue;
    targets = targets.filter((m) => !both.some((t) => sameRef(t.ref, m.ref)));
    const left = c.targets.filter((t) => !both.includes(t));
    smaller.push({ ...c, targets: left, title: tagTitle(c.add, c.remove, left.length) });
  }
  if (targets === change.targets) return { smaller, made: change };
  return targets.length
    ? {
        smaller,
        made: { ...change, targets, title: tagTitle(change.add, change.remove, targets.length) },
      }
    : { smaller };
};

/**
 * The change that puts tags on and takes tags off some pictures: only the pictures it changes are
 * its targets, each with its groups' tags as they were.
 *
 * @returns None when it would change nothing.
 */
export const tagChange = (
  pictures: readonly Picture[],
  add: readonly string[],
  remove: readonly string[] = [],
): Change | undefined => {
  const on = add.filter((t) => partsOf(t));
  const off = remove.filter((t) => partsOf(t));
  const groups = [
    ...new Set([...on, ...off].map((t) => (partsOf(t) as { group: TagGroup }).group)),
  ];
  const targets = pictures
    .filter((p) => {
      const own = tagsOn(p);
      return on.some((t) => !own.includes(t)) || off.some((t) => own.includes(t));
    })
    .map((p) => ({
      ref: refOf(p),
      // What the files have, not what the changes collected already show.
      was: Object.fromEntries(
        groups.map((g): [string, FactValue] => [g, [...(rawOf(p).facts[g] ?? [])]]),
      ),
    }));
  if (!targets.length) return undefined;
  made += 1;
  return {
    id: `tags-${Date.now()}-${made}`,
    title: tagTitle(on, off, targets.length),
    set: {},
    add: on,
    remove: off,
    targets,
    source: "edit",
  };
};

/** The paths of some tags in one group. */
const pathsIn = (tags: readonly string[], group: TagGroup): string[] =>
  tags.flatMap((t) => {
    const parts = partsOf(t);
    return parts?.group === group ? [parts.path] : [];
  });

/**
 * Some pictures with the tag changes collected so far put on and taken off, so a second click on
 * a tag sees the first: a picture no change targets is passed through as it is.
 */
export const withTags = (
  pictures: readonly Picture[],
  changes: readonly Change[],
): readonly Picture[] => {
  const tagging = changes.filter((c) => [...c.add, ...c.remove].some((t) => partsOf(t)));
  if (!tagging.length) return pictures;
  return pictures.map((p) => {
    let facts = p.facts;
    for (const c of tagging) {
      if (!c.targets.some((t) => refersTo(t.ref, p))) continue;
      const next: Facts = { ...facts };
      for (const g of TAG_GROUPS) {
        const on = pathsIn(c.add, g);
        const off = pathsIn(c.remove, g);
        if (!on.length && !off.length) continue;
        const own = facts[g].filter((t) => !off.includes(t));
        next[g] = [...own, ...on.filter((t) => !own.includes(t))];
      }
      facts = next;
    }
    if (facts === p.facts) return p;
    const shown = { ...p, facts };
    RAW.set(shown, rawOf(p));
    return shown;
  });
};

/** The change that flips a tag on some pictures: off when all carry it, else on for the rest. */
export const toggleChange = (pictures: readonly Picture[], tag: string): Change | undefined =>
  allHave(pictures, tag) ? tagChange(pictures, [], [tag]) : tagChange(pictures, [tag]);

/** A tag typed as `who|Family|Ana`, `Who › Family › Ana` or `who: Family/Ana`, made whole. */
export const typedTag = (text: string): string | undefined => {
  const parts = text
    .split(/\s*(?:›|\||:|\/|>)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const group = parts[0]?.toLowerCase() as TagGroup;
  if (parts.length < 2 || !TAG_GROUPS.includes(group)) return undefined;
  return [group, ...parts.slice(1)].join("|");
};

/**
 * The tags a typed word finds: those with a part that starts with it first, then those that hold
 * it anywhere, each group's in its order. A typed whole tag that isn't known yet comes first.
 */
export const suggest = (typed: string, known: readonly string[], limit = 8): string[] => {
  const word = typed.trim().toLowerCase();
  if (!word) return [];
  const whole = typedTag(typed);
  const own = [...new Set(known)];
  const starts = own.filter((t) =>
    t
      .toLowerCase()
      .split("|")
      .some((p) => p.startsWith(word)),
  );
  const holds = own.filter((t) => !starts.includes(t) && t.toLowerCase().includes(word));
  return [...new Set([...(whole ? [whole] : []), ...starts, ...holds])].slice(0, limit);
};
