// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Blog's three lists: a post is in Posts unless it says otherwise, and each list has its address.
import { describe, expect, test } from "vitest";
import { content, type Post } from "../../../src/lib/content";
import { blogListOf, blogListPath, BLOG_LISTS, postsIn } from "../../../src/lib/items";

describe("Blog's lists", { tags: ["sanity"] }, () => {
  test("a post is in Posts unless it names another list", () => {
    expect(blogListOf({})).toBe("posts");
    expect(blogListOf({ list: "notes" })).toBe("notes");
    const posts = [
      { title: "a", list: "explainers" },
      { title: "b" },
      { title: "c", list: "notes" },
    ] as unknown as Post[];
    expect(BLOG_LISTS.map((l) => postsIn(l, posts).map((p) => p.title))).toEqual([
      ["b"],
      ["a"],
      ["c"],
    ]);
  });

  test("Posts is at blog/, the others under it, and every real post is in Posts for now", () => {
    expect(BLOG_LISTS.map(blogListPath)).toEqual(["blog/", "blog/explainers/", "blog/notes/"]);
    expect(postsIn("posts")).toHaveLength(content.posts.length);
  });
});
