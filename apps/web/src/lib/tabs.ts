// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tabbed sections: Professional, Lab, Studio and Blog. Each shows its pages as one tab band
 * under the page top, and the band switches between them in place, without a reload.
 *
 * @module
 */

import type { IconName } from "@markurtz/icons";
import { heroArt } from "./art";
import { CARD_ART } from "./card-art";
import { POST_ART } from "./cards";
import { content, experiments, labProjects, recipes } from "./content";
import { BLOG_LISTS, RECIPE_ART, blogListPath, postsIn } from "./items";
import { useTranslations } from "../i18n/utils";

/** One tab: its words, its icon, its page and, on a list, how many things the list holds. */
export interface Tab {
  readonly label: string;
  readonly icon: IconName;
  readonly path: string;
  readonly count?: number | undefined;
}

/** A section's tabs, and the tab for the section's own first page, when it has one. */
export interface TabSet {
  /** The band's name, for assistive technology. */
  readonly label: string;
  readonly lead?: Tab | undefined;
  readonly tabs: readonly Tab[];
  /**
   * Every drawing the section's pages show (page tops, the blog row's cards, recipe cards), which
   * the first page loads so each page the band brings in can move.
   */
  readonly art: readonly string[];
}

/** The sections laid out as tabs. */
export const TABBED = ["professional", "lab", "studio", "blog"] as const;

export type Tabbed = (typeof TABBED)[number];

/**
 * A section's tabs.
 *
 * @param section The section.
 * @returns Its band: a lead tab for Professional's own page, then its lists with their counts.
 */
export const tabsOf = (section: Tabbed): TabSet => {
  const t = useTranslations();
  const sets: Record<Tabbed, () => Omit<TabSet, "art">> = {
    professional: () => ({
      label: t("nav.professional"),
      lead: { label: t("nav.professional"), icon: "professional", path: "professional/" },
      tabs: [
        {
          label: t("nav.software"),
          icon: "code",
          path: "professional/software/",
          count: content.software.length,
        },
        {
          label: t("nav.research"),
          icon: "research",
          path: "professional/research/",
          count: content.research.length,
        },
        {
          label: t("nav.speaking"),
          icon: "speaking",
          path: "professional/speaking/",
          count: content.talks.length,
        },
      ],
    }),
    lab: () => ({
      label: t("nav.lab"),
      tabs: [
        {
          label: t("nav.projects"),
          icon: "projects",
          path: "lab/projects/",
          count: labProjects().length,
        },
        { label: t("nav.recipes"), icon: "recipes", path: "lab/recipes/", count: recipes.length },
        {
          label: t("nav.experiments"),
          icon: "experiments",
          path: "lab/experiments/",
          count: experiments.length,
        },
      ],
    }),
    studio: () => ({
      label: t("nav.studio"),
      tabs: [
        { label: t("map.timeline"), icon: "timeline", path: "studio/" },
        { label: t("map.map"), icon: "map", path: "studio/map/" },
      ],
    }),
    blog: () => ({
      label: t("nav.blog"),
      tabs: BLOG_LISTS.map((l) => ({
        label: t(`nav.${l}`),
        icon: l === "posts" ? "blog" : l,
        path: blogListPath(l),
        count: postsIn(l).length,
      })),
    }),
  };
  const set = sets[section]();
  const pages = [...(set.lead ? [set.lead] : []), ...set.tabs];
  // Professional's and Lab's pages close with the blog row; talks, Lab's projects and recipes
  // without a picture of their own are cards with drawings.
  const extra = {
    professional: [...POST_ART, ...CARD_ART.talk],
    lab: [
      ...POST_ART,
      ...Object.values(RECIPE_ART).flat(),
      ...CARD_ART.woodworking,
      ...CARD_ART["3d-printing"],
      ...CARD_ART.electronics,
    ],
    studio: [],
    blog: [],
  }[section];
  return { ...set, art: [...new Set([...pages.map((p) => heroArt(p.path)), ...extra])] };
};

/** Every page a tab band leads to. */
export const TAB_PATHS: ReadonlySet<string> = new Set(
  TABBED.flatMap((s) => {
    const { lead, tabs } = tabsOf(s);
    return [...(lead ? [lead] : []), ...tabs].map((tab) => tab.path);
  }),
);

/**
 * Whether a page is one of a section's tabs, which switch in place.
 *
 * @param path The page's path inside the site, such as `studio/map/`.
 */
export const isTabbed = (path: string): boolean => TAB_PATHS.has(path);
