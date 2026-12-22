// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The select rule: which files go, by what Lightroom keeps in them. A file must pass every part
 * of the rule that is set: at least this many stars, one of these color labels, every one of
 * these keywords, and none of those. (Lightroom's pick flags stay in its catalog, so they
 * can't be part of it.)
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { levelsOf, tagLeaf } from "@markurtz/media-contract/tags";
import { type Facts, TAG_GROUPS } from "../meta/facts.ts";

/** A select rule; empty, every file passes. */
export interface Rule {
  readonly rating?: number;
  readonly labels?: readonly string[];
  readonly keywords?: readonly string[];
  readonly notKeywords?: readonly string[];
}

/** A star rating such as `3+` or `3`; nothing if it isn't one. */
export const parseRating = (text: string): number | undefined => {
  const m = /^([0-5])\+?$/.exec(text.trim());
  return m ? Number(m[1]) : undefined;
};

/**
 * Every keyword of a file in lower case: each tag as `group|path` and its plain name, and every
 * level above it the same way, so `what|animals` and `animals` both match a penguin filed under
 * `What|Animals|Birds|Penguin`.
 */
const keywordsOf = (facts: Facts): Set<string> =>
  new Set(
    [
      ...TAG_GROUPS.flatMap((g) =>
        facts[g].flatMap((path) =>
          levelsOf(path).flatMap((above) => [`${g}|${above}`, above, tagLeaf(above)]),
        ),
      ),
      ...facts.keywords,
    ].map((k) => k.toLowerCase()),
  );

/** Whether a file passes a rule. */
export const passes = (rule: Rule, facts: Facts): boolean => {
  if (rule.rating !== undefined && (facts.rating ?? 0) < rule.rating) return false;
  if (
    rule.labels?.length &&
    !rule.labels.some((l) => l.toLowerCase() === facts.label?.toLowerCase())
  )
    return false;
  const have = keywordsOf(facts);
  if (rule.keywords?.some((k) => !have.has(k.toLowerCase()))) return false;
  return !rule.notKeywords?.some((k) => have.has(k.toLowerCase()));
};

/** A rule for people: "3+ stars, label Red, not private". */
export const ruleText = (rule: Rule): string => {
  const parts = [
    rule.rating === undefined ? "" : `${rule.rating}+ stars`,
    rule.labels?.length ? `label ${rule.labels.join(" or ")}` : "",
    ...(rule.keywords ?? []).map((k) => `keyword ${k}`),
    ...(rule.notKeywords ?? []).map((k) => `not ${k}`),
  ].filter((p) => p !== "");
  return parts.length ? parts.join(", ") : "every file";
};

/**
 * A rule from its words, as ruleText writes them: "4+ stars, label Red or Green, keyword birds,
 * not private". "every file" is the empty rule.
 *
 * @throws When a part is not one of those.
 */
export const parseRule = (text: string): Rule => {
  const rule: { rating?: number; labels?: string[]; keywords?: string[]; notKeywords?: string[] } =
    {};
  for (const part of text.split(",").map((p) => p.trim())) {
    if (part === "" || part === "every file") continue;
    const stars = /^(\d)\+ stars?$/.exec(part)?.[1];
    const word = /^(label|keyword|not) (.+)$/.exec(part);
    if (stars !== undefined && parseRating(stars) !== undefined) rule.rating = Number(stars);
    else if (word?.[1] === "label") rule.labels = (word[2] as string).split(/ or /);
    else if (word?.[1] === "keyword") rule.keywords = [...(rule.keywords ?? []), word[2] as string];
    else if (word?.[1] === "not")
      rule.notKeywords = [...(rule.notKeywords ?? []), word[2] as string];
    else
      throw new Error(
        `"${part}" is not part of a rule: use "N+ stars", "label <color>", "keyword <tag>" or "not <tag>"`,
      );
  }
  return rule;
};

/** Where the default rule lives: tools/manage/select.yaml, set once in Lightroom's terms. */
export const SELECT_FILE = resolve(import.meta.dirname, "../../select.yaml");

/**
 * The default rule, from select.yaml.
 *
 * @throws When the file has no rule, or one that isn't a rule.
 */
export const defaultRule = (file = SELECT_FILE): Rule => {
  const data = parse(readFileSync(file, "utf8")) as { rule?: unknown } | null;
  if (typeof data?.rule !== "string")
    throw new Error(`${file} needs a rule, such as "rule: 3+ stars, not private"`);
  return parseRule(data.rule);
};

/**
 * The rule a run uses, and where it came from: the run's own first, then the folder's settings,
 * then the item's own rule, then the default. A rule of "every file" lets every file through.
 */
export const ruleFor = (
  rules: {
    readonly run?: string | undefined;
    readonly folder?: string | undefined;
    readonly item?: string | undefined;
  },
  file = SELECT_FILE,
): { readonly rule: Rule; readonly from: string } => {
  if (rules.run !== undefined) return { rule: parseRule(rules.run), from: "this run's rule" };
  if (rules.folder !== undefined)
    return { rule: parseRule(rules.folder), from: "the folder's settings" };
  if (rules.item !== undefined) return { rule: parseRule(rules.item), from: "the item's own rule" };
  return { rule: defaultRule(file), from: "the default rule in tools/manage/select.yaml" };
};
