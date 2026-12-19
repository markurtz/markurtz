// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What needs attention in some pictures, one kind a row: what each kind is called, a line on what
 * it means, the pictures it affects, and the editor that fixes it. The right column shows the rows
 * for the pictures selected, or for the album's when none are, and the fix opens that editor with
 * the pictures it affects selected.
 *
 * @module
 */

import { isPet, RELEASED } from "@markurtz/media-contract/tags";
import type { AlbumId, Change, FactValue, Picture } from "../api.ts";
import { applied } from "../changes/model.ts";
import { label } from "../model.ts";
import { kindOf, syncOf } from "../filters/states.ts";

/** The editor a kind's fix opens: a fact's box, or the place or time editor. */
export type Fix = "alt" | "release" | "place" | "time";

/** One kind of thing that needs attention. */
export interface Kind {
  readonly id: string;
  /** Its name, as its row reads: "Missing alt text". */
  readonly name: string;
  /** What it means, in one line. */
  readonly help: string;
  /** The editor that fixes it, with its button's name; none when no editor here can. */
  readonly fix?: { readonly to: Fix; readonly name: string };
  /** Whether a picture has it. */
  readonly test: (p: Picture, album: AlbumId | undefined) => boolean;
}

/** Whether a picture is a photo or a film, which need alt text and releases. */
export const isShown = (p: Picture): boolean => {
  const kind = p.stack?.files[0]?.kind ?? p.cloud?.kind;
  return (kind === "image" || kind === "video") && p.mark !== "leaving";
};

/** The people a picture names that no release covers. */
export const unreleased = (p: Picture): string[] =>
  p.facts.release && RELEASED.has(p.facts.release) ? [] : p.facts.who.filter((w) => !isPet(w));

/** Why a picture is blocked from an album, as its files' standing says. */
export const blockedWhy = (p: Picture, album: AlbumId | undefined): readonly string[] =>
  p.stack?.standings.find((s) => s.to === album)?.why ?? [];

/**
 * Every kind, in the order the rows show: what is missing first, each with its fix, then what
 * the files say, then Blocked, which the fixes above it usually clear.
 */
export const KINDS: readonly Kind[] = [
  {
    id: "alt",
    name: "Missing alt text",
    help: "The words a screen reader says for the picture. Needed to go on the site.",
    fix: { to: "alt", name: "Write" },
    test: (p) => isShown(p) && !p.facts.alt,
  },
  {
    id: "place",
    name: "Missing place",
    help: "No point on the map. Set a town or drop it on the map.",
    fix: { to: "place", name: "Set place" },
    test: (p) => p.facts.lat === undefined || p.facts.lon === undefined,
  },
  {
    id: "zone",
    name: "Missing time zone",
    help: "Its time can't be placed in the day without one.",
    fix: { to: "time", name: "Set zone" },
    test: (p) => !p.facts.zone,
  },
  {
    id: "taken",
    name: "Missing capture time",
    help: "No time it was taken, so it can't be put in order.",
    fix: { to: "time", name: "Set time" },
    test: (p) => !p.facts.taken,
  },
  {
    id: "release",
    name: "Missing release",
    help: "Names people that no model release covers.",
    fix: { to: "release", name: "Set release" },
    test: (p) => isShown(p) && unreleased(p).length > 0,
  },
  {
    id: "disagree",
    name: "Files that disagree",
    help: "The RAW's Lightroom sidecar and the export say different things.",
    test: (p) => (p.stack?.disagree?.length ?? 0) > 0,
  },
  {
    id: "alone",
    name: "Missing original or export",
    help: "A RAW with no export to send, or an export with no RAW beside it.",
    test: (p) => p.stack?.alone !== undefined,
  },
  {
    id: "blocked-new",
    name: "Blocked: New",
    help: "Not on the site yet, and can't go at the next Sync until what it is missing is filled.",
    test: (p, album) => syncOf(p, album) === "blocked" && kindOf(p, album) === "new",
  },
  {
    id: "blocked-edited",
    name: "Blocked: Edited",
    help: "Its changes can't go to the site at the next Sync until what it is missing is filled.",
    test: (p, album) => syncOf(p, album) === "blocked" && kindOf(p, album) === "edited",
  },
];

/** A kind with the pictures it affects. */
export interface Row {
  readonly kind: Omit<Kind, "test">;
  /** The pictures it affects, by id. */
  readonly ids: readonly string[];
  /** More on the pictures, for one picture: what it lacks, or what its files differ on. */
  readonly detail?: string;
}

/** What one picture's row says beyond its name. */
const detailOf = (kind: Kind, p: Picture, album: AlbumId | undefined): string | undefined => {
  if (kind.id.startsWith("blocked")) return blockedWhy(p, album).join(", ") || undefined;
  if (kind.id === "disagree") return (p.stack?.disagree ?? []).map(label).join(", ");
  if (kind.id === "alone") return label(p.stack?.alone as string);
  if (kind.id === "release") return unreleased(p).join(", ");
  return undefined;
};

/** The rows for some pictures, in the kinds' order; kinds none of them have are left out. */
export const rowsOf = (pictures: readonly Picture[], album: AlbumId | undefined): Row[] =>
  KINDS.flatMap((kind) => {
    const hit = pictures.filter((p) => kind.test(p, album));
    if (!hit.length) return [];
    const detail = hit.length === 1 ? detailOf(kind, hit[0] as Picture, album) : undefined;
    return [{ kind, ids: hit.map((p) => p.id), ...(detail ? { detail } : {}) }];
  });

/**
 * Pictures as their unsaved edits leave them, so a fact filled in here no longer counts as
 * missing; pictures no edit touches are returned as they are.
 */
export const asEdited = (pictures: readonly Picture[], changes: readonly Change[]): Picture[] =>
  pictures.map((p) => {
    const { values } = applied(p, changes);
    if (!Object.keys(values).length) return p;
    return { ...p, facts: { ...p.facts, ...(values as Record<string, FactValue>) } } as Picture;
  });
