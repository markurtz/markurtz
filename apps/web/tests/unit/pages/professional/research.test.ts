// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Research: a hosted paper links to its PDF on the media host.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/research.astro";

describe("professional/research.astro", { tags: ["sanity"] }, () => {
  test("a hosted paper links its PDF on the media host", async () => {
    expect((await renderRoute(FILE)).body).toMatch(
      /<a class="stretch" href="https:\/\/[^"]+\/professional\/research\/bluetooth-occupancy-2016\/01\/[0-9a-f]{8}\/bluetooth-occupancy-dynamics-2016\.pdf">/,
    );
  });

  test("lists every paper", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll(".rail article.rc").length).toBeGreaterThan(5);
  });

  test("sits under Professional's tabs with its own title, and LinkedIn and GitHub as buttons", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Research");
    expect(doc.querySelector(".ph-up")).toBeNull();
    expect(doc.querySelector(".tab-band [aria-current=page]")?.textContent?.trim()).toMatch(
      /^Research\d+$/,
    );
    const buttons = [...doc.querySelectorAll("header.ph a.btn")] as HTMLAnchorElement[];
    expect(buttons.map((a) => a.textContent?.trim().split(/\s/)[0])).toEqual([
      "LinkedIn",
      "GitHub",
    ]);
    expect(buttons[1]?.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "GitHub")?.url,
    );
    expect(buttons.every((a) => a.getAttribute("target") === "_blank")).toBe(true);
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});
