// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client portal as a client uses it, in a browser against the real Worker: open a link, look,
// filter, share, download, forget; then open a share as the person it was sent to.
import { keys } from "@markurtz/media-contract/gallery";
import type { Page } from "@playwright/test";
import { axeViolations, expect, THEMES, watchCsp } from "../../apps/web/tests/helpers/e2e";
import { PER_PART, PHOTOS, shareFrom, test } from "../helpers/e2e";

const photos = "li[data-photo]:visible";

test.describe("a client link", () => {
  test(
    "opens its gallery from the Worker, with its pictures loaded and no CSP violation",
    { tag: ["@smoke"] },
    async ({ page, open }) => {
      const csp = await watchCsp(page);
      await open();
      await expect(page.locator("[data-title]")).toHaveText("Alex and Sam");
      await expect(page).toHaveURL(/\/clients\/$/);
      await expect(page.locator(photos)).toHaveCount(PHOTOS);
      const img = page.locator("li[data-photo] img").first();
      await expect
        .poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth))
        .toBeGreaterThan(0);
      await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
      expect(await csp()).toEqual([]);
    },
  );

  for (const theme of THEMES)
    test(`the ${theme} gallery passes axe`, { tag: ["@sanity"] }, async ({ page, open }) => {
      await page.emulateMedia({ colorScheme: theme });
      await open();
      expect(await axeViolations(page)).toEqual([]);
    });

  test("filters and searches", { tag: ["@sanity"] }, async ({ page, open }) => {
    await open();
    await page.locator("[data-tb-filter] summary").click();
    await page.locator('.cg-pop .chip[data-v="Candid"]').click();
    await expect(page.locator(photos)).toHaveCount(PHOTOS / 2);
    await expect(page.locator("[data-share-view]")).toHaveText(`Share these ${PHOTOS / 2}`);
    await page.locator("#cg-q").fill("ceremony");
    await expect(page.locator(photos)).toHaveCount(PER_PART / 2);
    await page.locator("#cg-q").fill("nothing like this");
    await page.locator("[data-tb-empty] [data-tb-clear]").click();
    await expect(page.locator(photos)).toHaveCount(PHOTOS);
  });

  test(
    "downloads a photo under its own name from its menu, and the whole gallery as the zip picked",
    { tag: ["@sanity"] },
    async ({ page, open }) => {
      await open();
      const tile = page.locator('li[data-photo="p2"]');
      await tile.hover();
      // A photo's button opens its menu of downloads; Screen is the full-size JPEG.
      await tile.locator("[data-photo-dl]").click();
      const one = page.waitForEvent("download");
      await page.locator('[data-dl-menu] [data-dl="screen"]').click();
      const photo = await one;
      expect(photo.suggestedFilename()).toBe("IMG_2.jpg");
      expect(await photo.failure()).toBeNull();
      // Download all asks Share or Screen, never Print, and takes that zip.
      await page.locator("[data-download-view]").click();
      await expect(page.locator("[data-dl-menu] a[data-dl]:visible")).toHaveCount(2);
      const all = page.waitForEvent("download");
      await page.locator('[data-dl-menu] [data-dl="share"]').click();
      expect((await all).suggestedFilename()).toMatch(/-2048\.zip$/);
    },
  );

  for (const theme of THEMES)
    test(
      `a selection's download menu can be read in ${theme}`,
      { tag: ["@sanity"] },
      async ({ page, open }) => {
        await page.emulateMedia({ colorScheme: theme });
        await open();
        await page.locator("[data-select]").click();
        await page.locator('li[data-photo="p2"] .pick').click();
        await page.locator("[data-sel-download]").click();
        await expect(page.locator("[data-dl-menu]")).toBeVisible();
        await expect(page.locator('[data-dl-menu] a[data-dl="share"]')).toBeFocused();
        expect(await axeViolations(page)).toEqual([]);
      },
    );

  test(
    "an HDR photo's tile offers HDR screens its HDR grid copy, and its menu says HDR",
    { tag: ["@sanity"] },
    async ({ page, open }) => {
      await open();
      const source = page.locator('li[data-photo="p2"] picture > source');
      await expect(source).toHaveAttribute("media", "(dynamic-range: high)");
      // The portal's own cookie gets it, as the browser would on an HDR screen.
      const hdr = await page.evaluate(
        async (src) => {
          const res = await fetch(src);
          return [res.status, res.headers.get("content-type")];
        },
        (await source.getAttribute("srcset")) as string,
      );
      expect(hdr).toEqual([200, "image/jpeg"]);
      await expect(page.locator('li[data-photo="p1"] picture')).toHaveCount(0);
      const lines = page.locator("[data-dl-menu] a[data-dl]:visible small:visible");
      await page.locator('li[data-photo="p2"]').hover();
      await page.locator('li[data-photo="p2"] [data-photo-dl]').click();
      await expect(lines).toHaveText([
        "A smaller JPEG for messages and social media. HDR on phones that show it.",
        "The full-size JPEG, for screens and print shops. HDR on screens that show it.",
        "A 16-bit TIFF for high-end printing.",
      ]);
      await page.keyboard.press("Escape");
      await page.locator('li[data-photo="p1"]').hover();
      await page.locator('li[data-photo="p1"] [data-photo-dl]').click();
      await expect(lines).toHaveText([
        "A smaller JPEG for messages and social media.",
        "The full-size JPEG, for screens and print shops.",
      ]);
    },
  );

  test(
    "a selection offers Print only when every photo has a print file, and says how many do",
    { tag: ["@sanity"] },
    async ({ page, open }) => {
      await open();
      const choices = page.locator("[data-dl-menu] a[data-dl]:visible");
      const note = page.locator("[data-dl-note]");
      await page.locator("[data-select]").click();
      await page.locator('li[data-photo="p2"] .pick').click();
      await page.locator('li[data-photo="p3"] .pick').click();
      await page.locator("[data-sel-download]").click();
      await expect(choices).toHaveCount(3);
      await expect(note).toBeHidden();
      const tif = page.waitForEvent("download");
      await page.locator('[data-dl-menu] [data-dl="print"]').click();
      expect((await tif).suggestedFilename()).toMatch(/^IMG_[23]\.tif$/);
      await page.locator('li[data-photo="p4"] .pick').click();
      await page.locator("[data-sel-download]").click();
      await expect(choices).toHaveCount(2);
      await expect(page.locator('[data-dl-menu] [data-dl="print"]')).toBeHidden();
      await expect(note).toHaveText("2 of these 3 photos have a print file.");
      // Any HDR photo in the set gives its lines the HDR words.
      await expect(
        page.locator("[data-dl-menu] a[data-dl]:visible small:visible").first(),
      ).toHaveText("A smaller JPEG for messages and social media. HDR on phones that show it.");
    },
  );

  test("a view-only link offers no download", { tag: ["@sanity"] }, async ({ page, open }) => {
    await open("wedding", { download: false });
    await expect(page.locator("[data-download-view]")).toBeHidden();
    await expect(page.locator("[data-photo-dl]:visible")).toHaveCount(0);
    await page.locator("[data-share-view]").click();
    await expect(page.locator("[data-sheet]")).toBeVisible();
    await expect(page.locator("[data-sheet-dl]")).toBeHidden();
  });

  test(
    "a link that doesn't work lands on one page",
    { tag: ["@sanity"] },
    async ({ page, portal }) => {
      await page.goto(new URL("/studio/clients/#not.a-link", portal.url).href);
      await expect(page).toHaveURL(/\/link-expired\/$/);
      await page.goto(new URL("/s/not-a-link", portal.url).href);
      await expect(page).toHaveURL(/\/link-expired\/$/);
    },
  );
});

test.describe("when something is wrong", { tag: ["@sanity"] }, () => {
  test("the skip link stays in the gallery", async ({ page, open }) => {
    await open();
    await page.goto(new URL("#main", page.url()).href);
    await expect(page.locator(photos)).toHaveCount(PHOTOS);
    await expect(page).toHaveURL(/\/clients\/#main$/);
  });

  test("a link opened with no connection can be tried again", async ({ page, portal }) => {
    await page.route("**/clients/api/session", (route) => route.abort());
    await page.goto((await portal.link("wedding", true)).href);
    await expect(page.locator("[data-view='retry']")).toBeVisible();
    await page.unroute("**/clients/api/session");
    await page.locator("[data-retry]").click();
    await expect(page.locator(photos)).toHaveCount(PHOTOS);
    await expect(page).toHaveURL(/\/clients\/$/);
  });

  test("a gallery with no zip downloads photo by photo, without leaving the page", async ({
    page,
    open,
    portal,
  }) => {
    const zip = keys.zip("engagement", "screen");
    await portal.env.PHOTOS.delete(zip);
    await open("engagement");
    const one = page.waitForEvent("download");
    await page.locator("[data-download-view]").click();
    await page.locator('[data-dl-menu] [data-dl="screen"]').click();
    expect((await one).suggestedFilename()).toBe("IMG_1.jpg");
    await expect(page.locator("[data-title]")).toBeVisible();
    await portal.env.PHOTOS.put(zip, "a screen zip");
  });

  for (const theme of THEMES)
    test(`"Delete for good?" can be read in ${theme}`, async ({ page, open }) => {
      await page.emulateMedia({ colorScheme: theme });
      await open();
      await shareFrom(page, "[data-share-view]");
      await page.locator("[data-open-links]").click();
      await page.locator("[data-delete-link]").click();
      expect(await axeViolations(page)).toEqual([]);
    });
});

test.describe("your galleries", { tag: ["@sanity"] }, () => {
  test("Studio lists the galleries opened here, and forgets them", async ({
    page,
    open,
    portal,
  }) => {
    await open();
    await expect(page.locator("[data-toast]")).toHaveText(
      "Saved on this browser. Forget it from Studio.",
    );
    await open("engagement");
    // With several saved, the client page goes to Studio, which lists them.
    await page.goto(new URL("/studio/clients/", portal.url).href);
    await expect(page).toHaveURL(/\/studio\/$/);
    const cards = page.locator("[data-saved-list] [data-saved-gallery]");
    await expect(cards).toHaveCount(2);
    await page.locator('[data-saved-gallery="engagement"] [data-forget]').click();
    await expect(cards).toHaveCount(1);
    // One left: the client page opens straight on it, and its way back leads to Studio.
    await page.goto(new URL("/studio/clients/", portal.url).href);
    await expect(page.locator("[data-title]")).toHaveText("Alex and Sam");
    await page.locator("a.ph-up").click();
    await expect(page).toHaveURL(/\/studio\/$/);
    await page.locator("[data-saved-list] [data-forget]").click();
    await expect(cards).toHaveCount(0);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("says the page needs it", async ({ page, portal }) => {
      await page.goto(new URL("/studio/clients/", portal.url).href);
      // By its place, since Playwright finds no text inside a noscript element.
      await expect(page.locator(".cg noscript .lede")).toBeVisible();
    });
  });
});

/** Selects a photo by its tile's button. */
const pick = async (page: Page, id: string): Promise<void> => {
  const tile = page.locator(`li[data-photo="${id}"]`);
  await tile.hover();
  await tile.locator(".pick").click();
};

test.describe("sharing", { tag: ["@sanity"] }, () => {
  test("a share opens only its photos, for anyone, until it is deleted", async ({
    page,
    open,
    browser,
  }) => {
    await open();
    await pick(page, "p1");
    await pick(page, "p2");
    const url = await shareFrom(page, "[data-sel-share]");
    await expect(page.locator("[data-open-links]")).toHaveText("Links you've made · 1");

    const other = await (await browser.newContext()).newPage();
    const csp = await watchCsp(other);
    await other.goto(url);
    await expect(other.locator("li[data-photo]")).toHaveCount(2);
    await expect(other.locator("[data-trail]")).toHaveText(
      "Shared from Alex and Sam's gallery · Only people with this link can see it",
    );
    await expect(other.locator("[data-share-view], [data-photo-share]:visible")).toHaveCount(0);
    await expect(other.locator("[data-download-view]")).toBeHidden();
    expect(await csp()).toEqual([]);

    await page.locator("[data-open-links]").click();
    await page.locator("[data-delete-link]").click();
    await page.locator("[data-delete-link]").click();
    await expect(page.locator("[data-no-links]")).toBeVisible();
    await expect(page.locator("[data-toast]")).toContainText("Deleted.");
    // The Worker may keep a share it just read for a few seconds, so ask until it says no.
    await expect(async () => {
      await other.goto(url);
      await expect(other).toHaveURL(/\/link-expired\/$/, { timeout: 1000 });
    }).toPass();
    await other.context().close();
  });

  test("a share that may download says so to the person it was sent to", async ({
    page,
    open,
    browser,
  }) => {
    await open();
    const url = await shareFrom(page, "[data-share-view]", { download: true });
    const other = await (await browser.newContext()).newPage();
    await other.goto(url);
    await expect(other.locator("[data-download-view]")).toBeVisible();
    await other.context().close();
  });
});
