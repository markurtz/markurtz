// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A hosted post (pages map row 10): none is hosted yet, so the test adds one and renders its page
// with its header, words and strip.
import { describe, expect, test } from "vitest";
import { routesOf } from "../../../support/pages";
import { withCollections } from "../../../support/content";
import { buildHostedEntry } from "../../../support/builders";

const FILE = "blog/[slug].astro";

describe("blog/[slug].astro", { tags: ["sanity"] }, () => {
  test("there is no hosted post yet", async () => {
    expect(await routesOf(FILE)).toEqual([]);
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
    const pages = await withCollections({ hosted }, () => import("../../../support/pages"));
    const { doc, head } = await pages.renderRoute(FILE, { slug: "a-post" });
    expect(head).toMatch(/<link rel="canonical" href="[^"]+\/blog\/a-post\/">/);
    expect(doc.querySelector("h1")?.textContent).toContain("A post");
    expect(doc.querySelector(".prose strong")?.textContent).toBe("world");
    expect(doc.querySelector(".ph-meta")?.textContent).toContain("3 min read");
    expect(doc.querySelector("#strip-h")).not.toBeNull();
  });
});
