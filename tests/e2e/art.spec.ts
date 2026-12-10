// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art in a real page (browser map row 11, art scripts map test 15): every page that shows art
// draws it with no console error, and with reduced motion it shows the finished still.
import { expect, sitemapPages, test } from "../support/e2e";

/** One page with each kind of art: page tops, cards and doors. */
const ART_PAGES = ["", "professional/", "workshop/", "studio/", "blog/", "about/"].filter((p) =>
  sitemapPages().includes(p),
);

test.describe("the art", { tag: "@sanity" }, () => {
  for (const path of ART_PAGES)
    test(`/${path} draws its art with no console error`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.goto(`./${path}`);
      const hosts = page.locator("[data-page-art]");
      test.skip((await hosts.count()) === 0, "no art on this page");
      await expect(hosts.first().locator("svg")).toBeVisible();
      expect(errors).toEqual([]);
    });

  test("with reduced motion the page top shows its finished still", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./professional/");
    const svg = page.locator("[data-page-art] svg").first();
    await expect(svg).toBeVisible();
    const first = await svg.innerHTML();
    await page.waitForTimeout(600);
    expect(await svg.innerHTML()).toBe(first);
  });
});
