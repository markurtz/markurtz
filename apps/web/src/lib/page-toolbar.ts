// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's toolbar as the build draws it (PageToolbar.astro): its words and its Filter menu, each
 * facet with its heading. The facets' tags come from page-facets.ts, which pages laid out in the
 * browser use too.
 *
 * @module
 */

import type { ComposeItem, Facet } from "@markurtz/page-format/compose";
import { useTranslations } from "../i18n/utils";
import { facetsOf } from "./page-facets";

const t = useTranslations();

/** The toolbar's words (PageToolbar.astro's ToolbarWords). */
export const toolbarWords = () =>
  ({
    search: t("page.search"),
    filter: t("page.filter"),
    filterLabel: t("page.filterLabel"),
    clearAll: t("page.clearAll"),
    remove: t("page.remove"),
    sort: t("sort.label"),
    sortLabel: t("sort.menu"),
    sortOldest: t("page.sortOldest"),
    sortNewest: t("page.sortNewest"),
    sortAz: t("page.sortAz"),
    jump: t("list.jump"),
    jumpLabel: t("page.jumpLabel"),
    noMatch: t("page.noMatch"),
    clearFilters: t("page.clearFilters"),
  }) as const;

const FACET_WORDS = {
  who: "page.facetWho",
  what: "page.facetWhat",
  scene: "page.facetScene",
  place: "page.facetPlace",
  kind: "page.facetKind",
} as const satisfies Record<Facet, string>;

/**
 * The Filter menu of a page's toolbar, each facet with its heading.
 *
 * @param items The page's photos and films.
 */
export const toolbarFacets = (items: readonly ComposeItem[]) =>
  facetsOf(items, { photo: t("page.kindPhoto"), film: t("page.kindFilm") }).map((f) =>
    Object.assign({}, f, { label: t(FACET_WORDS[f.id]) }),
  );
