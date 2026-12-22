// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Edits to a page's layout, as the album's Page view makes them: its top (layout and covers), its
 * intro, its sections and its blocks. They wait, each with a title, until a Sync writes the page,
 * and are kept as edits, not as a copy of the page, so they can be laid again over a page that
 * changed since they were made. The page and the server share this file, so nothing here may
 * reach Node.
 *
 * @module
 */

import type {
  At,
  Block,
  ItemRef,
  Layout,
  PageLayout,
  Section,
  Width,
} from "@markurtz/page-format/schema";

/** A page's layout as the Page view edits it. */
export type Editable = PageLayout;

/** A section's parts an edit can change; null takes one out. */
export interface SectionSet {
  readonly title?: string | null;
  readonly text?: string | null;
  readonly rule?: Section["rule"] | null;
}

/** A block's parts an edit can change; null takes one out (the width back to its default). */
export interface BlockSet {
  readonly width?: Width | null;
  readonly at?: At | null;
  readonly text?: string;
  readonly places?: Extract<Block, { type: "place" }>["places"];
  readonly look?: Extract<Block, { type: "place" }>["look"];
}

/** One edit to a page's layout. */
export type PageEdit = { readonly title: string } & (
  | {
      readonly op: "top";
      readonly layout?: Layout | null;
      readonly covers?: readonly ItemRef[] | null;
    }
  | { readonly op: "intro"; readonly text: string | null }
  | { readonly op: "add-section"; readonly section: Section; readonly index?: number }
  | { readonly op: "section"; readonly id: string; readonly set: SectionSet }
  | { readonly op: "move-section"; readonly id: string; readonly index: number }
  | { readonly op: "remove-section"; readonly id: string }
  | { readonly op: "add-block"; readonly block: Block; readonly index?: number }
  | { readonly op: "move-block"; readonly id: string; readonly index: number }
  | { readonly op: "block"; readonly id: string; readonly set: BlockSet }
  | { readonly op: "remove-block"; readonly id: string }
);

/** The edits waiting for an album's page, and the page they were made on. */
export interface PageDraft {
  /** The stamp of the page's file the edits were made on: a Sync refuses a page changed since. */
  readonly base: string;
  readonly edits: readonly PageEdit[];
}

/** Takes the keys set to null out, and sets the rest. */
const patched = <T extends object>(was: T, set: object): T => {
  const out: Record<string, unknown> = { ...(was as Record<string, unknown>) };
  for (const [k, v] of Object.entries(set))
    if (v === null) delete out[k];
    else if (v !== undefined) out[k] = v;
  return out as T;
};

/** Whether a block sits at the start or end of a section, or shows its places. */
const tiedTo = (block: Block, section: string): boolean =>
  (block.at !== undefined &&
    (("start" in block.at && block.at.start === section) ||
      ("end" in block.at && block.at.end === section))) ||
  (block.type === "place" &&
    typeof block.places === "object" &&
    !Array.isArray(block.places) &&
    block.places.section === section);

/** The blocks that go with a section when it is taken out. */
export const blocksOf = (layout: Editable, section: string): Block[] =>
  layout.blocks.filter((b) => tiedTo(b, section));

/** Throws when a layout has nothing of this id. */
const find = <T extends { readonly id: string }>(list: readonly T[], id: string): number => {
  const at = list.findIndex((x) => x.id === id);
  if (at === -1) throw new Error(`the page has no "${id}" now`);
  return at;
};

/** Has a place in a section: at its start or end. */
const inSection = (b: Block): boolean => Boolean(b.at && ("start" in b.at || "end" in b.at));

/**
 * A written page's blocks with those that have no place first, as the page format reads them:
 * blocks with no place lead the page. Each group keeps its order.
 */
const leadFirst = (layout: Editable): Editable => {
  if (layout.flow !== "written") return layout;
  const lead = layout.blocks.filter((b) => !inSection(b));
  if (layout.blocks.slice(0, lead.length).every((b) => !inSection(b))) return layout;
  return { ...layout, blocks: [...lead, ...layout.blocks.filter(inSection)] };
};

/** One edit, as it is asked. */
const made = (layout: Editable, edit: PageEdit): Editable => {
  const taken = (id: string): void => {
    if ([...layout.sections, ...layout.blocks].some((x) => x.id === id))
      throw new Error(`the page has a "${id}" already`);
  };
  switch (edit.op) {
    case "top": {
      const top = patched(layout.top ?? {}, { layout: edit.layout, covers: edit.covers });
      const { top: _was, ...rest } = layout;
      return Object.keys(top).length ? { ...rest, top } : rest;
    }
    case "intro": {
      const { intro: _was, ...rest } = layout;
      return edit.text === null ? rest : { ...rest, intro: edit.text };
    }
    case "add-section": {
      taken(edit.section.id);
      const at = Math.min(edit.index ?? layout.sections.length, layout.sections.length);
      return { ...layout, sections: layout.sections.toSpliced(at, 0, edit.section) };
    }
    case "section": {
      const at = find(layout.sections, edit.id);
      const now = patched(layout.sections[at] as Section, edit.set);
      return { ...layout, sections: layout.sections.with(at, now) };
    }
    case "move-section": {
      const at = find(layout.sections, edit.id);
      const rest = layout.sections.toSpliced(at, 1);
      const to = Math.max(0, Math.min(edit.index, rest.length));
      return { ...layout, sections: rest.toSpliced(to, 0, layout.sections[at] as Section) };
    }
    case "remove-section": {
      const at = find(layout.sections, edit.id);
      return {
        ...layout,
        sections: layout.sections.toSpliced(at, 1),
        blocks: layout.blocks.filter((b) => !tiedTo(b, edit.id)),
      };
    }
    case "add-block": {
      taken(edit.block.id);
      const at = Math.min(edit.index ?? layout.blocks.length, layout.blocks.length);
      return { ...layout, blocks: layout.blocks.toSpliced(at, 0, edit.block) };
    }
    case "move-block": {
      const at = find(layout.blocks, edit.id);
      const rest = layout.blocks.toSpliced(at, 1);
      const to = Math.max(0, Math.min(edit.index, rest.length));
      return { ...layout, blocks: rest.toSpliced(to, 0, layout.blocks[at] as Block) };
    }
    case "block": {
      const at = find(layout.blocks, edit.id);
      return {
        ...layout,
        blocks: layout.blocks.with(at, patched(layout.blocks[at] as Block, edit.set)),
      };
    }
    case "remove-block":
      return { ...layout, blocks: layout.blocks.toSpliced(find(layout.blocks, edit.id), 1) };
  }
};

/**
 * Makes one edit. In a written page, a block added with no place, or that leaves a section, goes
 * up with the blocks that lead the page.
 *
 * @throws When what it changes isn't in the layout, or an id it adds is taken.
 */
export const applyEdit = (layout: Editable, edit: PageEdit): Editable => {
  const next = made(layout, edit);
  // A move is asked with the place it lands in, so the order waits for that edit.
  return edit.op === "add-block" || (edit.op === "block" && "at" in edit.set)
    ? leadFirst(next)
    : next;
};

/** Edits laid over a page: the layout they make, and those that no longer fit it, with why. */
export interface Replayed {
  readonly layout: Editable;
  readonly skipped: readonly { readonly edit: PageEdit; readonly why: string }[];
}

/** Makes edits in order; one that no longer fits (its section gone) is skipped and named. */
export const replay = (base: Editable, edits: readonly PageEdit[]): Replayed => {
  let layout = base;
  const skipped: { edit: PageEdit; why: string }[] = [];
  for (const edit of edits)
    try {
      layout = applyEdit(layout, edit);
    } catch (error) {
      skipped.push({ edit, why: (error as Error).message });
    }
  return { layout, skipped };
};

/** A name as an id's words: lower case, hyphens between words, at most four of them. */
export const slugOf = (name: string): string =>
  name
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .slice(0, 4)
    .join("-");

/** Ids the layout keeps for its own rows. */
const RESERVED = /^(?:day-\d+|part-.*|lead|rest)$/;

/**
 * A new id for a section or block that no section or block of the layout has: its name's words
 * (`day-at-sea`), else the stem with the first number free (`note-2`).
 */
export const freeId = (layout: Editable, stem: string, name = ""): string => {
  const used = new Set([...layout.sections, ...layout.blocks].map((x) => x.id));
  const words = slugOf(name);
  if (words && !used.has(words) && !RESERVED.test(words)) return words;
  // A name whose numbered ids are the layout's own (day) takes the stem.
  const base = words && !RESERVED.test(`${words}-1`) ? words : stem;
  for (let n = 1; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
};

/** An empty layout: what a page with no page document starts from. */
export const EMPTY: Editable = { flow: "time", sections: [], blocks: [] };
