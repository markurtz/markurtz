// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The monogram and name, linking home from any page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { siteConfig } from "../../../src/site.config";

describe("Lockup", { tags: ["sanity"] }, () => {
  test("links home relatively and names the site", async () => {
    const a = (await mountSample("Lockup.astro", {}, "professional/software/")).querySelector(
      "a.lockup",
    ) as HTMLElement;
    expect(a.getAttribute("href")).toBe("../../");
    expect(a.querySelector(".vh")?.textContent).toBe(siteConfig.name);
    expect(a.querySelector('[aria-hidden="true"] .lockup-k')).not.toBeNull();
    expect(a.querySelector("[aria-label]")).toBeNull();
    expect(a.querySelector("img")?.getAttribute("alt")).toBe("");
  });
});
