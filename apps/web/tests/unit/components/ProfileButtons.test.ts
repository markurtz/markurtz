// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Professional's two page-top buttons: LinkedIn and GitHub, each opening in a new tab.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { siteConfig } from "../../../src/site.config";

describe("ProfileButtons", { tags: ["sanity"] }, () => {
  test("links LinkedIn then GitHub in a new tab, each with its icon and the external mark", async () => {
    const links = [...(await mountSample("ProfileButtons.astro")).querySelectorAll("a.btn")];
    expect(links.map((a) => a.textContent?.trim().split(/\s/)[0])).toEqual(["LinkedIn", "GitHub"]);
    for (const a of links) {
      const profile = siteConfig.profiles.find((p) => a.textContent?.trim().startsWith(p.name));
      expect(a.getAttribute("href")).toBe(profile?.url);
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener");
      expect(a.querySelector("svg")).not.toBeNull();
      expect(a.querySelector(".ext")).not.toBeNull();
    }
  });
});
