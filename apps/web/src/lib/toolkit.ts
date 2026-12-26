// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Toolkit's page, from src/content/toolkit/page.yaml: which cards show, and in what order their groups
 * come.
 *
 * @module
 */

import { gearId, gearKey } from "@markurtz/media-contract/gear";

export { gearId, gearKey };
import type { Toolkit } from "./content/schema";

type Section = Toolkit["sections"][number];

/**
 * The sections and cards the page shows. A hidden card, or one with nothing in it, stays off the
 * page and the others share the row; a section left with no cards goes too. Past gear is always
 * its card's last group.
 *
 * @param toolkit The toolkit file.
 * @returns The sections to show.
 */
export const toolkitSections = (toolkit: Toolkit): Section[] =>
  toolkit.sections
    .map((s) =>
      Object.assign({}, s, {
        cards: s.cards
          .filter((c) => !c.hidden && c.groups.length > 0)
          .map((c) =>
            Object.assign({}, c, {
              groups: [...c.groups.filter((g) => !g.past), ...c.groups.filter((g) => g.past)],
            }),
          ),
      }),
    )
    .filter((s) => s.cards.length > 0);

/**
 * One piece of gear on Toolkit's page: its name there, the card that lists it, its address on the
 * page, and whether it's past gear.
 */
export interface Gear {
  readonly name: string;
  readonly card: string;
  readonly id: string;
  readonly past: boolean;
}

/**
 * Every piece of gear on Toolkit's page, by its name as it's matched (gearKey), in the page's
 * order. An item's `exif` names, such as a phone's own name for itself, find it too.
 *
 * @param toolkit The toolkit file.
 * @returns The gear, by name.
 */
export const gearIndex = (toolkit: Toolkit): ReadonlyMap<string, Gear> =>
  new Map(
    toolkitSections(toolkit).flatMap((s) =>
      s.cards.flatMap((c) =>
        c.groups.flatMap((g) =>
          g.items.flatMap((it): [string, Gear][] => {
            const gear = {
              name: it.name,
              card: c.id,
              id: gearId(c.id, it.name),
              past: g.past === true,
            };
            return [it.name, ...(it.exif ?? [])].map((n) => [gearKey(n), gear]);
          }),
        ),
      ),
    ),
  );

/**
 * The gear that names match, in Toolkit's order, each once. A name Toolkit doesn't have is left out.
 *
 * @param index The gear, from gearIndex.
 * @param names Names as a project, recipe or album gives them.
 * @returns The gear.
 */
export const gearFor = (index: ReadonlyMap<string, Gear>, names: readonly string[]): Gear[] => {
  const wanted = new Set(names.map(gearKey));
  return [...new Set([...index].filter(([k]) => wanted.has(k)).map(([, g]) => g))];
};

/**
 * What's wrong with a file's list of gear: each name Toolkit's page doesn't show.
 *
 * @param index The gear, from gearIndex.
 * @param names The names the file gives.
 * @returns One message for each unknown name.
 */
export const gearIssues = (index: ReadonlyMap<string, Gear>, names: readonly string[]): string[] =>
  names
    .filter((n) => !index.has(gearKey(n)))
    .map(
      (n) => `gear: "${n}" isn't in Toolkit; use its name there (src/content/toolkit/page.yaml)`,
    );

/** Splits a list written as text ("a, b and c") into its entries, trimmed, with no empty ones. */
export const splitList = (text: string): string[] =>
  text
    .split(/,\s*|\s+and\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** The name a page goes by in a link to Toolkit, and on Toolkit's marks: its path without the last slash. */
export const toolkitKey = (path: string): string => path.replace(/\/$/, "");

/**
 * The Toolkit link for a piece of gear a page used: Toolkit opens at it, with every piece that
 * page used marked.
 */
export const toolkitHref = (
  ctx: { href(path: string): string },
  path: string,
  id: string,
): string => ctx.href(`toolkit/?for=${toolkitKey(path)}#${id}`);

/**
 * An album's gear: the cameras and lenses its facts and its photos name. Facts such as "Canon EOS R8
 * and EOS 5D Mark II" are split at commas and "and"; anything Toolkit doesn't list, such as a
 * phone, simply finds no match.
 *
 * @param album The album's camera and lenses facts.
 * @param photos Its photos' camera and lens, from their EXIF.
 * @returns The names, as given.
 */
export const albumGearNames = (
  album: { readonly camera: string; readonly lenses?: string | undefined },
  photos: readonly { readonly camera?: string | undefined; readonly lens?: string | undefined }[],
): string[] =>
  [
    album.camera,
    album.lenses ?? "",
    ...photos.flatMap((p) => [p.camera ?? "", p.lens ?? ""]),
  ].flatMap(splitList);
