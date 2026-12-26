// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site at phone size, in the phone project only (playwright.config.ts): the menu opens and
// closes, no page scrolls sideways, the skip link moves focus to the content, and with the keyboard
// alone Escape closes the More menu, then the photo viewer, each time returning focus to where it
// was.
import { expect, sitemapPages, test } from "../helpers/e2e";

/** A pixel of rounding a browser may leave at a page's edge. */
const ROUNDING = 1;

test.describe("at phone size", { tag: ["@sanity", "@phone"] }, () => {
  // One test a page, none of which depends on another.
  test.describe.configure({ mode: "parallel" });

  test("the menu opens from its button and closes again", async ({ page }) => {
    await page.goto("./");
    const menu = page.locator("#menu");
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("link", { name: "Studio", exact: true })).toBeVisible();
    await menu.getByRole("button", { name: "Close menu" }).click();
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  for (const path of sitemapPages())
    test(`/${path} does not scroll sideways`, async ({ page }) => {
      await page.goto(`./${path}`);
      const [scroll, view] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(scroll).toBeLessThanOrEqual((view as number) + ROUNDING);
    });

  test("the skip link is the first stop and moves focus to the content", async ({ page }) => {
    await page.goto("./professional/");
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip-link")).toBeFocused();
    await expect(page.locator(".skip-link")).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => document.querySelector("#main")?.contains(document.activeElement)),
    ).toBe(true);
  });

  test("Escape closes the More menu, then the viewer, and focus returns each time", async ({
    page,
  }) => {
    await page.goto("./studio/albums/antarctica/");
    const photo = page.locator("[data-lightbox]").first();
    await photo.focus();
    await page.keyboard.press("Enter");
    const viewer = page.locator("dialog.pv");
    await expect(viewer).toBeVisible();
    const more = viewer.locator("[data-more]");
    await more.focus();
    await page.keyboard.press("Enter");
    const menu = page.locator(".tile-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(viewer).toBeVisible();
    await expect(more).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(photo).toBeFocused();
  });
});
