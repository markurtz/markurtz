// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art in a real page (browser map row 11, art scripts map test 15): every page that shows art
// draws it with no console error, a hub page's top art stays as it is while its sub-page cards are
// pointed at or focused, a card's own art plays when it is hovered, and with reduced motion it shows the finished still.
import type { Locator } from "@playwright/test";
import { expect, sitemapPages, test } from "../helpers/e2e";

/** One page with each kind of art: page tops, cards and doors. */
const ART_PAGES = ["", "professional/", "workshop/", "studio/", "blog/", "about/"].filter((p) =>
  sitemapPages().includes(p),
);

/** Waits until a drawing stops changing, and returns its finished markup. */
const finished = async (svg: Locator): Promise<string> => {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await svg.innerHTML();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(true);
  return last;
};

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

  for (const path of ["workshop/", "professional/"].filter((p) => sitemapPages().includes(p)))
    test(`/${path} keeps its page-top art while a sub-page card is pointed at or focused`, async ({
      page,
    }) => {
      await page.goto(`./${path}`);
      const art = page.locator(".ph .ph-art");
      const subject = await art.getAttribute("data-page-art");
      // It plays once, on load: wait for the finished drawing.
      const svg = art.locator("svg");
      const last = await finished(svg);
      await art.evaluate((el) => {
        (el as HTMLElement & { kept?: boolean }).kept = true;
      });
      const cards = page.locator(".subnav-cards .sp-card");
      const count = await cards.count();
      expect(count).toBeGreaterThan(0);
      /* oxlint-disable no-await-in-loop -- one pointer and one focus: each card in turn */
      for (let i = 0; i < count; i++) {
        await cards.nth(i).hover();
        await cards.nth(i).locator("a").focus();
      }
      /* oxlint-enable no-await-in-loop */
      await page.mouse.move(0, 0);
      await page.locator("body").focus();
      // Longer than the old swap's 0.9 s return, so a swap and its return would both have run.
      await page.waitForTimeout(1200);
      await expect(art).toHaveAttribute("data-page-art", subject as string);
      expect(await art.evaluate((el) => (el as HTMLElement & { kept?: boolean }).kept)).toBe(true);
      expect(await svg.innerHTML()).toBe(last);
    });

  test("hovering a talk card plays that card's own art and leaves the page-top art finished", async ({
    page,
  }) => {
    test.skip(!sitemapPages().includes("professional/speaking/"), "no speaking page");
    await page.goto("./professional/speaking/");
    const top = page.locator(".ph .ph-art svg");
    const topDone = await finished(top);
    const card = page.locator("article.talk").first();
    const art = card.locator('[data-page-art-mode="hover"] svg');
    await card.scrollIntoViewIfNeeded();
    const still = await finished(art);
    await card.hover();
    // The card's drawing plays (it changes), then settles; the page top stays finished throughout.
    await expect.poll(() => art.innerHTML(), { intervals: [50], timeout: 3000 }).not.toBe(still);
    await finished(art);
    expect(await top.innerHTML()).toBe(topDone);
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
