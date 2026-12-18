// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the page works out for a write: the edits a form asks for across the pictures picked, and the
 * values they share.
 *
 * @module
 */

import { RELEASES, TAG_GROUPS as TREE_GROUPS } from "@markurtz/media-contract/tags";
import type { FileEdit } from "../meta/edit.ts";
import type { Fact } from "../meta/facts.ts";
import type { Stack } from "./api.ts";

/** The words a form edits, in the order it shows them. */
export const WORDS = [
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
] as const satisfies readonly Fact[];

/** The tag groups, in the order they show: the keyword tree's, then keywords outside it. */
export const TAG_GROUPS = [...TREE_GROUPS, "keywords"] as const satisfies readonly Fact[];

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

export { RELEASES };

/** A stack's files: the picture with its RAW, sidecar and Live Photo video. */
export const filesOf = (stack: Stack): string[] => stack.files.map((f) => f.file);

/** A fact's value as text: lists joined by "; ", as a form takes them. */
export const textOf = (stack: Stack, fact: Fact): string => {
  const value = (stack.facts as unknown as Readonly<Record<string, unknown>>)[fact];
  return Array.isArray(value) ? value.join("; ") : value === undefined ? "" : String(value);
};

/** The value the stacks share, or nothing when they differ. */
export const shared = (stacks: readonly Stack[], fact: Fact): string | undefined => {
  const values = new Set(stacks.map((s) => textOf(s, fact)));
  return values.size === 1 ? [...values][0] : undefined;
};

/** The pictures, for a title: a file name, or how many. */
export const named = (stacks: readonly Stack[]): string =>
  stacks.length === 1 ? (stacks[0]?.files[0]?.name ?? "") : `${stacks.length} pictures`;

/**
 * The edits that set what a form changed on every stack: a value typed sets it, a value cleared
 * takes it out. A field left as it was (or left blank where the stacks differ) stays.
 */
export const factEdits = (
  stacks: readonly Stack[],
  before: Readonly<Partial<Record<Fact, string>>>,
  after: Readonly<Partial<Record<Fact, string>>>,
): FileEdit[] => {
  const set: Partial<Record<Fact, string>> = {};
  const clear: Fact[] = [];
  for (const [fact, value] of Object.entries(after) as [Fact, string][]) {
    const was = before[fact];
    if (value.trim() === (was ?? "").trim() || (was === undefined && !value.trim())) continue;
    if (value.trim()) set[fact] = value.trim();
    else clear.push(fact);
  }
  if (!Object.keys(set).length && !clear.length) return [];
  return stacks.map((s) => ({
    files: filesOf(s),
    ...(Object.keys(set).length ? { set } : {}),
    ...(clear.length ? { clear } : {}),
  }));
};

/** A tag as an edit names it: `what|animals|penguin`, or a bare keyword. */
export const tagPath = (group: TagGroup, tag: string): string =>
  group === "keywords" ? tag : `${group}|${tag}`;

/** The edits that add and take off tags on every stack. */
export const tagChanges = (
  stacks: readonly Stack[],
  add: readonly string[],
  remove: readonly string[],
): FileEdit[] =>
  add.length || remove.length
    ? stacks.map((s) => ({
        files: filesOf(s),
        ...(add.length ? { add } : {}),
        ...(remove.length ? { remove } : {}),
      }))
    : [];

/** Each tag of a group on the stacks, with how many of them have it. */
export const tagsOn = (stacks: readonly Stack[], group: TagGroup): [string, number][] => {
  const counts = new Map<string, number>();
  for (const s of stacks) for (const t of s.facts[group]) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].toSorted(([a], [b]) => a.localeCompare(b));
};
