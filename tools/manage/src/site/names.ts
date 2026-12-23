// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's fields by the words its forms use, for Changes and History: `facts.gear` is Gear, a
 * body row is its kind (Text, Pictures, Cards), the summary is Summary.
 *
 * @module
 */

import { wordOf } from "@markurtz/content/rows";
import { HINTS, keyName } from "./panel/fields/hints.ts";
import { KIND_WORDS, WORDS } from "./panel/words.ts";

/** The page's own keys, by the words the panel shows them under. */
const OWN: Readonly<Record<string, string>> = {
  title: WORDS.title,
  summary: WORDS.summary,
  covers: KIND_WORDS.pictures,
  facts: KIND_WORDS.facts,
};

/** A key's words in a kind's forms: its hint's label, any kind's, or the key in words. */
const labelOf = (kind: string | undefined, key: string): string =>
  (kind === undefined ? undefined : HINTS[kind]?.[key]?.label) ??
  HINTS["*"]?.[key]?.label ??
  HINTS["*"]?.[key.split(".").slice(-2).join(".")]?.label ??
  keyName(key);

/** A body row's name: its kind's word, such as Text or Cards. */
export const rowName = (row: unknown): string => {
  const word = wordOf(row);
  if (word === undefined) return KIND_WORDS.text;
  return (KIND_WORDS as Readonly<Record<string, string>>)[word] ?? keyName(word);
};

/**
 * A field's name as the forms say it.
 *
 * @param kind The page's kind, such as `project`, for its own labels.
 * @param path The key's path in page.yaml: `["facts", "gear"]`, `["summary"]`.
 */
export const fieldName = (kind: string | undefined, path: readonly string[]): string => {
  const [head, ...rest] = path;
  if (head === undefined) return keyName("page");
  if (head === "facts" && rest.length) return labelOf(kind, rest.join("."));
  return OWN[head] ?? labelOf(kind, path.join("."));
};

/** The names of the body rows given, each once, in order. */
export const rowNames = (rows: readonly unknown[]): string[] => [...new Set(rows.map(rowName))];

/**
 * The fields some edits touched, by the forms' words: a body row by its kind, any other key by
 * its label. A row taken out is named as it was, so the page as it was is asked for.
 *
 * @param kind The page's kind.
 * @param body The page's body rows before the edits.
 * @param edits The edits, each its key's path and, for rows put in, the rows.
 */
export const editNames = (
  kind: string | undefined,
  body: readonly unknown[],
  edits: readonly {
    readonly path: readonly (string | number)[];
    readonly insert?: readonly unknown[] | undefined;
    readonly count?: number | undefined;
  }[],
): string[] => [
  ...new Set(
    edits.flatMap((e) => {
      const [head, at] = e.path;
      if (head === "body" && typeof at === "number")
        return rowNames(e.insert ?? body.slice(at, at + (e.count ?? 1)));
      return [
        fieldName(
          kind,
          e.path.filter((p): p is string => typeof p === "string"),
        ),
      ];
    }),
  ),
];
