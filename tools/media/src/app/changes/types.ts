// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes as the server keeps them, beside the local settings, so they outlast the
 * browser: the changes waiting for the one review, which suggestions Mark accepted or checked, and
 * the marks a value keeps once it is written (a suggestion's reason until Mark says it looks
 * right, Saved until the next Sync sends it). The page imports this file too.
 *
 * @module
 */

import type { Change, PictureRef } from "../albums/types.ts";

/** What Mark said of a suggestion: take it (it keeps its Suggested mark), or it looks right. */
export type Verdict = "accepted" | "checked";

/** A mark a written value keeps: where it came from, until Mark checks it or it is sent. */
export interface KeptMark {
  readonly ref: PictureRef;
  /** The fact, such as `town` or `who`. */
  readonly fact: string;
  /** Suggested (with why) until Mark says it looks right; Saved until the next Sync sends it. */
  readonly source: "suggested" | "saved";
  readonly reason?: string;
}

/** Everything the server keeps of the collected changes. */
export interface Collected {
  readonly changes: readonly Change[];
  /** What Mark said of each suggestion, by its change's id; a suggestion not named waits. */
  readonly verdicts: Readonly<Record<string, Verdict>>;
  readonly kept: readonly KeptMark[];
}

/**
 * What was collected, with a stamp of the file it was read from: a write must name the stamp it
 * was made from, so one window can't write over what another kept since.
 */
export interface Stamped extends Collected {
  readonly stamp: string;
}

/** The words a refused write starts with, so the page knows to read again and merge. */
export const STALE = "the changes were kept from another window since";

/** Nothing collected. */
export const NOTHING: Collected = { changes: [], verdicts: {}, kept: [] };
