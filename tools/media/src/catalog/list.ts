// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The items that have records, and one item in full: its facts and its numbered files.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { ITEM_KINDS, type ItemKind, type MediaRecord } from "@markurtz/media-contract/records";
import { InputError } from "../shared/job.ts";
import { itemFileOf, readFacts, summaryField } from "./items.ts";
import { allRecords, recordOf } from "./records.ts";

/** One item in a list. */
export interface ItemRow {
  readonly path: string;
  readonly kind: ItemKind;
  readonly files: number;
  readonly draft: boolean;
  /** When its newest run was, if it has had one. */
  readonly updated?: string;
}

/**
 * The items that have records, by page path.
 *
 * @throws InputError for a kind that isn't one.
 */
export const listItems = (
  filter: { readonly kind?: string; readonly drafts?: boolean } = {},
): ItemRow[] => {
  const { kind, drafts = false } = filter;
  if (kind !== undefined && !ITEM_KINDS.some((k) => k === kind))
    throw new InputError(`no kind "${kind}": the kinds are ${ITEM_KINDS.join(", ")}`);
  return allRecords()
    .filter(
      ({ record }) => (kind === undefined || record.kind === kind) && (!drafts || record.draft),
    )
    .map(({ path, record }) =>
      Object.assign(
        { path, kind: record.kind, files: record.files.length, draft: record.draft === true },
        record.runs[0] ? { updated: record.runs[0].at } : {},
      ),
    );
};

/** One item: its page path, its own file's facts and its record. */
export type ItemView = MediaRecord & {
  readonly path: string;
  readonly facts: Record<string, unknown>;
  /** Which of the facts is its one-line summary, for a kind that has one. */
  readonly summary?: string;
};

/**
 * One item's facts and its numbered files.
 *
 * @throws InputError when it isn't an item with a record.
 */
export const showItem = (path: string): ItemView => {
  const { item, record } = recordOf(path);
  const file = itemFileOf(item);
  const summary = summaryField(item.kind, file);
  return {
    path: item.path,
    facts: file && existsSync(file) ? readFacts(file) : {},
    ...(summary ? { summary } : {}),
    ...record,
  };
};
