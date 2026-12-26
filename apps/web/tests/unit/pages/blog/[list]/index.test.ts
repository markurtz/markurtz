// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Blog's Explainers and Notes: each empty for now, kept out of search, with a way back to the
// posts; with a post of its own a list shows it and is indexed.
import { describe, expect, test } from "vitest";
import { withRecords } from "../../../../helpers/content";
import { renderRoute } from "../../../../helpers/pages";

const FILE = "blog/[list]/index.astro";

describe("blog/[list]/index.astro", { tags: ["sanity"] }, () => {
  test.each([
    ["explainers", "No explainers posted right now."],
    ["notes", "No notes posted right now."],
  ])("%s is noindex, says it is empty and links to the posts", async (list, words) => {
    const { head, body } = await renderRoute(FILE, { list });
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(body).toContain(words);
    expect(body).toMatch(/class="empty-state-a" href="[^"]*blog\/"/);
    expect(body).toContain('data-page-art="blog"');
  });

  test.each([
    ["explainers", "notes"],
    ["notes", "explainers"],
  ])("with a post of its own, %s lists it and is indexed; %s stays empty", async (list, other) => {
    const post = {
      title: "What is pruning?",
      date: "2020-08-01",
      section: "professional",
      sub: "research",
      source: "Somewhere",
      url: "https://example.com/pruning",
      list,
    };
    const pages = await withRecords({ posts: [post] }, () => import("../../../../helpers/pages"));
    const { head, doc } = await pages.renderRoute(FILE, { list });
    expect(head).not.toContain("noindex");
    expect(doc.querySelector(".empty-state:not([data-empty])")).toBeNull();
    expect(doc.body.textContent).toContain("What is pruning?");
    const empty = await pages.renderRoute(FILE, { list: other });
    expect(empty.head).toContain("noindex");
    expect(empty.doc.body.textContent).not.toContain("What is pruning?");
  });
});
