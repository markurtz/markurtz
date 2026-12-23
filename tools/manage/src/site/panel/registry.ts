// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What fills the panel's frame: the editor for each kind of row, the screens the head's menu opens
 * and the parts of the foot. The frame draws the head, the screens, Back, the width and the keys;
 * each part registers here, so a new part never changes the frame.
 *
 * @module
 */

import { type ComponentType, createContext, useContext } from "react";
import type { Failed } from "../document.ts";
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

/** What a screen of the head's menu, or a part of the foot, is given. */
export interface ToolProps {
  /** The address the site shows. */
  readonly address: string;
  /** The page it shows, when it has a page document. */
  readonly page: PageView | undefined;
  /** Steps to another screen of the panel. */
  readonly go: (screen: Screen) => void;
}

/** A screen the head's menu opens, such as History or Settings. */
export interface ToolScreen {
  /** Its id, as the panel keeps it: `{ name: "tool", tool: id }`. */
  readonly id: string;
  /** Its name, in the menu and as the screen's heading. */
  readonly name: string;
  /** Where it sits in the menu: lowest first. */
  readonly order: number;
  readonly Screen: ComponentType<ToolProps>;
  /** Left out of the menu: a screen another part opens, such as + New's. */
  readonly hidden?: true;
}

/** The screens of the head's menu, by id. */
const screens = new Map<string, ToolScreen>();

/** Adds a screen to the head's menu; the same id again replaces it. */
export const addScreen = (screen: ToolScreen): void => {
  screens.set(screen.id, screen);
};

/** A screen of the head's menu, by its id. */
export const screenOf = (id: string): ToolScreen | undefined => screens.get(id);

/** The head's menu, in order. */
export const menuOf = (): ToolScreen[] =>
  [...screens.values()]
    .filter((s) => !s.hidden)
    .toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name));

/** A part of the foot, beside the save status, such as Changes and Publish. */
export interface FootPart {
  readonly id: string;
  /** Where it sits: lowest first, left to right. */
  readonly order: number;
  readonly Part: ComponentType<ToolProps>;
}

const feet = new Map<string, FootPart>();

/** Adds a part to the foot; the same id again replaces it. */
export const addFoot = (part: FootPart): void => {
  feet.set(part.id, part);
};

/** The foot's parts, in order. */
export const footOf = (): FootPart[] => [...feet.values()].toSorted((a, b) => a.order - b.order);

/** A part of a screen, in its place among the others: lowest first. */
interface Placed<P> {
  readonly id: string;
  readonly order: number;
  readonly Part: ComponentType<P>;
}

/** Parts of one place on a screen, by id: the same id again replaces one. */
const partsOf = <P>() => {
  const parts = new Map<string, Placed<P>>();
  return {
    add: (part: Placed<P>): void => void parts.set(part.id, part),
    list: (): Placed<P>[] => [...parts.values()].toSorted((a, b) => a.order - b.order),
  };
};

/** A part of the page's list, above its rows, such as its Draft mark and + New. */
export type ListPart = Placed<ToolProps>;
const lists = partsOf<ToolProps>();
export const addListPart = lists.add;
export const listPartsOf = lists.list;

/** A part under Details' fields, such as Draft, Used by, Rename and Delete. */
export type DetailsPart = Placed<EditorProps>;
const details = partsOf<EditorProps>();
export const addDetailsPart = details.add;
export const detailsPartsOf = details.list;

/** A tool under a row's editor, such as Duplicate; it says which kinds of row it is for. */
export type RowTool = Placed<EditorProps> & { readonly kinds: readonly Row["kind"][] };
const rowTools = new Map<string, RowTool>();
export const addRowTool = (tool: RowTool): void => void rowTools.set(tool.id, tool);
export const rowToolsOf = (kind: Row["kind"]): RowTool[] =>
  [...rowTools.values()]
    .filter((t) => t.kinds.includes(kind))
    .toSorted((a, b) => a.order - b.order);

/** What a part of Search is given: the words typed, and the way to another screen. */
export interface SearchProps {
  readonly query: string;
  readonly go: (screen: Screen) => void;
}

/** A part under Search's results, such as making a new page with the words typed. */
export type SearchPart = Placed<SearchProps>;
const searches = partsOf<SearchProps>();
export const addSearchPart = searches.add;
export const searchPartsOf = searches.list;

export type { Failed } from "../document.ts";

/** The checks that fail on the page the panel shows, as the frame hands them down. */
export const ChecksContext = createContext<readonly Failed[]>([]);

/** Why a row's checks fail, each a line to show on its screen; none when they pass. */
export const useRowChecks = (row: string): readonly string[] =>
  useContext(ChecksContext)
    .filter((f) => f.row === row)
    .map((f) => f.message);
