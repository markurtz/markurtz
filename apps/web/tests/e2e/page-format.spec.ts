// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Pages laid out from their page documents, in a real browser: an album's toolbar counts its photos
// and sorts them, a single photo's page has no About to show, the viewer looks for one, and a
// hosted post reads as written with its sections and its chart. The site's own content is small
// today; the unit and browser tests cover sections, blocks, filters and the About panel with a
// sample record.
import { expect, test } from "../helpers/e2e";

const ALBUM = "./studio/albums/antarctica/";
const POST = "./blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow/";

test.describe("pages from their page documents", { tag: "@sanity" }, () => {
  test("an album's toolbar shows with its count and Sort, and sorting keeps every photo", async ({
    page,
  }) => {
    await page.goto(ALBUM);
    const bar = page.locator("[data-toolbar]");
    await expect(bar).toBeVisible();
    await expect(bar.locator("[data-tb-count]")).toHaveText("1 photo");
    // One photo has nothing to filter by.
    await expect(bar.locator("[data-tb-filter]")).toBeHidden();
    await bar.locator("[data-tb-sort]").selectOption("newest");
    await expect(page.locator(".ptl [data-cell]")).toHaveCount(1);
    await bar.locator("[data-tb-sort]").selectOption("az");
    await expect(page.locator(".ptl")).toHaveClass(/ptl--flat/);
    await bar.locator("[data-tb-search] input").fill("nothing like this");
    await expect(bar.locator("[data-tb-empty]")).toBeVisible();
    await bar.locator("[data-tb-empty] [data-tb-clear]").click();
    await expect(page.locator(".ptl [data-cell]")).toHaveCount(1);
    // With one part, the album shows no tab bar.
    await expect(page.locator(".dv-tabbar")).toHaveCount(0);
  });

  test("the viewer looks for the photo's About and hides its button when the page has none", async ({
    page,
  }) => {
    await page.goto(ALBUM);
    await page.locator(".ptl [data-lightbox]").first().click();
    const about = page.locator("dialog.pv [data-pv-about]");
    await expect(about).toBeVisible();
    await about.click();
    await expect(about).toBeHidden();
    await expect(page.locator("dialog.about")).toHaveCount(0);
  });

  test("a hosted post reads as written: its sections, its code and its chart", async ({ page }) => {
    await page.goto(POST);
    const words = page.locator(".dv-after .prose");
    await expect(words.locator("h2")).toHaveText([
      "The cost of non-Pythonic design",
      "A failure to integrate",
      "What's next?",
    ]);
    await expect(words.locator("h2").first()).toHaveAttribute(
      "id",
      "the-cost-of-non-pythonic-design",
    );
    await expect(words.locator("pre")).toHaveCount(2);
    const chart = words.locator("img").first();
    await expect(chart).toHaveAttribute("alt", /stacked bar chart/);
    expect(await chart.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator("[data-toolbar]")).toHaveCount(0);
  });
});
