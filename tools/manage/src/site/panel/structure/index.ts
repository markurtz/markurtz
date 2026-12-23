// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Registers the page's structure with the panel: the screens of a section, of words (text and
 * note rows) and of a run of cards.
 *
 * @module
 */

import { editRows } from "../registry.ts";
import { CardsEditor } from "./Cards.tsx";
import { SectionEditor, WordsEditor } from "./editors.tsx";

export const registerStructure = (): void => {
  editRows(["section"], SectionEditor);
  editRows(["text", "note"], WordsEditor);
  editRows(["cards"], CardsEditor);
};
