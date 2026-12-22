// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every part of the Page view shares: the page and its edits, the album's pictures as the page
 * shows them, the view's own tab, sort, filter and search, what is picked on the page (a block or a
 * section), and the editor open.
 *
 * @module
 */

import { createContext, useContext } from "react";
import type { Composed, Filters, Sort } from "@markurtz/page-format/compose";
import type { At, Block, Rule, Section } from "@markurtz/page-format/schema";
import type { PageItems } from "./model.ts";
import type { PageDoc } from "./state.ts";

/** The view's own way of finding: the open tab, the sort, the filter's choices and the search. */
export interface Finding {
  readonly tab: "timeline" | "map";
  readonly sort: Sort;
  readonly filters: Filters;
  readonly words: string;
}

/** An editor open over the view. */
export type Editor =
  | { readonly kind: "block"; readonly block: Block }
  | {
      readonly kind: "new-block";
      readonly type: Block["type"];
      readonly at?: At;
      readonly index?: number;
    }
  | { readonly kind: "section"; readonly section: Section }
  | {
      readonly kind: "new-section";
      readonly rule?: Rule;
      readonly from: "filter" | "selection" | "written";
    }
  | { readonly kind: "intro" }
  | { readonly kind: "remove-section"; readonly section: Section };

/** What the Page view's parts share. */
export interface PageView {
  readonly doc: PageDoc;
  readonly page: PageItems;
  /** The album's kind, for its top's default and what it can hold. */
  readonly kind: "album" | "project" | "recipe" | "post" | "gallery";
  readonly finding: Finding;
  readonly setFinding: (patch: Partial<Finding>) => void;
  readonly composed: Composed;
  /** The block or section picked on the page, by id. */
  readonly picked: string | undefined;
  readonly pick: (id: string | undefined) => void;
  readonly open: (editor: Editor | undefined) => void;
}

export const PageContext = createContext<PageView | undefined>(undefined);

/** The Page view's shared parts; only its own parts ask. */
export const usePageView = (): PageView => useContext(PageContext) as PageView;
