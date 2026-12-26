// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A hosted post: the test adds one and renders its page with its details view (cover line, chips,
// Share), words and strip.
import { describe, expect, test } from "vitest";
import { routesOf } from "../../../helpers/pages";
import { withRecords } from "../../../helpers/content";
import { buildHostedEntry } from "../../../helpers/builders";
import { content } from "../../../../src/lib/content";

const FILE = "blog/[slug].astro";

/** A post's words: one text row, as its page.yaml's body gives it. */
const words = (text: string) => ({ blocks: [{ id: "words-b1", type: "text" as const, text }] });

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
          section: "lab",
          sub: "projects",
          summary: "Short.",
          read: 3,
          ...words("Hello **world**."),
        }),
      },
    ];
    const pages = await withRecords({ hosted }, () => import("../../../helpers/pages"));
    const { doc, head } = await pages.renderRoute(FILE, { slug: "a-post" });
    expect(head).toMatch(/<link rel="canonical" href="[^"]+\/blog\/a-post\/">/);
    expect(doc.querySelector("h1")?.textContent).toContain("A post");
    expect(doc.querySelector(".prose strong")?.textContent).toBe("world");
    expect(doc.querySelector(".dv-line")?.textContent).toBe("January 5, 2026 · 3 min read");
    expect([...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim())).toEqual([
      "Lab",
      "Projects",
    ]);
    expect(
      doc.querySelector("[data-share] [data-share-copy]")?.getAttribute("data-share-copy"),
    ).toMatch(/\/blog\/a-post\/$/);
    expect(doc.querySelector("#strip-h")).not.toBeNull();
  });

  test("a post brought over says where it first ran and points search engines at the original", async () => {
    const original = "https://medium.com/@someone/a-post";
    const hosted = [
      {
        ...buildHostedEntry("2026-01-a-post", {
          date: "2026-01-05",
          section: "lab",
          sub: "projects",
          "first ran": `[Medium](${original})`,
          ...words("Words."),
        }),
      },
      {
        ...buildHostedEntry("2026-01-b-post", {
          date: "2026-01-06",
          section: "lab",
          sub: "projects",
          "first ran": "Reddit",
          ...words("Words."),
        }),
      },
    ];
    const pages = await withRecords({ hosted }, () => import("../../../helpers/pages"));
    const moved = await pages.renderRoute(FILE, { slug: "a-post" });
    expect(moved.head).toContain(`<link rel="canonical" href="${original}">`);
    const line = moved.doc.querySelector(".dv-line") as HTMLElement;
    expect(line.textContent?.replace(/\s+/g, " ")).toContain("· First published on Medium");
    expect(line.querySelector("a")?.getAttribute("href")).toBe(original);
    // The link leaves the site and says so; a link preview is told the same address.
    expect(line.querySelector("a .vh")?.textContent).toBe(" (goes to another site)");
    expect(moved.head).toContain(`<meta property="og:url" content="${original}">`);
    const gone = await pages.renderRoute(FILE, { slug: "b-post" });
    expect(gone.head).toMatch(/<link rel="canonical" href="[^"]+\/blog\/b-post\/">/);
    expect(gone.head).toMatch(/<meta property="og:url" content="[^"]+\/blog\/b-post\/">/);
    expect(gone.doc.querySelector(".dv-line")?.textContent).toContain("First published on Reddit");
    expect(gone.doc.querySelector(".dv-line a")).toBeNull();
  });
});
