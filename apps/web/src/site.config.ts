// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's identity: what has no language. The public address, the menus' structure (which page,
 * in which order), the profiles and the headline numbers. Anything a visitor reads as words, such as
 * the description, the menu labels and the numbers' labels, is a key in `src/i18n/ui.ts`.
 *
 * Held facts use the two marks described in src/content/README.md, as in every content file.
 *
 * @module
 */

import type { UiKey } from "./i18n/ui.ts";

/** A menu entry: its label's key and the site path it links to. */
export interface MenuEntry {
  readonly label: UiKey;
  readonly path: string;
  /** The pages under it, listed from a small arrow beside its name. */
  readonly pages?: readonly MenuEntry[];
  /** Part of the second, quieter group: what's around the work rather than the work itself. */
  readonly around?: true;
}

/** A profile elsewhere. `name` is the service's own name, which no language changes. */
export interface Profile {
  readonly name: string;
  readonly handle: string;
  readonly url: string;
  readonly icon: string;
}

/** The last fetched numbers, used when a build doesn't fetch them (src/lib/metrics.ts). */
export interface Metrics {
  /** GitHub stars across my repositories. */
  readonly stars: number;
  /** Google Scholar citations. */
  readonly citations: number;
}

/** The site's identity. */
export interface SiteConfig {
  /** Mark's name, the site's name in every language. */
  readonly name: string;
  /**
   * The site's public address, with its sub-path: the one place it is written.
   * Canonicals, previews, feeds, the sitemap and llms.txt all use it; SITE_URL overrides it for one
   * build.
   */
  readonly url: string;
  /** Where photos and films are served from: the R2 bucket's public address. */
  readonly media: string;
  /** The header menu: the work, then, after a line, what's around it. */
  readonly menu: readonly MenuEntry[];
  /** The footer's other pages. */
  readonly more: readonly MenuEntry[];
  readonly profiles: readonly Profile[];
  readonly metrics: Metrics;
  /** The name as the lockup writes it: before, the teal letter, after. */
  readonly logotype: readonly [before: string, mark: string, after: string];
  /** Mark's job, for the Person data on Home. */
  readonly job: { readonly title: string; readonly org: string };
  /** Lab's defaults for every project. */
  readonly lab: {
    /**
     * The licenses a project's files carry unless its `.build` file sets its own, as SPDX ids:
     * hardware for models and print files, software for firmware, docs for plans and templates.
     */
    readonly license: {
      readonly hardware: string;
      readonly software: string;
      readonly docs: string;
    };
  };
}

/** The site's identity. */
export const siteConfig: SiteConfig = {
  name: "Mark Kurtz",
  // The canonical address: www and markurtz.github.io/markurtz/ redirect here.
  url: "https://markurtz.com/",
  media: "https://media.markurtz.com/",
  logotype: ["mar", "k", "urtz"],
  job: { title: "Member of Technical Staff", org: "Red Hat" },
  // Open hardware's permissive license, the site's own code license, and Creative Commons for the
  // words and drawings. A project's own `license` overrides any of them.
  lab: { license: { hardware: "CERN-OHL-P-2.0", software: "Apache-2.0", docs: "CC-BY-4.0" } },
  menu: [
    {
      label: "nav.professional",
      path: "professional/",
      pages: [
        { label: "nav.software", path: "professional/software/" },
        { label: "nav.research", path: "professional/research/" },
        { label: "nav.speaking", path: "professional/speaking/" },
      ],
    },
    {
      label: "nav.lab",
      path: "lab/projects/",
      pages: [
        { label: "nav.projects", path: "lab/projects/" },
        { label: "nav.recipes", path: "lab/recipes/" },
        { label: "nav.experiments", path: "lab/experiments/" },
      ],
    },
    { label: "nav.studio", path: "studio/" },
    {
      label: "nav.blog",
      path: "blog/",
      around: true,
      pages: [
        { label: "nav.posts", path: "blog/" },
        { label: "nav.explainers", path: "blog/explainers/" },
        { label: "nav.notes", path: "blog/notes/" },
      ],
    },
    { label: "nav.toolkit", path: "toolkit/", around: true },
    { label: "nav.about", path: "about/", around: true },
  ],
  more: [
    { label: "nav.colophon", path: "colophon/" },
    { label: "nav.privacy", path: "privacy/" },
    { label: "nav.accessibility", path: "accessibility/" },
    { label: "nav.rss", path: "blog/feed.xml" },
  ],
  profiles: [
    { name: "GitHub", handle: "markurtz", url: "https://github.com/markurtz", icon: "github" },
    {
      name: "LinkedIn",
      handle: "markkurtzjr",
      url: "https://www.linkedin.com/in/markkurtzjr",
      icon: "linkedin",
    },
    {
      name: "Google Scholar",
      handle: "{papers} papers · {citations} citations",
      url: "https://scholar.google.com/citations?user=IgQU48oAAAAJ",
      icon: "graduation",
    },
    { name: "X", handle: "@markurtz_", url: "https://x.com/markurtz_", icon: "at" },
    {
      name: "Instagram",
      handle: "@markjkurtz",
      url: "https://www.instagram.com/markjkurtz/",
      icon: "camera",
    },
    {
      name: "Facebook",
      handle: "markjkurtz",
      url: "https://www.facebook.com/markjkurtz",
      icon: "user",
    },
    {
      name: "Reddit",
      handle: "u/markurtz",
      url: "https://www.reddit.com/user/markurtz/",
      icon: "message",
    },
    {
      name: "Medium",
      handle: "@markurtz",
      url: "https://medium.com/@markurtz",
      icon: "book",
    },
    {
      name: "alphaXiv",
      handle: "@mark-kurtz",
      url: "https://www.alphaxiv.org/@mark-kurtz",
      icon: "file",
    },
  ],
  metrics: { stars: 12495, citations: 836 },
};
