// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a picture's marks say: where it is, whether the album takes it, what the next Sync does
 * with it and the kind of change, whether an unsaved edit or a suggestion waits for it, how many
 * things it is missing or has wrong, and all of it in words for the hover tip and screen readers,
 * such as "Blocked (New): no alt text · Missing: alt text, place · Unsaved edits".
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { type FilterContext, type Issue, issuesOf } from "../filters/attention.ts";
import {
  type Kind,
  KIND_WORDS,
  type Location,
  LOCATION_WORDS,
  locationOf,
  type Selection,
  SELECTION_WORDS,
  selectionOf,
  type Sync,
  syncOf,
  kindOf,
} from "../filters/states.ts";

export { type Touched, touchedOf } from "../filters/attention.ts";

/** A picture's marks, as a tile, a row of the table or the film strip shows them. */
export interface Marks {
  readonly location: Location;
  /** None while the album couldn't be checked, or for files the check gave no answer for. */
  readonly selection: Selection | undefined;
  readonly sync: Sync | undefined;
  /** The kind of change, for a picture that is pending or blocked. */
  readonly kind: Kind | undefined;
  /** Why a blocked picture is held back, as its standing says. */
  readonly why: readonly string[];
  readonly changed: boolean;
  readonly suggestion: boolean;
  readonly siteEdit: boolean;
  readonly issues: readonly Issue[];
}

/** A picture's marks with the album open. */
export const marksOf = (p: Picture, context: FilterContext): Marks => {
  const touched = context.touched?.get(p.id);
  return {
    location: locationOf(p),
    selection: selectionOf(p, context.album, context.checked),
    sync: syncOf(p, context.album, context.checked),
    kind: context.checked === false ? undefined : kindOf(p, context.album),
    why: p.stack?.standings.find((s) => s.to === context.album)?.why ?? [],
    changed: touched?.changed === true,
    suggestion: touched?.suggestion === true,
    siteEdit: touched?.siteEdit === true,
    issues: issuesOf(p, context),
  };
};

/**
 * What the next Sync does, as the badge says it: the kind of change for a pending picture, and for
 * a blocked one the change it holds and why, such as "Blocked (New): no alt text"; none when up to
 * date.
 */
export const syncWords = (marks: Pick<Marks, "sync" | "kind" | "why">): string | undefined => {
  const kind = marks.kind ? KIND_WORDS[marks.kind].name : undefined;
  if (marks.sync === "pending") return kind;
  if (marks.sync !== "blocked") return undefined;
  const held = kind ? `Blocked (${kind})` : "Blocked";
  return marks.why.length ? `${held}: ${marks.why.join(", ")}` : held;
};

/** A list in words, its first letter kept: "alt text, place". */
const listOf = (names: readonly string[]): string => names.map((n) => n.toLowerCase()).join(", ");

/** What a picture misses, has wrong, and what waits for it, one part each. */
export const waitingWords = (marks: Marks): string[] => {
  const missing = marks.issues.filter((i) => i.kind === "missing").map((i) => i.name);
  const problems = marks.issues.filter((i) => i.kind === "problem").map((i) => i.name);
  return [
    ...(missing.length ? [`Missing: ${listOf(missing)}`] : []),
    ...problems,
    ...(marks.changed ? ["Unsaved edits"] : []),
    ...(marks.suggestion ? ["Suggestion to review"] : []),
    ...(marks.siteEdit ? ["Site edits not in files"] : []),
  ];
};

/**
 * What a picture's marks say, one part each, leaving out what is plain: Site only, Skipped or
 * Excluded, the next Sync's change, then what it misses and what waits for it.
 */
export const marksWords = (marks: Marks): string[] => {
  const sync = syncWords(marks);
  return [
    ...(marks.location === "site" ? [LOCATION_WORDS.site.name] : []),
    ...(marks.selection && marks.selection !== "included"
      ? [SELECTION_WORDS[marks.selection].name]
      : []),
    ...(sync ? [sync] : []),
    ...waitingWords(marks),
  ];
};
