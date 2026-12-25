// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Registers an entry's life with the panel: Draft, Used by, Duplicate, Rename and Delete under
 * Details, the Draft mark and + New above the page's list, New in the head's menu and in Search,
 * + New's screen for each kind, and Duplicate under each body row.
 *
 * @module
 */

import { addDetailsPart, addListPart, addRowTool, addScreen, addSearchPart } from "../registry.ts";
import { goOn } from "./api.ts";
import { newScreenFor } from "./New.tsx";
import {
  CopyRow,
  DetailsLife,
  NEW_MENU,
  NewMenu,
  newScreen,
  PageLife,
  SearchNew,
} from "./parts.tsx";
import { LIFE, ONE } from "./words.ts";

export const registerLife = (): void => {
  // A rename or delete the dev site's reload cut short goes on to its page.
  goOn();
  addDetailsPart({ id: "life", order: 100, Part: DetailsLife });
  addListPart({ id: "life", order: 0, Part: PageLife });
  addSearchPart({ id: "life", order: 100, Part: SearchNew });
  addRowTool({
    id: "copy",
    order: 100,
    kinds: ["section", "text", "note", "media", "place", "cards", "gear"],
    Part: CopyRow,
  });
  // New, first in the head's menu, from any page.
  addScreen({ id: NEW_MENU, name: LIFE.newAny, order: 0, Screen: NewMenu });
  for (const [kind, one] of Object.entries(ONE))
    addScreen({
      id: newScreen(kind),
      name: LIFE.makeNew(one),
      order: 1000,
      menu: false,
      Screen: newScreenFor(kind),
    });
};
