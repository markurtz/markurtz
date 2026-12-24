// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A new draft's facts still to fill in. New asks only a title and a date, and writes every other
 * fact its kind needs as a held mark: such a field shows empty with To fill in beside it, never
 * the mark's own words, and a label New guessed shows its guess with Keep beside it. Writing the
 * field, or Keep, takes the mark away; until then the draft stays out of Publish.
 *
 * @module
 */

import type { ReactNode } from "react";
import type { ToFill } from "../api.ts";
import type { EditorProps } from "../registry.ts";
import { TO_FILL } from "./words.ts";

/** A held mark for a fact still to fill in, as a whole value. */
const MARK = /^\s*\[confirm the [^\]\n]+\]\s*$/;

/** Whether a value is a held mark alone (or a list of them): nothing written there yet. */
export const isMark = (value: unknown): boolean =>
  typeof value === "string"
    ? MARK.test(value)
    : Array.isArray(value) && value.length > 0 && value.every((v) => isMark(v));

/** What a field shows for a value: a mark shows as nothing written yet. */
export const shownValue = (value: unknown): unknown =>
  isMark(value) ? (Array.isArray(value) ? [] : "") : value;

/** The fact a field's path is, among a draft's facts still to fill in. */
export const fillAt = (
  toFill: readonly ToFill[] | undefined,
  path: readonly string[],
): ToFill | undefined =>
  toFill?.find((t) => t.path.length === path.length && t.path.every((k, i) => k === path[i]));

/** A field of a draft with its word beside it: To fill in, or A guess with Keep. */
export const FillMark = ({
  fill,
  label,
  save,
  children,
}: {
  readonly fill: ToFill | undefined;
  readonly label: string;
  readonly save: EditorProps["save"];
  readonly children?: ReactNode;
}) => {
  if (!fill) return children;
  const guess = "guess" in fill;
  return (
    <div className="fill-field" data-fill={guess ? "guess" : "fill"}>
      <p className="fill-mark">
        <span className="fill-word">{guess ? TO_FILL.guess : TO_FILL.fill}</span>
        {guess ? (
          <button
            type="button"
            className="fill-keep"
            aria-label={TO_FILL.keepOf(label)}
            onClick={() => save([{ path: [...fill.path], value: fill.guess }])}
          >
            {TO_FILL.keep}
          </button>
        ) : null}
      </p>
      {children}
    </div>
  );
};

/** The line at the top of a draft's facts: how many are still to fill in or guessed. */
export const FillLine = ({ toFill }: { readonly toFill: readonly ToFill[] | undefined }) => {
  if (!toFill?.length) return null;
  const guesses = toFill.filter((t) => "guess" in t).length;
  return (
    <p className="fill-line" data-warn>
      {TO_FILL.line(toFill.length - guesses, guesses)}
    </p>
  );
};
