// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A hosted post: none is hosted yet, so the test adds one and renders its page
// with its header, words and strip.
import { describe, expect, test } from "vitest";
import { routesOf } from "../../../helpers/pages";
import { withCollections } from "../../../helpers/content";
import { buildHostedEntry } from "../../../helpers/builders";
import { content } from "../../../../src/lib/content";

const FILE = "blog/[slug].astro";

describe("blog/[slug].astro", { tags: ["sanity"] }, () => {
  test("every hosted post has a page", async () => {
    const slugs = (await routesOf(FILE)).map((r) => r.params.slug);
    expect(slugs).toEqual(content.posts.filter((p) => p.hosted).map((p) => p.slug));
    expect(slugs.length).toBeGreaterThan(0);
  });

  test("a hosted post renders at blog/<slug>/ with its words", async () => {
    const hosted = [
      {
        ...buildHostedEntry("2026-01-a-post", {
          date: "2026-01-05",
          section: "workshop",
          sub: "builds",
          excerpt: "Short.",
          read: 3,
        }),
        body: "Hello **world**.",
      },
    ];
    const pages = await withCollections({ hosted }, () => import("../../../helpers/pages"));
    const { doc, head } = await pages.renderRoute(FILE, { slug: "a-post" });
    expect(head).toMatch(/<link rel="canonical" href="[^"]+\/blog\/a-post\/">/);
    expect(doc.querySelector("h1")?.textContent).toContain("A post");
    expect(doc.querySelector(".prose strong")?.textContent).toBe("world");
    expect(doc.querySelector(".ph-meta")?.textContent).toContain("3 min read");
    expect(doc.querySelector("#strip-h")).not.toBeNull();
  });

  test("a post brought over says where it first ran and points search engines at the original", async () => {
    const original = "https://medium.com/@someone/a-post";
    const hosted = [
      {
        ...buildHostedEntry("2026-01-a-post", {
          date: "2026-01-05",
          section: "workshop",
          sub: "builds",
          firstRan: { source: "Medium", date: "2022-03-01", url: original },
        }),
        body: "Words.",
      },
      {
        ...buildHostedEntry("2026-01-b-post", {
          date: "2026-01-06",
          section: "workshop",
          sub: "builds",
          firstRan: { source: "Reddit", date: "2021-04-11" },
        }),
        body: "Words.",
      },
    ];
    const pages = await withCollections({ hosted }, () => import("../../../helpers/pages"));
    const moved = await pages.renderRoute(FILE, { slug: "a-post" });
    expect(moved.head).toContain(`<link rel="canonical" href="${original}">`);
    const line = moved.doc.querySelector(".first-ran") as HTMLElement;
    expect(line.textContent).toContain("First published on Medium on March 1, 2022.");
    expect(line.querySelector("a")?.getAttribute("href")).toBe(original);
    const gone = await pages.renderRoute(FILE, { slug: "b-post" });
    expect(gone.head).toMatch(/<link rel="canonical" href="[^"]+\/blog\/b-post\/">/);
    expect(gone.doc.querySelector(".first-ran a")).toBeNull();
  });
});
