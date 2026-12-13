// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Toolkit's page, from src/content/toolkit.yaml: which cards show, and in what order their groups
 * come.
 *
 * @module
 */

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
