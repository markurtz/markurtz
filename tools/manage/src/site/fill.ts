// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Facts a new draft was made without. New asks only a title and a date, so every other fact its
 * kind needs is written as a held mark until it is filled in: a word fact as `[confirm the place]`,
 * a label as the value most entries of the kind take, with `# [confirm the region]` beside it.
 * A held mark keeps the draft out of Publish, as it keeps a release back, so nothing guessed goes
 * live before it was looked at. Writing a fact, or keeping its guess, takes its mark away.
 */
import { type Document, isMap, isScalar, isSeq, type Node, type Pair, type YAMLMap } from "yaml";

/** The held mark for a fact still to fill in, in the words the page file shows it by. */
export const confirmMark = (words: string): string => `[confirm the ${words}]`;

/** A held mark for a fact still to fill in, as a whole value: `[confirm the place]`. */
const WHOLE = /^\s*\[confirm the ([^\]\n]+)\]\s*$/;

/** A guess's mark, in a comment beside its value. */
const BESIDE = /\s*\[confirm the [^\]\n]+\]/g;

/** The words a key is written by in a held mark: `startedAt` reads `started at`. */
export const wordsOfKey = (key: string): string =>
  key.replaceAll(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** One fact a draft still needs: to fill in, or a guess to keep or change. */
export interface ToFill {
  /** Where it sits in page.yaml: `["summary"]`, `["facts", "camera"]`. */
  readonly path: readonly string[];
  /** The value guessed, for a label New chose; none for a fact to fill in. */
  readonly guess?: unknown;
}

/** The pairs of a page's own facts: its top keys, then those under facts. */
const pairsOf = (doc: Document): { readonly at: readonly string[]; readonly pair: Pair }[] => {
  const top = doc.contents;
  if (!isMap(top)) return [];
  const own = top.items.map((pair) => ({ at: [String(keyOf(pair))], pair }));
  const facts = top.get("facts", true);
  const under = isMap(facts)
    ? facts.items.map((pair) => ({ at: ["facts", String(keyOf(pair))], pair }))
    : [];
  return [...own.filter(({ at }) => at[0] !== "facts"), ...under];
};

/** A pair's key as written. */
const keyOf = (pair: Pair): unknown => (isScalar(pair.key) ? pair.key.value : pair.key);

/** Whether a value is a held mark alone: a word fact, or a list of one, still to fill in. */
const isMark = (node: unknown): boolean =>
  (isScalar(node) && typeof node.value === "string" && WHOLE.test(node.value)) ||
  (isSeq(node) && node.items.length > 0 && node.items.every((item) => isMark(item)));

/** Whether a node's own comment holds a guess's mark. */
const marked = (node: unknown): boolean =>
  typeof (node as Node | undefined)?.comment === "string" &&
  /\[confirm the /.test((node as Node).comment as string);

/** The facts a draft's page.yaml still needs, in the order the file has them. */
export const toFillIn = (doc: Document): ToFill[] =>
  pairsOf(doc).flatMap(({ at, pair }): ToFill[] => {
    if (isMark(pair.value)) return [{ path: at }];
    if (marked(pair.value) || marked(pair.key))
      return [{ path: at, guess: (pair.value as Node).toJSON() }];
    return [];
  });

/** Marks a value New guessed: its mark goes in a comment beside it. */
export const markGuess = (doc: Document, path: readonly string[], words: string): void => {
  const node = doc.getIn(path, true) as Node | undefined;
  if (node) node.comment = ` ${confirmMark(words)}`;
};

/** Takes a guess's mark away from the fact a path is in: it was written, or kept as guessed. */
export const clearGuess = (doc: Document, path: readonly (string | number)[]): void => {
  const own = path[0] === "facts" ? path.slice(0, 2) : path.slice(0, 1);
  const parent = own.length === 1 ? doc.contents : doc.getIn(own.slice(0, 1), true);
  if (!isMap(parent)) return;
  const pair = (parent as YAMLMap).items.find((p) => keyOf(p) === own.at(-1));
  for (const node of [pair?.key, pair?.value] as (Node | undefined)[]) {
    if (!marked(node)) continue;
    const left = (node as Node).comment?.replaceAll(BESIDE, "").trim();
    (node as Node).comment = left ? ` ${left}` : null;
  }
};
