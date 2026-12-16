// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Blog's Explainers: empty for now, kept out of search, with a way back to the posts.
import { describe, expect, test } from "vitest";
import { withRecords } from "../../../../helpers/content";
import { renderRoute } from "../../../../helpers/pages";

const FILE = "blog/explainers/index.astro";

describe("blog/explainers/index.astro", { tags: ["sanity"] }, () => {
  test("is noindex, says it is empty and links to the posts", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(body).toContain("No explainers posted right now.");
    expect(body).toMatch(/class="empty-state-a" href="[^"]*blog\/"/);
    expect(body).toContain('data-page-art="blog"');
  });

  test("with an explainer, lists it and is indexed", async () => {
    const post = {
      title: "What is pruning?",
      date: "2020-08-01",
      section: "professional",
      sub: "research",
      source: "Somewhere",
      url: "https://example.com/pruning",
      list: "explainers",
    };
    const pages = await withRecords({ posts: [post] }, () => import("../../../../helpers/pages"));
    const { head, doc } = await pages.renderRoute(FILE);
    expect(head).not.toContain("noindex");
    expect(doc.querySelector(".empty-state:not([data-empty])")).toBeNull();
    expect(doc.body.textContent).toContain("What is pruning?");
  });
});
