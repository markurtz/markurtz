// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Registers the page's structure with the panel: the screens of a section, of words (text and
 * note rows) and of a run of cards; the recipe's card and Toolkit's tables of gear on the first
 * screen.
 *
 * @module
 */

import { CookCard } from "../cook/CookCard.tsx";
import { GearSection, takesGear } from "../gear/GearSection.tsx";
import { addRowCardPart, addSectionPart, editRows } from "../registry.ts";
import { CardsEditor } from "./Cards.tsx";
import { SectionEditor, WordsEditor } from "./editors.tsx";

export const registerStructure = (): void => {
  editRows(["section"], SectionEditor);
  editRows(["text", "note"], WordsEditor);
  editRows(["cards"], CardsEditor);
  addRowCardPart({ id: "cook", order: 0, kinds: ["cook"], Part: CookCard });
  addSectionPart({ id: "gear", order: 5, Part: GearSection, takes: takesGear });
};
