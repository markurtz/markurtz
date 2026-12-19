// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where the gallery puts everything, worked out ahead of drawing: the pictures in groups (by day,
 * by scene, by folder, or one run), each group a heading and rows that keep every picture's shape and fill
 * the width, like the site's album pages. Knowing every tile's place without the page lets the
 * gallery draw only what is on screen, step the keyboard up and down rows, and find the tiles a
 * dragged box covers.
 *
 * @module
 */

import type { Picture } from "../../api.ts";
import { folderName, folderOf } from "../../filters/attention.ts";
import { dayText } from "../../model.ts";
import type { Grouping } from "../../store/store.ts";

/** A run of pictures under one heading. */
export interface Group {
  readonly key: string;
  /** The heading: a day, or a scene; none when the gallery isn't grouped. */
  readonly title?: string;
  /** The heading's full text, when it is short for it: a folder's path. */
  readonly full?: string | undefined;
  /** Beside a day: its first scene. */
  readonly scene?: string | undefined;
  /** How many more scenes the day has past the first. */
  readonly more?: number | undefined;
  readonly pictures: readonly Picture[];
}

/** A tile's place across its row. */
export interface Cell {
  readonly id: string;
  readonly x: number;
  readonly width: number;
}

/** One line of the gallery, top to bottom: a group's heading, or a row of tiles. */
export type Line =
  | { readonly kind: "head"; readonly group: Group; readonly y: number; readonly height: number }
  | {
      readonly kind: "row";
      readonly group: Group;
      readonly cells: readonly Cell[];
      readonly y: number;
      readonly height: number;
    };

/** A heading's height, in px. */
export const HEAD = 44;

/** The space between tiles and between rows, in px. */
export const GAP = 8;

/** A tag's last part, as headings and counts show it: `Antarctica|Paradise Bay` is Paradise Bay. */
export const leafOf = (tag: string): string => tag.slice(tag.lastIndexOf("|") + 1);

/** The pictures in the gallery's groups, each group in the order its first picture comes. */
export const groupsOf = (pictures: readonly Picture[], grouping: Grouping): Group[] => {
  if (grouping === "none") return pictures.length ? [{ key: "all", pictures }] : [];
  if (grouping === "folder")
    return [...Map.groupBy(pictures, (p) => folderOf(p) ?? "")].map(([folder, here]) => ({
      key: `folder:${folder}`,
      title: folder ? folderName(folder) : "Site only",
      full: folder || undefined,
      pictures: here,
    }));
  if (grouping === "scene")
    return [...Map.groupBy(pictures, (p) => p.facts.scene[0] ?? "")].map(([scene, here]) => ({
      key: `scene:${scene}`,
      title: scene ? leafOf(scene) : "No scene",
      pictures: here,
    }));
  return [...Map.groupBy(pictures, (p) => p.day ?? "")].map(([day, here]) => {
    const scenes = [...new Set(here.flatMap((p) => p.facts.scene))];
    return {
      key: `day:${day}`,
      title: dayText(day),
      scene: scenes[0] === undefined ? undefined : leafOf(scenes[0]),
      more: scenes.length > 1 ? scenes.length - 1 : undefined,
      pictures: here,
    };
  });
};

/**
 * Lays the groups out across a width: each heading, then rows of tiles about `target` tall that
 * keep each picture's shape (`ratio` is its width over its height) and fill the width; a group's
 * last row keeps the target height rather than stretch. A picture too wide for one row at the
 * target height gets a row of its own, as tall as the width lets it be.
 */
export const layoutOf = (
  groups: readonly Group[],
  ratio: (p: Picture) => number,
  width: number,
  target: number,
): { lines: Line[]; height: number } => {
  const lines: Line[] = [];
  let y = 0;
  const row = (group: Group, run: readonly Picture[], height: number): void => {
    let x = 0;
    const cells = run.map((p) => {
      const cell = { id: p.id, x, width: Math.max(1, Math.floor(ratio(p) * height)) };
      x += cell.width + GAP;
      return cell;
    });
    lines.push({ kind: "row", group, cells, y, height: Math.round(height) });
    y += Math.round(height) + GAP;
  };
  for (const group of groups) {
    if (group.title !== undefined) {
      lines.push({ kind: "head", group, y, height: HEAD });
      y += HEAD;
    }
    let run: Picture[] = [];
    let sum = 0;
    for (const p of group.pictures) {
      run.push(p);
      sum += ratio(p);
      const room = width - GAP * (run.length - 1);
      if (sum * target >= room) {
        row(group, run, room / sum);
        run = [];
        sum = 0;
      }
    }
    if (run.length) row(group, run, target);
  }
  return { lines, height: Math.max(0, y - GAP) };
};

/** The ids in the order the gallery shows them, row by row. */
export const orderOf = (lines: readonly Line[]): string[] =>
  lines.flatMap((l) => (l.kind === "row" ? l.cells.map((c) => c.id) : []));

/** The line a picture's tile is on; -1 for none. */
export const lineOf = (lines: readonly Line[], id: string): number =>
  lines.findIndex((l) => l.kind === "row" && l.cells.some((c) => c.id === id));

/** The keys that move the keyboard's place. */
export type Arrow = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Where an arrow key moves from a picture: left and right in the order shown, up and down to the
 * row above or below (over headings), to the tile nearest straight above or below. Off either end
 * it stays. With nothing to move from, the first picture.
 */
export const stepOf = (
  lines: readonly Line[],
  from: string | undefined,
  arrow: Arrow,
): string | undefined => {
  const order = orderOf(lines);
  const at = from === undefined ? -1 : order.indexOf(from);
  if (at === -1) return order[0];
  if (arrow === "ArrowLeft") return order[Math.max(0, at - 1)];
  if (arrow === "ArrowRight") return order[Math.min(order.length - 1, at + 1)];
  const here = lineOf(lines, from as string);
  const line = lines[here] as Extract<Line, { kind: "row" }>;
  const cell = line.cells.find((c) => c.id === from) as Cell;
  const middle = cell.x + cell.width / 2;
  const by = arrow === "ArrowUp" ? -1 : 1;
  for (let i = here + by; i >= 0 && i < lines.length; i += by) {
    const next = lines[i] as Line;
    if (next.kind === "row")
      return next.cells.reduce((best, c) =>
        Math.abs(c.x + c.width / 2 - middle) < Math.abs(best.x + best.width / 2 - middle)
          ? c
          : best,
      ).id;
  }
  return from;
};

/** A box on the gallery, from where a drag began to where it is. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The ids of the tiles a box touches. */
export const hitsOf = (lines: readonly Line[], box: Box): string[] =>
  lines.flatMap((l) =>
    l.kind === "row" && l.y < box.bottom && l.y + l.height > box.top
      ? l.cells.filter((c) => c.x < box.right && c.x + c.width > box.left).map((c) => c.id)
      : [],
  );
