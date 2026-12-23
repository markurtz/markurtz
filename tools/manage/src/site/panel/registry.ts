// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What fills the panel's frame: the editor for each kind of row, the extra screens in the head's
 * menu and the parts of the foot. The frame draws the head, the screens, Back, the width and the
 * keys; each part registers here, so a new part never changes the frame.
 *
 * @module
 */

import type { ComponentType } from "react";
import type { Edit, PageView, Row } from "./api.ts";
import type { Screen, Typing } from "./state.ts";

/** What a row's editor is given. */
export interface EditorProps {
  readonly page: PageView;
  readonly row: Row;
  /** Writes edits into the page at once; the site redraws. */
  readonly save: (edits: readonly Edit[]) => void;
  /** The field that was being typed in before the page reloaded, to pick up where it was. */
  readonly typing: Typing | undefined;
  /** Keeps the field being typed in, across a reload. */
  readonly onTyping: (typing: Typing | undefined) => void;
  /** Steps to another screen: the row's new place after it moves, the list after it goes. */
  readonly go?: (screen: Screen) => void;
}

/** The editor for each kind of row. */
const editors = new Map<Row["kind"], ComponentType<EditorProps>>();

/** Sets the editor for some kinds of row. */
export const editRows = (
  kinds: readonly Row["kind"][],
  editor: ComponentType<EditorProps>,
): void => {
  for (const kind of kinds) editors.set(kind, editor);
};

/** The editor for a kind of row, if one is registered. */
export const editorOf = (kind: Row["kind"]): ComponentType<EditorProps> | undefined =>
  editors.get(kind);
