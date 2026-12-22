// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a planned fix or edit of the facts inside files comes to: the field-by-field changes, the
 * guesses with their reasons, the gaps left and any conflicts.
 *
 * @module
 */

import type { Failure, Plan } from "./engine.ts";

/** What a fix did, or with `dryRun` would do. */
export interface FixResult {
  /** How many files it was given. */
  readonly files: number;
  readonly items: number;
  readonly paired: number;
  readonly dryRun: boolean;
  readonly written: number;
  readonly changes: Plan["changes"];
  readonly guesses: Plan["guesses"];
  readonly gaps: Plan["gaps"];
  readonly conflicts: Plan["conflicts"];
  readonly rounds: number;
  readonly unsure: readonly string[];
  /** Files it doesn't read. */
  readonly skipped: readonly string[];
  readonly failed: readonly Failure[];
  /** Every change, as `job.confirm` takes it back to write exactly what was previewed. */
  readonly confirm: readonly string[];
}

/** A plan's changes as a fix's confirmation lists them. */
export const confirmOf = (changes: Plan["changes"]): string[] =>
  changes.map((c) => `${c.file}\u0000${c.field}\u0000${c.from}\u0000${c.to}`);

/** A plan's result, once written (or not). */
export const resultOf = (
  plan: Plan,
  extra: {
    files: number;
    skipped: readonly string[];
    dryRun: boolean;
    failed: readonly Failure[];
    written: number;
  },
): FixResult => ({
  files: extra.files,
  items: plan.planned.length,
  paired: plan.planned.filter((p) => p.unit.members.length > 1).length,
  dryRun: extra.dryRun,
  written: extra.written,
  changes: plan.changes,
  guesses: plan.guesses,
  gaps: plan.gaps,
  conflicts: plan.conflicts,
  rounds: plan.rounds,
  unsure: plan.unsure,
  skipped: extra.skipped,
  failed: extra.failed,
  confirm: confirmOf(plan.changes),
});
