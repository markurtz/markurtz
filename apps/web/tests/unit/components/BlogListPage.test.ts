// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One of Blog's lists: Blog's tabs, then its posts or one quiet line while it has none.
import { describe, expect, onTestFinished, test } from "vitest";
import { content, pageCopy, type Post } from "../../../src/lib/content";
import { mountSample } from "../../helpers/components";

describe("BlogListPage", { tags: ["sanity"] }, () => {
  test("an empty list says so under the tabs and links to the posts", async () => {
    const root = await mountSample("BlogListPage.astro");
    expect(root.querySelector(".tab-band [aria-current=page]")?.textContent?.trim()).toMatch(
      /^Notes/,
    );
    expect(root.querySelector(".empty-state-h")?.textContent).toBe("No notes posted right now.");
  });

  test("Explainers says its own line when empty", async () => {
    const root = await mountSample(
      "BlogListPage.astro",
      { list: "explainers", copy: pageCopy("explainers") },
      "blog/explainers/",
    );
    expect(root.querySelector(".empty-state-h")?.textContent).toBe(
      "No explainers posted right now.",
    );
  });

  test.each([
    ["a list with posts", { list: "posts", copy: pageCopy("blog") }, "blog/"],
    ["an empty list", {}, "blog/notes/"],
  ])("%s shows the line and the buttons its page gives the header", async (_, props, path) => {
    const root = await mountSample("BlogListPage.astro", props, path, {
      meta: '<a href="feed.xml">The feed</a>',
      actions: '<a class="btn" href="x/">Go</a>',
    });
    const header = root.querySelector(".ph, header") as HTMLElement;
    expect(header.querySelector('a[href="feed.xml"]')?.textContent).toBe("The feed");
    expect(header.querySelector('a.btn[href="x/"]')?.textContent).toBe("Go");
  });

  test("Posts with nothing posted says so in its own words, with no link to itself", async () => {
    const posts = content.posts as Post[];
    const kept = posts.splice(0);
    onTestFinished(() => {
      posts.push(...kept);
    });
    const root = await mountSample(
      "BlogListPage.astro",
      { list: "posts", copy: { ...pageCopy("blog"), title: "Blog ⟦guess⟧" } },
      "blog/",
    );
    expect(root.querySelector(".empty-state-h")?.textContent).toBe("Nothing posted right now.");
    expect(root.querySelector(".empty-state-a")).toBeNull();
    expect(root.querySelector("section.section--list")?.getAttribute("aria-label")).toBe(
      "Blog guess",
    );
  });

  test("Posts lists every post that isn't an explainer or a note, under the tabs", async () => {
    const root = await mountSample(
      "BlogListPage.astro",
      { list: "posts", copy: pageCopy("blog") },
      "blog/",
    );
    expect(root.querySelectorAll(".tab-band a")).toHaveLength(3);
    expect(root.querySelector(".tab-band [aria-current=page]")?.textContent?.trim()).toMatch(
      /^Posts/,
    );
    expect(root.querySelector(".empty-state:not([data-empty])")).toBeNull();
    expect(root.querySelectorAll("article").length).toBeGreaterThan(20);
  });
});
