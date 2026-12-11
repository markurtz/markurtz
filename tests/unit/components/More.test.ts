// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A see-all link with its arrow.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("More", { tags: ["sanity"] }, () => {
  test("links with its words and an arrow", async () => {
    const a = (await mountSample("More.astro")).querySelector("a.more") as HTMLElement;
    expect(a.getAttribute("href")).toBe("blog/");
    expect(a.textContent?.trim()).toBe("All posts");
    expect(a.querySelector("svg")).not.toBeNull();
  });
});
