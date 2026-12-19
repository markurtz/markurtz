// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The unsaved edits and suggestions of the pictures selected, one row an edit: what it changes,
 * the value before (struck through) and after, and the pictures it touches among those selected.
 * Undoing a row takes those pictures out of its edit; the edit stays for any others.
 *
 * @module
 */

import type { Change, Collected, FactValue, Picture } from "../api.ts";
import {
  factName,
  isReady,
  splitTag,
  targets,
  textOf,
  valueOf,
  valueWords,
} from "../changes/model.ts";
import { refersTo } from "../store/media.ts";

/** The facts a place sets together, finest first, and the time's. */
const PLACE = ["town", "state", "country", "countryCode", "lat", "lon"];
const TIME = ["taken", "zone"];

/** One edit's row. */
export interface EditRow {
  readonly change: Change;
  /** What it changes: Place, Time, a fact's name, or a tag group's. */
  readonly name: string;
  /** The value before, as the files have it: "Not set" for none, "Mixed" where they differ. */
  readonly was: string;
  /** The value after. */
  readonly now: string;
  /** The pictures selected that it touches. */
  readonly pictures: readonly Picture[];
  /** A suggestion not yet accepted. */
  readonly waiting: boolean;
}

/** The words for a place or time as a row shows it: its parts that are set, in order. */
const joined = (facts: readonly string[], value: (fact: string) => FactValue): string =>
  facts
    .filter((f) => f !== "countryCode" && !(f === "lat" || f === "lon"))
    .map((f) => valueWords(f, textOf(value(f))))
    .filter(Boolean)
    .join(", ") ||
  // A place set only as a point reads as the point.
  facts
    .filter((f) => f === "lat" || f === "lon")
    .map((f) => textOf(value(f)))
    .filter(Boolean)
    .join(", ");

/** What an edit changes, and how to read its values. */
const shapeOf = (c: Change): { name: string; facts: string[] } => {
  const set = Object.keys(c.set);
  if (set.some((f) => PLACE.includes(f))) return { name: "Place", facts: PLACE };
  if (set.some((f) => TIME.includes(f))) return { name: "Time", facts: TIME };
  if (set.length) return { name: set.map(factName).join(", "), facts: set };
  const [group] = splitTag((c.add[0] ?? c.remove[0]) as string);
  return { name: group === "keywords" ? "Keywords" : factName(group), facts: [] };
};

/** One text for several, or Mixed where they differ. */
const oneOf = (texts: readonly string[]): string =>
  new Set(texts).size > 1 ? "Mixed" : (texts[0] ?? "");

/** A row for one edit and the pictures it touches. */
const rowOf = (
  change: Change,
  pictures: readonly Picture[],
  verdicts: Collected["verdicts"],
): EditRow => {
  const { name, facts } = shapeOf(change);
  const waiting = !isReady(change, verdicts);
  if (!facts.length) {
    const [, path] = splitTag((change.add[0] ?? change.remove[0]) as string);
    const tag = path.replaceAll("|", " › ");
    return {
      change,
      name,
      was: "",
      now: change.add.length ? `Add ${tag}` : `Remove ${tag}`,
      pictures,
      waiting,
    };
  }
  // What the files have: the value the edit was made against, else the picture's now.
  const was = pictures.map((p) => {
    const t = change.targets.find((x) => refersTo(x.ref, p));
    return joined(facts, (f) => (t && f in t.was ? t.was[f] : valueOf(p.facts, f))) || "Not set";
  });
  return {
    change,
    name,
    was: oneOf(was),
    now: joined(facts, (f) => (f in change.set ? change.set[f] : undefined)) || "Cleared",
    pictures,
    waiting,
  };
};

/** The rows for the pictures selected: each edit that touches one of them, newest last. */
export const editRowsOf = (
  changes: readonly Change[],
  pictures: readonly Picture[],
  verdicts: Collected["verdicts"],
): EditRow[] =>
  changes.flatMap((c) => {
    const own = pictures.filter((p) => targets(c, p));
    return own.length ? [rowOf(c, own, verdicts)] : [];
  });

/** An edit without some pictures: none when it would touch nothing. */
export const without = (change: Change, pictures: readonly Picture[]): Change | undefined => {
  const left = change.targets.filter((t) => !pictures.some((p) => refersTo(t.ref, p)));
  return left.length ? { ...change, targets: left } : undefined;
};
