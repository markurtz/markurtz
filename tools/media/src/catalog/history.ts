// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Past runs from the records' histories, newest first: when, which item, what ran and what it
 * changed.
 *
 * @module
 */

import type { Run } from "@markurtz/media-contract/records";
import { InputError } from "../shared/job.ts";
import { allRecords, recordOf } from "./records.ts";

/** A run with the page path of its item. */
export interface ItemRun extends Run {
  readonly path: string;
}

/**
 * Past runs, newest first: one item's, or every item's.
 *
 * @param filter `since` keeps runs on or after a day, such as `2026-12-01`.
 * @throws InputError for a day that isn't one, or an item with no record.
 */
export const historyOf = (
  filter: { readonly path?: string; readonly since?: string } = {},
): ItemRun[] => {
  const { path, since } = filter;
  if (since !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(since))
    throw new InputError(`a day is written like 2026-12-01, not "${since}"`);
  const items =
    path === undefined
      ? allRecords()
      : [(({ item, record }) => ({ path: item.path, record }))(recordOf(path))];
  return items
    .flatMap(({ path: p, record }) => record.runs.map((r) => ({ ...r, path: p })))
    .filter((r) => since === undefined || r.at.slice(0, 10) >= since)
    .toSorted((a, b) => b.at.localeCompare(a.at) || a.path.localeCompare(b.path));
};
