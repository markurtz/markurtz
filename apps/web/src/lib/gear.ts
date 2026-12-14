// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Which pages name gear from Toolkit, and what: the projects and recipes that list it, and the
 * albums whose cameras and lenses it holds. Each such page shows a "From my toolkit" card, and
 * Toolkit marks the gear when it's opened from one.
 *
 * @module
 */

import { content, recipes, workPath } from "./content";
import { albumGearNames, gearFor, gearIndex, type Gear } from "./toolkit";

/** One page that uses gear from Toolkit. */
export interface GearUse {
  /** The page's path, such as `lab/projects/kitchen-table/`; Toolkit's link names it. */
  readonly path: string;
  readonly title: string;
  readonly gear: readonly Gear[];
}

/** Toolkit's gear, by name. */
const GEAR = gearIndex(content.toolkit);

/** The keys of the photos media.yaml has, with what took them. */
const PHOTOS = new Map(content.media.images.map((m) => [m.key, m]));

/** Every page that uses gear from Toolkit: projects, then recipes, then albums. */
export const gearUses: readonly GearUse[] = [
  ...content.projects
    .filter((w) => w.sub === w.views[0])
    .map((w) => ({
      path: `lab/projects/${w.slug}/`,
      title: w.title,
      gear: gearFor(GEAR, w.gear),
    })),
  ...recipes.map((r) => ({
    path: `lab/recipes/${r.slug}/`,
    title: r.title,
    gear: gearFor(GEAR, r.gear),
  })),
  ...content.studio.map((s) => ({
    path: workPath(s),
    title: s.title,
    gear: gearFor(
      GEAR,
      albumGearNames(
        s,
        s.photos.flatMap((k) => PHOTOS.get(k) ?? []),
      ),
    ),
  })),
].filter((u) => u.gear.length > 0);

/**
 * The gear a page uses, if it uses any.
 *
 * @param path The page's path, such as `lab/recipes/chili/`.
 * @returns Its use, or undefined.
 */
export const gearUse = (path: string): GearUse | undefined => gearUses.find((u) => u.path === path);
