// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The workspace's three stages, as sums that draw nothing. Each stage shows only what it can
 * change:
 *
 * - Choose decides what goes up: every picture of the attached folders and the site, with its
 *   stars, camera, day, tags and where it lives, filtered and sorted to help pick. Only a tick
 *   changes here.
 * - Fill in shows the ticked pictures alone, filtered by what they need: words, tags, places and
 *   times change here.
 * - Check changes nothing: what goes up, what is blocked and why, what leaves the site, and the
 *   edits waiting for the originals.
 *
 * Each stage's count is the work left in it: Choose, the pictures ticked; Fill in, those that need
 * you; Check, those that go up.
 *
 * @module
 */

import type { Picture } from "../../../app/albums/types.ts";
import { nameOf } from "./model.ts";
import {
  cameraOf,
  type Guesses,
  guessed,
  keywordsOf,
  type PictureState,
  placeOf,
  tagsOf,
  wordsOf,
} from "./shape.ts";

/** The workspace's stages, in turn. */
export type Stage = "choose" | "fill" | "check";

export const STAGES: readonly Stage[] = ["choose", "fill", "check"];

/** A stage as the workspace kept it before Check was named: Publish. */
export const stageOf = (kept: string | undefined): Stage =>
  kept === "fill" ? "fill" : kept === "check" || kept === "publish" ? "check" : "choose";

/** Which pictures Choose shows by their tick. */
export type PickShown = "all" | "ticked" | "unticked";

/** How Choose sorts: by day, in day groups, or by rating, best first, all together. */
export type ChooseSort = "day" | "rating";

/** Choose's bar: its view, its sort, and the filters that help pick. */
export interface ChooseBar {
  readonly view: "grid" | "list";
  readonly sort: ChooseSort;
  readonly pick: PickShown;
  /** Stars and up; 0 for pictures with no stars. */
  readonly stars?: number;
  /** A What or Scene tag, as stored: `what|Penguins`. */
  readonly tag?: string;
  /** A Who tag, as stored: `who|Family|Ana`. */
  readonly person?: string;
  readonly camera?: string;
  /** The folder a picture's file is in. */
  readonly folder?: string;
  readonly search?: string;
}

/** Choose as a page's pictures first show: every picture, in the grid, by day. */
export const FIRST_CHOOSE: ChooseBar = { view: "grid", sort: "day", pick: "all" };

/** Which ticked pictures Fill in shows, by what they need. */
export type FillShown = "needs" | "guesses" | "done" | "all";

/** A picture's file's folder, as the folder filter names it. */
export const folderOf = (p: Picture): string | undefined => {
  const file = p.stack?.files[0]?.file;
  // A file with no folder in its path is in none, not in a folder named by its own start.
  return file?.includes("/") ? file.slice(0, file.lastIndexOf("/")) || "/" : undefined;
};

/** A picture with its state, as every view takes it. */
export interface Staged {
  readonly picture: Picture;
  readonly state: PictureState;
}

/** Whether a picture matches a search: its name, words, place (a guessed one too), tags, camera. */
export const matches = (p: Picture, search: string | undefined, guesses?: Guesses): boolean => {
  const q = search?.trim().toLowerCase();
  if (!q) return true;
  const g = guesses?.get(p.id);
  return [
    nameOf(p),
    wordsOf(p),
    p.facts.caption,
    placeOf(p),
    g?.place?.text,
    // A tag's whole path: "animals" finds What › Animals › Penguin.
    ...tagsOf(p).map((t) => t.tag.replaceAll("|", " ")),
    ...keywordsOf(p),
    cameraOf(p),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase()
    .includes(q);
};

/** Whether a picture passes Choose's filters. */
export const passesChoose = (x: Staged, bar: ChooseBar): boolean => {
  const p = x.picture;
  if (bar.pick === "ticked" && !x.state.on) return false;
  if (bar.pick === "unticked" && x.state.on) return false;
  if (bar.stars !== undefined) {
    const stars = p.facts.rating ?? 0;
    if (bar.stars === 0 ? stars > 0 : stars < bar.stars) return false;
  }
  if (bar.tag && !hasTag(p, bar.tag)) return false;
  if (bar.person && !hasTag(p, bar.person)) return false;
  if (bar.camera && cameraOf(p) !== bar.camera) return false;
  if (bar.folder && folderOf(p) !== bar.folder) return false;
  return matches(p, bar.search);
};

/** Whether a picture has a tag, as stored: `what|Penguins`. */
const hasTag = (p: Picture, tag: string): boolean => {
  const [group = "", ...rest] = tag.split("|");
  const tags = (p.facts as unknown as Record<string, readonly string[] | undefined>)[group] ?? [];
  return tags.includes(rest.join("|"));
};

/** Whether Choose's bar narrows the pictures at all. */
export const chooseFiltered = (bar: ChooseBar): boolean =>
  bar.pick !== "all" ||
  bar.stars !== undefined ||
  Boolean(bar.tag || bar.person || bar.camera || bar.folder || bar.search);

/** What a ticked picture asks of you in Fill in. */
export const fillKind = (x: Staged, guesses: Guesses): Exclude<FillShown, "all"> =>
  x.state.needs.length || x.state.sync === "blocked"
    ? "needs"
    : guessed(guesses, x.picture)
      ? "guesses"
      : "done";

/** The pictures Fill in has: the ticked ones. */
export const ticked = <T extends Staged>(items: readonly T[]): T[] =>
  items.filter((x) => x.state.on);

/** Whether a picture goes up at the next Publish: new or changed, and nothing holds it back. */
export const goesUp = (x: Staged): boolean =>
  x.state.on && (x.state.sync === "new" || x.state.sync === "changed");

/** Each stage's count: the work left in it. */
export interface StageCounts {
  /** Choose: the pictures ticked, of all. */
  readonly ticked: number;
  readonly all: number;
  /** Fill in: the ticked pictures that need you, and those with a best guess to check. */
  readonly needs: number;
  readonly guesses: number;
  readonly done: number;
  /** Check: the pictures that go up, those blocked, and those that leave the site. */
  readonly up: number;
  readonly blocked: number;
  readonly leaving: number;
}

/** The counts every stage and filter shows, from one pass over the pictures. */
export const countsOf = (items: readonly Staged[], guesses: Guesses): StageCounts => {
  let on = 0;
  let needs = 0;
  let guessesN = 0;
  let done = 0;
  let up = 0;
  let blocked = 0;
  let leaving = 0;
  for (const x of items) {
    if (x.state.leaving) leaving += 1;
    if (!x.state.on) continue;
    on += 1;
    const kind = fillKind(x, guesses);
    if (kind === "needs") needs += 1;
    else if (kind === "guesses") guessesN += 1;
    else done += 1;
    if (x.state.sync === "blocked") blocked += 1;
    else if (goesUp(x)) up += 1;
  }
  return {
    ticked: on,
    all: items.length,
    needs,
    guesses: guessesN,
    done,
    up,
    blocked,
    leaving,
  };
};

/** Whether a stage's work is done, for its mark in the stage bar. */
export const stageDone = (stage: Stage, c: StageCounts): boolean =>
  stage === "choose" ? c.ticked > 0 : stage === "fill" ? c.ticked > 0 && c.needs === 0 : false;
