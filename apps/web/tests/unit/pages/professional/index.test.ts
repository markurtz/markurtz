// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Professional: its own page leads the section's tabs, then a count line and a jump row over the
// roles and schools, with LinkedIn and GitHub as the page's buttons.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { content } from "../../../../src/lib/content";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/index.astro";

describe("professional/index.astro", { tags: ["sanity"] }, () => {
  test("leads its tabs, then counts the roles and schools and jumps to each section", async () => {
    const { doc } = await renderRoute(FILE);
    const band = doc.querySelector("nav.tab-band") as HTMLElement;
    expect(band.querySelector(".tab-lead a")?.getAttribute("aria-current")).toBe("page");
    expect([...band.querySelectorAll("a")].map((a) => a.textContent?.trim())).toEqual([
      "Professional",
      `Software${content.software.length}`,
      `Research${content.research.length}`,
      `Speaking${content.talks.length}`,
    ]);
    expect(doc.querySelector(".tab-sum .count")?.textContent?.trim()).toBe(
      `${content.roles.length} roles, ${content.education.length} schools`,
    );
    expect(
      [...doc.querySelectorAll(".tab-sum nav.jump a")].map((a) => a.getAttribute("href")),
    ).toEqual(["#exp-h", "#edu-h"]);
    expect(doc.querySelectorAll(".roles .role").length).toBeGreaterThan(4);
    expect(doc.querySelector(".ph-trail")).toBeNull();
    // Its tabs switch in place, with Astro's page transitions.
    expect(
      doc.querySelector('meta[name="astro-view-transitions-enabled"]')?.getAttribute("content"),
    ).toBe("true");
  });

  test("its buttons open LinkedIn and GitHub in a new tab, marked as going elsewhere", async () => {
    const { doc } = await renderRoute(FILE);
    const buttons = [...doc.querySelectorAll("header.ph a.btn")] as HTMLAnchorElement[];
    expect(buttons.map((a) => a.textContent?.trim().split(/\s/)[0])).toEqual([
      "LinkedIn",
      "GitHub",
    ]);
    for (const [i, name] of ["LinkedIn", "GitHub"].entries()) {
      const a = buttons[i] as HTMLAnchorElement;
      expect(a.getAttribute("href")).toBe(siteConfig.profiles.find((p) => p.name === name)?.url);
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener");
      expect(a.querySelector(".ext")).not.toBeNull();
    }
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});
