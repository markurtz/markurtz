// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Tags as people type them: `subject|penguin` goes in a group of the keyword tree, a word with
 * no group is a plain keyword. Several go in one value, split by `;`.
 *
 * @module
 */

import { type Facts, TAG_GROUPS, type TagGroup } from "./facts.ts";

/** One typed tag: its group (or "keywords") and its name. */
export interface TagSpec {
  readonly group: TagGroup | "keywords";
  readonly name: string;
}

/** Tags from typed values, each split by `;`; a group that isn't one is an error. */
export const parseTags = (values: readonly string[]): TagSpec[] =>
  values
    .flatMap((v) => v.split(";"))
    .map((v) => v.trim())
    .filter((v) => v !== "")
    .map((v) => {
      if (!v.includes("|")) return { group: "keywords", name: v };
      const [top = "", ...rest] = v.split("|").map((p) => p.trim());
      const group = TAG_GROUPS.find((g) => g === top.toLowerCase());
      const name = rest.at(-1) ?? "";
      if (!group || name === "")
        throw new Error(
          `"${v}" is not a tag: use subject|name, people|name or theme|name, or a plain keyword`,
        );
      return { group, name };
    });

/** Facts with these tags added (a tag already there, in any case, is kept as it is). */
export const addTags = (facts: Facts, tags: readonly TagSpec[]): Facts => {
  const out = {
    ...facts,
    subject: [...facts.subject],
    people: [...facts.people],
    theme: [...facts.theme],
    keywords: [...facts.keywords],
  };
  for (const t of tags)
    if (!out[t.group].some((x) => x.toLowerCase() === t.name.toLowerCase()))
      out[t.group].push(t.name);
  return out;
};
