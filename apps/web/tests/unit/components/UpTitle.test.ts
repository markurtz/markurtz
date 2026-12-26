// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A path title's parts: the way up as a relative link, a slash read by nobody, and the page's own
// title, the only part search indexes.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("UpTitle", { tags: ["sanity"] }, () => {
  test("links the way up relatively, then a slash, then the title", async () => {
    const root = await mountSample("UpTitle.astro", {}, "studio/a/1/");
    const a = root.querySelector("a.ph-up") as HTMLElement;
    expect(a.getAttribute("href")).toBe("../../../studio/");
    expect(a.textContent?.trim()).toBe("Studio");
    const sep = root.querySelector(".ph-sep") as HTMLElement;
    expect(sep.textContent?.trim()).toBe("/");
    expect(sep.getAttribute("aria-hidden")).toBe("true");
    expect([...root.children].map((el) => el.className)).toEqual(["ph-up", "ph-sep", "ph-here"]);
  });

  test("search indexes the title alone, and a held fact in it is marked", async () => {
    const root = await mountSample("UpTitle.astro");
    expect(root.querySelector(".ph-up")?.hasAttribute("data-pagefind-ignore")).toBe(true);
    expect(root.querySelector(".ph-sep")?.hasAttribute("data-pagefind-ignore")).toBe(true);
    const here = root.querySelector(".ph-here") as HTMLElement;
    expect(here.hasAttribute("data-pagefind-ignore")).toBe(false);
    expect(here.querySelector(".tbd")?.textContent).toBe("2024");
  });
});
