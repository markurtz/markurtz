// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Blog list, ported from the mock's build. Hosted posts get their own page once the first one
 * is written; none are hosted at launch (page-review/blog/final.md).
 *
 * @module
 */

import { btn } from "../components/page-header";
import { icon } from "../html";
import { listPage } from "./professional";
import { postItems, workWith } from "./shared";

/** The Blog list. */
export const blogList = listPage({
  actions: (ctx) =>
    workWith(btn(ctx.href("blog/feed.xml"), `${icon("rss")} Subscribe`), "Write with me"),
  title: "Blog",
  kicker: "Creator · Writer · Storyteller",
  current: "blog/",
  lede: "⟦Compression⟧, sawdust and long trips. Everything I've written, in one timeline.",
  meta: (ctx) =>
    `Subscribe: <a href="${ctx.href("blog/feed.xml")}">RSS</a> · <a href="${ctx.href("blog/atom.xml")}">Atom</a> · <a href="${ctx.href("blog/feed.json")}">JSON</a>`,
  list: (ctx) => ({
    noun: "posts",
    view: "rc",
    pinLabel: "Pinned [confirm which posts]",
    countPlain: true,
    empty: ["No posts match that.", "Try a different search, or {clear}."],
    items: postItems(ctx),
    // Sections only; a section's sub-labels appear once it is chosen.
    filters: [
      ["section", "professional", "Professional"],
      ["section", "workshop", "Workshop"],
      ["section", "studio", "Studio"],
      ["sub", "software", "Software", "professional"],
      ["sub", "research", "Research", "professional"],
      ["sub", "builds", "Builds", "workshop"],
      ["sub", "designs", "Designs", "workshop"],
      ["sub", "code", "Code", "workshop"],
      ["sub", "travel", "Travel", "studio"],
    ],
  }),
  foot: () => "",
});
