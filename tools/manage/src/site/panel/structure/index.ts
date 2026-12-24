// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Registers the page's structure with the panel: the screens of a section, of words (text and
 * note rows) and of a run of cards; on a page with pictures, what each section's card takes and
 * the body's closing Everything else.
 *
 * @module
 */

import { addBodyPart, addSectionPart, editRows } from "../registry.ts";
import { CardsEditor } from "./Cards.tsx";
import { SectionEditor, WordsEditor } from "./editors.tsx";
import { RestCard, SectionMeta, SectionPreview } from "./SectionCards.tsx";
import { TopScreen } from "./TopScreen.tsx";

export const registerStructure = (): void => {
  editRows(["section"], SectionEditor);
  editRows(["text", "note"], WordsEditor);
  editRows(["cards"], CardsEditor);
  editRows(["top"], TopScreen);
  addSectionPart({ id: "pictures", order: 100, Part: SectionPreview, Meta: SectionMeta });
  addBodyPart({ id: "rest", order: 100, Part: RestCard });
};
