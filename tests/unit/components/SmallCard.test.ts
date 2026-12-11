// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The small card (components map row 7): linked, or plain text for a coming-soon placeholder.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("SmallCard", { tags: ["sanity"] }, () => {
  test("links its title", async () => {
    const c = (await mountSample("SmallCard.astro")).querySelector("article.sc") as HTMLElement;
    expect(c.querySelector("a")?.getAttribute("href")).toMatch(/^workshop\//);
  });

  test("a placeholder with no link is text only", async () => {
    const c = (
      await mountSample("SmallCard.astro", { card: { eye: "Soon", title: "Later" } })
    ).querySelector("article.sc") as HTMLElement;
    expect(c.querySelector("a")).toBeNull();
    expect(c.querySelector(".sc-t")?.textContent?.trim()).toBe("Later");
  });
});
