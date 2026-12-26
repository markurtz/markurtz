// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Which pages name gear from Toolkit, and what: the projects and recipes that list it, and the
 * albums whose cameras and lenses it holds. Each such page shows a "From my toolkit" card, and
 * Toolkit marks the gear when it's opened from one.
 *
 * @module
 */

import { content, guideOf, labProjects, recipes, workPath } from "./content";
import { gearKey } from "@markurtz/media-contract/gear";
import { albumGearNames, gearFor, gearIndex, type Gear } from "./toolkit";
import { entryPath } from "./entries";

/** One page that uses gear from Toolkit. */
export interface GearUse {
  /** The page's path, such as `lab/projects/kitchen-table/`; Toolkit's link names it. */
  readonly path: string;
  readonly title: string;
  readonly gear: readonly Gear[];
}

/** Toolkit's gear, by name. */
const GEAR = gearIndex(content.toolkit);

/** The pictures the pages show, by key, with what took them. */
const PHOTOS = new Map(content.media.images.map((m) => [m.key, m]));

/** Every page that uses gear from Toolkit: projects, then recipes, then albums. */
export const gearUses: readonly GearUse[] = [
  // A project's gear, and the tools its guide names.
  ...labProjects().map((w) => ({
    path: entryPath.project(w.slug),
    title: w.title,
    gear: gearFor(GEAR, [...w.gear, ...(guideOf(w.slug)?.tools ?? [])]),
  })),
  ...recipes.map((r) => ({
    path: entryPath.recipe(r.slug),
    title: r.title,
    gear: gearFor(GEAR, r.gear),
  })),
  ...content.studio.map((s) => ({
    path: workPath(s),
    title: s.title,
    gear: gearFor(GEAR, [
      ...albumGearNames(
        s,
        s.photos.flatMap((k) => PHOTOS.get(k) ?? []),
      ),
      s.editor,
      // A photo edited in other software than the album's editor links there too.
      ...s.photos.flatMap((k) => PHOTOS.get(k)?.software ?? []),
    ]),
  })),
].filter((u) => u.gear.length > 0);

/**
 * The gear a page uses, if it uses any.
 *
 * @param path The page's path, such as `lab/recipes/chili/`.
 * @returns Its use, or undefined.
 */
export const gearUse = (path: string): GearUse | undefined => gearUses.find((u) => u.path === path);

/**
 * The gear Toolkit lists under a name, as a photo records it.
 *
 * @param name A camera's or lens's name, such as `Canon EOS R5m2`.
 * @returns The gear, or undefined when Toolkit doesn't list it.
 */
export const gearNamed = (name: string): Gear | undefined => GEAR.get(gearKey(name));
