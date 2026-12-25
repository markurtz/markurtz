// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio in a real browser: Your galleries hold their space from the first paint, and a photo
// opened over its album has its own address, which Back and closing leave as they found it.
import { expect, test } from "../helpers/e2e";

/** A gallery as the client page saves it on this browser. */
const SAVED = [
  {
    token: "a-client.token",
    link: "l1",
    gallery: "alex-sam",
    title: "Alex and Sam",
    date: "2026-06-14",
    count: 4,
    cover: "p1",
  },
];

/** The page's layout shift so far, as the browser counts it. */
const shift = (): Promise<number> =>
  new Promise((done) => {
    let total = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number })[])
        total += e.value;
    }).observe({ type: "layout-shift", buffered: true });
    setTimeout(() => done(total), 500);
  });

test.describe("Studio", { tag: "@sanity" }, () => {
  test("with nothing saved, shows only the one line for clients", async ({ page }) => {
    await page.goto("./studio/");
    await expect(page.locator("[data-saved-list] [data-saved-gallery]")).toHaveCount(0);
    await expect(page.locator("[data-saved-gals]")).toBeHidden();
    await expect(page.locator("[data-saved-none]")).toBeVisible();
  });

  test("a saved gallery shows above the public albums with almost no layout shift", async ({
    page,
  }) => {
    await page.addInitScript((saved) => {
      localStorage.setItem("clients.galleries", saved);
    }, JSON.stringify(SAVED));
    await page.goto("./studio/");
    await expect(page.locator("[data-saved-list] [data-saved-gallery]")).toHaveCount(1);
    expect(await page.evaluate(shift)).toBeLessThan(0.01);
  });

  test("a saved gallery is marked a client gallery, and one whose link was revoked drops out", async ({
    page,
  }) => {
    await page.addInitScript((saved) => {
      localStorage.setItem("clients.galleries", saved);
    }, JSON.stringify(SAVED));
    await page.goto("./studio/");
    const card = page.locator("[data-saved-list] [data-saved-gallery]");
    await expect(card).toHaveCount(1);
    await expect(page.locator("#saved-h")).toHaveText("Your client galleries");
    await expect(card.locator(".saved-lock")).toHaveText("Client gallery");
    // The client server now refuses the link: the next load drops the gallery, and asking
    // opened no session.
    let opened = 0;
    await page.route("**/clients/api/session", (route) => {
      opened++;
      return route.fulfill({ status: 403 });
    });
    await page.route("**/clients/api/alive", (route) => route.fulfill({ status: 403 }));
    await page.reload();
    await expect(card).toHaveCount(0);
    await expect(page.locator("[data-saved-gals]")).toBeHidden();
    await expect(page.locator("[data-saved-none]")).toBeVisible();
    expect(opened).toBe(0);
  });

  test("a photo opened over its album has its own address; Back closes it where it was", async ({
    page,
  }) => {
    await page.goto("./studio/albums/antarctica/");
    const album = page.url();
    await page.locator("[data-lightbox]").first().click();
    await expect(page.locator("dialog.pv")).toBeVisible();
    await expect(page).toHaveURL(/\/studio\/albums\/antarctica\/(01|film)\/$/);
    await page.goBack();
    await expect(page.locator("dialog.pv")).toBeHidden();
    expect(page.url()).toBe(album);
    await page.locator("[data-lightbox]").first().click();
    await page.locator("[data-pv-close]").click();
    await expect(page).toHaveURL(album);
  });
});
