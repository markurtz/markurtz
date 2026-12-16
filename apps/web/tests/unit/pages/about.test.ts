// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// About: its prose from src/content/pages/en/about.md.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { siteConfig } from "../../../src/site.config";

const FILE = "about.astro";

describe("about.astro", { tags: ["sanity"] }, () => {
  test("shows its prose", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("main p").length).toBeGreaterThan(1);
  });

  test("has a Get in touch button under the title, pointing to LinkedIn", async () => {
    const { doc } = await renderRoute(FILE);
    const a = doc.querySelector(".ph .btn") as HTMLAnchorElement;
    expect(a.textContent).toContain("Get in touch");
    expect(a.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "LinkedIn")?.url,
    );
    expect(a.querySelector(".ext")).not.toBeNull();
  });

  test("lists every profile as a card chip that names Mark as its owner", async () => {
    const { doc } = await renderRoute(FILE);
    const chips = [...doc.querySelectorAll<HTMLAnchorElement>("a.chip--card")];
    expect(chips.map((c) => c.getAttribute("href"))).toEqual(siteConfig.profiles.map((p) => p.url));
    for (const c of chips) expect(c.getAttribute("rel")).toBe("me noopener");
    const scholar = chips.find((c) => c.textContent?.includes("Google Scholar"));
    expect(scholar?.querySelector("small")?.textContent).toMatch(/\d+ papers · [\d.]+K? citations/);
  });
});
