// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A Lab project's guide: how to make it, step by step, in its folder's `guide.cook`. It is written
 * in Cooklang like a recipe and read by the same parser: materials marked with `@`, tools with `#`
 * (each one a name on Toolkit's page), waits with `~` and parts with `=`. A step's photo is picked in
 * the project's `page.yaml`, under `steps`, by the step's number. A mistake in any of it stops the
 * build and names the file.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { itemPath, type MediaRecord } from "@markurtz/media-contract/records";
import { gearKey } from "@markurtz/media-contract/gear";
import { ContentError } from "./load.ts";
import { readSteps, unitIssues, type RecipeIngredient, type RecipeSection } from "./recipes.ts";
import type { Gear } from "../toolkit.ts";

/** A project's guide file, in its folder. */
export const GUIDE_NAME = "guide.cook";

/** One project's guide, ready for its page. */
export interface Guide {
  /** What it takes, each `@` item once, in the order the steps first name it. */
  readonly materials: readonly RecipeIngredient[];
  /** Its parts and steps; the steps number through the whole guide. */
  readonly sections: readonly RecipeSection[];
  /** The tools it names, each once, by their names on Toolkit's page. */
  readonly tools: readonly string[];
  readonly notes: readonly string[];
  /** Each step's photo, by the step's number: the item's number in the project's media record. */
  readonly photos: Readonly<Record<number, number>>;
}

/** How many steps a guide has. */
export const stepCount = (g: Pick<Guide, "sections">): number =>
  g.sections.reduce((n, s) => n + s.steps.length, 0);

/**
 * Whether a guide has enough to show: at least one material and one step. A guide with neither is
 * only notes, and its page shows no Guide tab.
 */
export const hasGuide = (g: Guide | undefined): g is Guide =>
  g !== undefined && g.materials.length > 0 && stepCount(g) > 0;

/**
 * One project's guide, read and checked against Toolkit and its media record.
 *
 * @param folder The project's folder, for messages.
 * @param text The guide file's text.
 * @param photos The page's `steps`: each step's photo, by step number.
 * @param gear Toolkit's gear, which every tool must name.
 * @param record The project's media record, which every step photo must be in; none has no items.
 * @throws {ContentError} Naming `guide.cook` or `page.yaml` and each problem.
 */
export const readGuide = (
  folder: string,
  text: string,
  photos: Readonly<Record<string, number>> | undefined,
  gear: ReadonlyMap<string, Gear>,
  record: MediaRecord | undefined,
): Guide => {
  const file = `${folder}/${GUIDE_NAME}`;
  if (/^---\r?\n/.test(text))
    throw new ContentError(file, ["a guide has no facts at the top; start with its steps"]);
  const { ingredients, sections, tools, notes, links } = readSteps(text);
  const issues = [
    ...links.map((l) => `${l.name}: a guide's materials can't link a recipe`),
    ...unitIssues(ingredients),
    ...tools
      .filter((n) => !gear.has(gearKey(n)))
      .map(
        (n) => `#${n}: "${n}" isn't in Toolkit; use its name there (src/content/toolkit/page.yaml)`,
      ),
  ];
  const guide: Guide = { materials: ingredients, sections, tools, notes, photos: {} };
  const steps = stepCount(guide);
  if (steps === 0) issues.push("the guide has no steps");
  if (issues.length > 0) throw new ContentError(file, issues);
  // A step's photo must be one the page shows: a photo in the record, not a draft.
  const shown = new Set(
    (record?.files ?? []).filter((f) => f.kind === "image" && !f.draft).map((f) => f.n),
  );
  const wrong: string[] = [];
  for (const [n, item] of Object.entries(photos ?? {})) {
    if (Number(n) > steps) wrong.push(`steps.${n}: the guide has no step ${n}`);
    if (!shown.has(item)) wrong.push(`steps.${n}: item ${item} isn't a shown photo in media.yaml`);
  }
  if (wrong.length > 0) throw new ContentError(`${folder}/page.yaml`, wrong);
  return {
    ...guide,
    photos: Object.fromEntries(Object.entries(photos ?? {}).map(([n, item]) => [Number(n), item])),
  };
};

/**
 * The guides of the projects that have one, by slug. A project whose page picks step photos but
 * has no guide file stops the build. A draft project shows no page, so its guide isn't read: its
 * step photos may name a draft record's files.
 *
 * @param dir The projects' folder.
 * @param projects Each project's slug and its page's `steps`.
 * @param gear Toolkit's gear.
 * @param records Every live media record, by page path.
 * @param drafts The page paths of drafts, which no page shows.
 */
export const readGuides = (
  dir: string,
  projects: readonly {
    readonly slug: string;
    readonly steps?: Readonly<Record<string, number>> | undefined;
  }[],
  gear: ReadonlyMap<string, Gear>,
  records: ReadonlyMap<string, MediaRecord>,
  drafts: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, Guide> =>
  new Map(
    projects.flatMap((p) => {
      if (drafts.has(itemPath("project", p.slug))) return [];
      const folder = join(dir, p.slug);
      const file = join(folder, GUIDE_NAME);
      if (!existsSync(file)) {
        if (p.steps && Object.keys(p.steps).length > 0)
          throw new ContentError(`${folder}/page.yaml`, [
            `steps: there's no ${GUIDE_NAME} for these step photos`,
          ]);
        return [];
      }
      const record = records.get(itemPath("project", p.slug));
      return [[p.slug, readGuide(folder, readFileSync(file, "utf8"), p.steps, gear, record)]];
    }),
  );
