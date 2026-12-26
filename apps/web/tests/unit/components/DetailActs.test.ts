// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What follows a detail page's title: its chips, then its own buttons and Share in one row, and no
// row when the page has neither.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("DetailActs", { tags: ["sanity"] }, () => {
  test("the chips come first, then the page's buttons and Share in one row", async () => {
    const root = await mountSample("DetailActs.astro");
    expect(root.querySelector("ul")?.getAttribute("aria-label")).toBe("About this album");
    const acts = root.querySelector(".dv-acts") as HTMLElement;
    expect(root.querySelector("ul")?.compareDocumentPosition(acts)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect([...acts.children].map((el) => el.className)).toEqual(["btn", "share"]);
    expect(acts.querySelector("a.btn")?.getAttribute("href")).toBe("https://example.com/plans");
  });

  test("with no buttons and nothing to share there is no row", async () => {
    const root = await mountSample("DetailActs.astro", { actions: "", share: undefined });
    expect(root.querySelector(".dv-acts")).toBeNull();
    expect(root.querySelector("ul")).not.toBeNull();
  });
});
