// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One message, centered: the drawing, a short line, the title, one line and the ways onward.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("MessageView", { tags: ["sanity"] }, () => {
  test("shows the drawing, the title as the page's h1, its line and the ways onward", async () => {
    const box = (await mountSample("MessageView.astro")).querySelector(
      ".center-page",
    ) as HTMLElement;
    expect(box.querySelector(".edge-art")?.getAttribute("data-page-art")).toBe("link-expired");
    expect(box.querySelector(".ph-trail")?.textContent).toContain("Studio");
    expect(box.querySelector("h1.h1")?.textContent).toBe("Gone, but not lost");
    expect(box.querySelector(".lede")?.textContent).toBe(
      "Ask whoever sent it to you for a new one.",
    );
    expect(box.querySelector(".actions a")?.getAttribute("href")).toBe("studio/");
  });

  test("inside a page with its own title it heads itself with an h2, with no drawing", async () => {
    const box = (
      await mountSample("MessageView.astro", { level: 2, art: undefined, kicker: undefined })
    ).querySelector(".center-page") as HTMLElement;
    expect(box.querySelector("h1")).toBeNull();
    expect(box.querySelector("h2.h1")?.textContent).toBe("Gone, but not lost");
    expect(box.querySelector(".edge-art")).toBeNull();
    expect(box.querySelector(".ph-trail")).toBeNull();
  });
});
