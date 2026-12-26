// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Pages laid out from their page documents, in a real browser: an album's toolbar counts its photos
// and sorts them, a single photo's page has no About to show, nor does the viewer, and a
// hosted post reads as written with its sections and its chart. The real albums are too small for
// sections, filters or a slideshow, so a sample album (tests/fixtures/page-sample.snap, kept equal
// to the components by PageTimeline's unit test) stands in for Antarctica's page to show those.
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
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

  test("the viewer shows no About button when the photo's page has none", async ({ page }) => {
    await page.goto(ALBUM);
    await page.locator(".ptl [data-lightbox]").first().click();
    await expect(page.locator("dialog.pv [data-pos]")).toBeVisible();
    await expect(page.locator("dialog.pv [data-pv-about]")).toBeHidden();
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
    const chart = words.locator("img:not(.pic-blur)").first();
    await expect(chart).toHaveAttribute("alt", /stacked bar chart/);
    expect(await chart.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator("[data-toolbar]")).toHaveCount(0);
  });
});

/**
 * Puts the sample album in Antarctica's page, in place of its own, and answers its photos' pages
 * with the About of photo 3, so the viewer finds one.
 */
const withSample = async (page: Page): Promise<void> => {
  const snap = await readFile(new URL("../fixtures/page-sample.snap", import.meta.url), "utf8");
  const [album, about] = snap.split("<!-- about -->") as [string, string];
  await page.route("**/studio/albums/antarctica/", async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(
      /(<article class="trip">)[\s\S]*?(<\/article>)/,
      (_, open: string, close: string) => `${open}${album}${close}`,
    );
    await route.fulfill({ response, body: html });
  });
  await page.route("**/studio/albums/antarctica/0*/", (route) =>
    route.fulfill({ contentType: "text/html", body: `<!doctype html><body>${about}</body>` }),
  );
};

test.describe("a sample album", { tag: "@sanity" }, () => {
  test("filtering by a tag keeps its section's row, and clearing brings every row back", async ({
    page,
  }) => {
    await withSample(page);
    await page.goto(ALBUM);
    const bar = page.locator("[data-toolbar]");
    await expect(bar.locator("[data-tb-count]")).toHaveText("5 photos");
    const rows = page.locator(".ptl section[data-moment]:visible");
    await expect(rows).toHaveCount(2);
    await expect(page.locator("#kayaking")).toContainText("Kayaking");
    // Its blocks sit in its row: the words it starts with and the route it ends with.
    const start = page.locator("#kayaking #start");
    await expect(start).toContainText("Into the boats, with the map at hand.");
    // Its link reads in its line, not as a photo's tile.
    await expect(start.locator("a")).toHaveCSS("display", "inline");
    expect(await start.locator("p").evaluate((p) => p.getClientRects().length)).toBe(1);
    await expect(page.locator("#kayaking #route")).toContainText("Ushuaia");
    await bar.locator("[data-tb-filter] summary").click();
    await bar.locator('button[data-f="scene"][data-v="Kayaking"]').click();
    await expect(bar.locator("[data-tb-count]")).toHaveText("3 of 5 photos");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("id", "kayaking");
    await expect(page.locator(".ptl [data-cell^='i:']:visible")).toHaveCount(3);
    await bar.locator("[data-tb-pop-count] ~ [data-tb-clear]").click();
    await expect(bar.locator("[data-tb-count]")).toHaveText("5 photos");
    await expect(rows).toHaveCount(2);
  });

  for (const width of [390, 1280])
    test(`a section with the row look keeps its photos on one line that scrolls, ${width} wide`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await withSample(page);
      await page.goto(ALBUM);
      const row = page.locator("#kayaking .pgrid");
      await page.locator("#kayaking").evaluate((el) => el.setAttribute("data-look", "row"));
      const cells = row.locator("> li");
      await expect(cells).toHaveCount(5);
      const tops = await cells.evaluateAll((all) => all.map((el) => (el as HTMLElement).offsetTop));
      expect(new Set(tops).size).toBe(1);
      const room = await row.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(room).toBeGreaterThan(0);
      await row.scrollIntoViewIfNeeded();
      await row.evaluate((el) => el.scrollTo(el.scrollWidth, 0));
      await expect(cells.last()).toBeInViewport();
    });

  test("the top's covers take turns once, then the first stays", async ({ page }) => {
    await page.clock.install();
    await withSample(page);
    await page.goto(ALBUM);
    const slides = page.locator("[data-slides] .dv-slide");
    await expect(slides).toHaveCount(2);
    await expect(page.locator("[data-slides] .dv-slide.is-on")).toHaveCount(0);
    await page.clock.runFor(6000);
    await expect(slides.nth(0)).toHaveClass(/is-on/);
    await page.clock.runFor(6000);
    await expect(slides.nth(1)).toHaveClass(/is-on/);
    await expect(slides.nth(0)).not.toHaveClass(/is-on/);
    await page.clock.runFor(6000);
    await expect(page.locator("[data-slides] .dv-slide.is-on")).toHaveCount(0);
    // And there it stops.
    await page.clock.runFor(30_000);
    await expect(page.locator("[data-slides] .dv-slide.is-on")).toHaveCount(0);
  });

  test("a photo's About opens over the viewer with what its page tells", async ({ page }) => {
    await withSample(page);
    await page.goto(ALBUM);
    await page.locator('.ptl [data-cell="i:3"] [data-lightbox]').click();
    const button = page.locator("dialog.pv [data-pv-about]");
    await expect(button).toBeVisible();
    await button.click();
    const about = page.locator("dialog.pv dialog.about");
    await expect(about).toBeVisible();
    await expect(about.locator("h2")).toHaveText("About this photo");
    await expect(about.locator("dd").first()).toHaveText("Penguin");
    await expect(about.locator("svg.pmap")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(about).toBeHidden();
    await expect(page.locator("dialog.pv")).toBeVisible();
  });
});
