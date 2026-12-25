// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Registers the page's structure with the panel: the screens of a section, of words (text and
 * note rows) and of a run of cards; the recipe's card and Toolkit's tables of gear on the first
 * screen; on a page with pictures, what each section's card takes, the body's closing Everything
 * else, and Top's Layout and cover.
 *
 * @module
 */

import { CookCard } from "../cook/CookCard.tsx";
import { GearSection, takesGear } from "../gear/GearSection.tsx";
import { addBodyPart, addRowCardPart, addSectionPart, editRows } from "../registry.ts";
import { CardsEditor } from "./Cards.tsx";
import { PlaceEditor, SectionEditor, WordsEditor } from "./editors.tsx";
import { RestCard, SectionMeta, SectionPreview } from "./SectionCards.tsx";
import { SuggestCard } from "./Suggest.tsx";
import { TopScreen } from "./TopScreen.tsx";

export const registerStructure = (): void => {
  editRows(["section"], SectionEditor);
  editRows(["text", "note"], WordsEditor);
  editRows(["cards"], CardsEditor);
  editRows(["top"], TopScreen);
  editRows(["place"], PlaceEditor);
  addRowCardPart({ id: "cook", order: 0, kinds: ["cook"], Part: CookCard });
  addSectionPart({ id: "gear", order: 5, Part: GearSection, takes: takesGear });
  addSectionPart({ id: "pictures", order: 100, Part: SectionPreview, Meta: SectionMeta });
  addBodyPart({ id: "rest", order: 100, Part: RestCard });
  addBodyPart({ id: "suggest", order: 110, Part: SuggestCard });
};
