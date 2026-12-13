// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One of Blog's lists: its posts under the switch, or one quiet line while it has none.
import { describe, expect, test } from "vitest";
import { pageCopy } from "../../../src/lib/content";
import { mountSample } from "../../helpers/components";

describe("BlogListPage", { tags: ["sanity"] }, () => {
  test("an empty list says so under the switch and links to the posts", async () => {
    const root = await mountSample("BlogListPage.astro");
    expect(root.querySelector(".list-h")?.textContent?.trim()).toBe("Notes");
    expect(root.querySelector(".view-switch [aria-current=page]")?.textContent?.trim()).toBe(
      "Notes",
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

  test("Posts lists every post that isn't an explainer or a note, under the switch", async () => {
    const root = await mountSample(
      "BlogListPage.astro",
      { list: "posts", copy: pageCopy("blog") },
      "blog/",
    );
    expect(root.querySelector(".list-h")?.textContent?.trim()).toBe("Posts");
    expect(root.querySelectorAll(".view-switch a")).toHaveLength(3);
    expect(root.querySelector(".empty-state")).toBeNull();
    expect(root.querySelectorAll("article").length).toBeGreaterThan(20);
  });
});
