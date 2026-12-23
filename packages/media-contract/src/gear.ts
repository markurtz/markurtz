// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Cameras and lenses by name, as Toolkit lists them and as photos record them. A camera writes its
 * own short name into each photo ("Canon EOS R5m2" for the EOS R5 Mark II), so the media tools
 * and the site turn both sides into one key before they compare them.
 *
 * @module
 */

const MARKS = ["", "", "II", "III", "IV", "V"];

/**
 * A camera's or lens's name as people write it: Canon's short Mark (`EOS R5m2`) spelled out,
 * Insta360's company name (`Arashi Vision`) left off, and spaces made single.
 *
 * @param raw The name, as a photo or a list gives it.
 * @returns The name, the maker kept as given.
 */
export const gearName = (raw: string): string =>
  raw
    .trim()
    .replaceAll(/\s+/g, " ")
    // Insta360's cameras give their maker's company name as Make: the camera is its model.
    .replace(/^Arashi Vision (?=Insta360 )/i, "")
    .replace(
      /^((?:Canon )?EOS \S+?)m(\d)$/i,
      (_, model: string, mark: string) => `${model} Mark ${MARKS[Number(mark)] ?? mark}`,
    );

/**
 * The key two names are compared by: the name as gearName writes it, in lower case, without
 * Canon's name in front (Toolkit's Canon card says it once for every body and lens).
 *
 * @param name A camera's or lens's name.
 * @returns Its key.
 */
export const gearKey = (name: string): string =>
  gearName(name)
    .toLowerCase()
    .replace(/^canon /, "");

/**
 * A piece of gear's address on Toolkit's page: its card's id and its name, as
 * `woodworking-ryobi-table-saw`. The site's ids and the Site manager's links both come from here.
 *
 * @param card The Toolkit card's id.
 * @param name The item's name on that card.
 * @returns Its id.
 */
export const gearId = (card: string, name: string): string =>
  `${card}-${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")}`;
