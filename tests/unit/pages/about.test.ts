// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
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

  test("has a contact line pointing to LinkedIn", async () => {
    const { doc } = await renderRoute(FILE);
    const a = doc.querySelector(".about-contact a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "LinkedIn")?.url,
    );
    expect(a.querySelector(".ext")).not.toBeNull();
  });
});
