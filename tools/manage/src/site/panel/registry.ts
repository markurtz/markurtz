// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What fills the panel's frame: the editor for each kind of row, the screens the head's menu opens
 * and the parts of the foot. The frame draws the head, the screens, Back, the width and the keys
 * (a screen reads the width with kit/dock.ts's useDock);
 * each part registers here, so a new part never changes the frame.
 *
 * @module
 */

import { type ComponentType, createContext, useContext } from "react";
import type { Failed } from "../document.ts";
import type { Edit, PageView, Row } from "./api.ts";
import type { Screen, Typing } from "./state.ts";

/** Edits made from a page, or undefined for none. */
export type MakeEdits = (page: PageView) => readonly Edit[] | undefined;

/** What a row's editor is given. */
export interface EditorProps {
  readonly page: PageView;
  readonly row: Row;
  /** Writes edits into the page at once; the site redraws. */
  readonly save: (edits: readonly Edit[]) => void;
  /**
   * Writes edits made from the page as the writes before them left it, in their turn: an edit by
   * place (a row's or a card's index) asked for while an earlier write is on its way is made
   * against the page it lands on, not the one shown. None, when what it names is gone. Without
   * it, they are made from the page shown.
   */
  readonly saveBy?: (make: MakeEdits) => void;
  /** The field that was being typed in before the page reloaded, to pick up where it was. */
  readonly typing: Typing | undefined;
  /** Keeps the field being typed in, across a reload. */
  readonly onTyping: (typing: Typing | undefined) => void;
  /** Steps to another screen: the row's new place after it moves, the list after it goes. */
  readonly go?: (screen: Screen) => void;
  /**
   * Says the row's editor shows one of its own screens: the panel's Back (and Escape) then steps
   * back to the editor's first screen, named `to`, instead of to the page. Undefined on that first
   * screen.
   */
  readonly inner?: (back: InnerBack | undefined) => void;
  /**
   * Reads the page again: something outside its file changed what its rows show, such as which
   * of its pictures are ticked.
   */
  readonly again?: () => void;
}

/** Where the panel's Back goes from a screen inside a row's editor. */
export interface InnerBack {
  /** What it goes back to, as Back's name says: "Back to Pictures". */
  readonly to: string;
  readonly back: () => void;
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
  /** Counts each write the panel made and each content file heard changing: read again on it. */
  readonly changed: number;
}

/** A screen the head's menu opens, such as History or Settings. */
export interface ToolScreen {
  /** Its id, as the panel keeps it: `{ name: "tool", tool: id }`. */
  readonly id: string;
  /** Its name, in the menu and as the screen's heading. */
  readonly name: string;
  /** Where it sits in the menu: lowest first. */
  readonly order: number;
  /** False for a screen only a part of the foot or another screen opens, such as Changes. */
  readonly menu?: boolean;
  /**
   * True for a screen Settings lists, one row each after its own (set `menu: false` too): its Back
   * returns to Settings, so the panel stays two steps deep.
   */
  readonly settings?: boolean;
  readonly Screen: ComponentType<ToolProps>;
}

/** By their order, as added where two share one: how every list of parts is sorted. */
const byOrder = (a: { readonly order: number }, b: { readonly order: number }): number =>
  a.order - b.order;

/** By their order, and by name where two share one: how the lists of screens are sorted. */
const byOrderThenName = (a: ToolScreen, b: ToolScreen): number =>
  byOrder(a, b) || a.name.localeCompare(b.name);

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
  [...screens.values()].filter((s) => s.menu !== false).toSorted(byOrderThenName);

/** The screens Settings lists, in order. */
export const settingsOf = (): ToolScreen[] =>
  [...screens.values()].filter((s) => s.settings === true).toSorted(byOrderThenName);

/** The id of the Settings screen, which the screens it lists step back to. */
export const SETTINGS = "settings";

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
export const footOf = (): FootPart[] => [...feet.values()].toSorted(byOrder);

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
    list: (): Placed<P>[] => [...parts.values()].toSorted(byOrder),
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

/** What a part of a section's card is given: the page, and the section's place in its body. */
export interface SectionPartProps {
  readonly page: PageView;
  /** The section's place in the page's body (its `body.<n>` row). */
  readonly n: number;
  readonly go: (screen: Screen) => void;
}

/** What a section card's meta is given: the card's own count of rows, to show when it has none. */
export interface SectionMetaProps extends SectionPartProps {
  readonly fallback: string;
}

/**
 * A part of a section's card on the first screen, drawn above the section's rows, such as the
 * pictures a section's rules take. It draws nothing on a page it isn't for. `Meta`, the first
 * part to give one, draws what the card holds in place of its count of rows (`fallback`), and
 * shows the fallback itself on a page it isn't for, or until it knows.
 */
export type SectionPart = Placed<SectionPartProps> & {
  readonly Meta?: ComponentType<SectionMetaProps>;
  /** Whether the part draws the section's rows itself at Wide and Full, in place of its list. */
  readonly takes?: (page: PageView, n: number) => boolean;
};
const sectionParts = partsOf<SectionPartProps>() as {
  add: (part: SectionPart) => void;
  list: () => SectionPart[];
};
export const addSectionPart = sectionParts.add;
export const sectionPartsOf = sectionParts.list;

/** What a part of the page's body is given. */
export interface BodyPartProps {
  readonly page: PageView;
  readonly go: (screen: Screen) => void;
  readonly save: (edits: readonly Edit[]) => void;
  readonly saveBy?: (make: MakeEdits) => void;
}

/**
 * A part of the first screen's Body after its sections' cards, before "Add a section", such as the
 * closing card that takes every picture no section did. It draws nothing on a page it isn't for.
 */
export type BodyPart = Placed<BodyPartProps>;
const bodyParts = partsOf<BodyPartProps>();
export const addBodyPart = bodyParts.add;
export const bodyPartsOf = bodyParts.list;

/** What a part of a locked row's card is given. */
export interface RowCardProps {
  readonly page: PageView;
  readonly row: Row;
  readonly go: (screen: Screen) => void;
}

/**
 * A part of the card a row the page always has is drawn as on the first screen (a list page's
 * list, a recipe), inside the card, for the kinds of row it names.
 */
export type RowCardPart = Placed<RowCardProps> & { readonly kinds: readonly Row["kind"][] };
const rowCardParts = new Map<string, RowCardPart>();
export const addRowCardPart = (part: RowCardPart): void => void rowCardParts.set(part.id, part);
export const rowCardPartsOf = (kind: Row["kind"]): RowCardPart[] =>
  [...rowCardParts.values()].filter((t) => t.kinds.includes(kind)).toSorted(byOrder);

/** A tool under a row's editor, such as Duplicate; it says which kinds of row it is for. */
export type RowTool = Placed<EditorProps> & { readonly kinds: readonly Row["kind"][] };
const rowTools = new Map<string, RowTool>();
export const addRowTool = (tool: RowTool): void => void rowTools.set(tool.id, tool);
export const rowToolsOf = (kind: Row["kind"]): RowTool[] =>
  [...rowTools.values()].filter((t) => t.kinds.includes(kind)).toSorted(byOrder);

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

/** A count that moves as anything is written, so what reads Changes reads it again. */
export const ChangedContext = createContext(0);

/** The checks that fail on the page the panel shows, as the frame hands them down. */
export const ChecksContext = createContext<readonly Failed[]>([]);

/** Why a row's checks fail, each a line to show on its screen; none when they pass. */
export const useRowChecks = (row: string): readonly string[] =>
  useContext(ChecksContext)
    .filter((f) => f.row === row && !f.fill)
    .map((f) => f.message);
