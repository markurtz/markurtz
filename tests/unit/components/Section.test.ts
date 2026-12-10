// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A section: its heading, intro and see-all link when it has them, then its body.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("Section", { tags: ["sanity"] }, () => {
  test("shows its heading, intro, link and body", async () => {
    const s = (await mountSample("Section.astro")).querySelector("section") as HTMLElement;
    expect(s.getAttribute("aria-labelledby")).toBe("s");
    expect(s.querySelector("h2#s")?.textContent?.trim()).toBe("Section");
    expect(s.querySelector(".section-intro")?.textContent?.trim()).toBe("Intro");
    expect(s.querySelector("a.more")?.getAttribute("href")).toBe("blog/");
    expect(s.querySelector(".frame > p")?.textContent).toBe("Body");
  });

  test("a bare section has no intro or link", async () => {
    const s = (
      await mountSample("Section.astro", { intro: undefined, more: undefined, cls: "x" })
    ).querySelector("section") as HTMLElement;
    expect(s.className).toBe("section x");
    expect(s.querySelector(".section-intro")).toBeNull();
    expect(s.querySelector("a.more")).toBeNull();
  });
});
