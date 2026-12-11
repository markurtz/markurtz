// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art in a real page (browser map row 11, art scripts map test 15): every page that shows art
// draws it with no console error, a hub page's top art stays as it is while its sub-page cards are
// pointed at or focused, a card's own art plays when it is hovered, and with reduced motion it shows
// the finished still and loads no art script. Each host is set up once, with no CSP violation, and
// the drawings are hidden from screen readers.
import type { Locator, Page } from "@playwright/test";
import { expect, sitemapPages, test, watchCsp } from "../helpers/e2e";

/** The art runtime's test hook, which lists the pictures it has set up. */
const HOOK = "__pageArtTest";

/** The pictures the art runtime has set up on a page, by subject. */
const stages = (page: Page): Promise<string[]> =>
  page.evaluate((hook) => {
    const list = (window as unknown as Record<string, (t: null) => [string, number][]>)[hook];
    return (list?.(null) ?? []).map(([k]) => k);
  }, HOOK);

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

  test("with reduced motion the page top shows its finished still and no art script loads", async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on("request", (r) => {
      if (/\/_astro\/art-[^/]*\.js/.test(r.url())) scripts.push(r.url());
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./professional/");
    await page.waitForLoadState("networkidle");
    const still = page.locator(".ph .ph-art > img");
    await expect(still).toBeVisible();
    expect(await still.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator("[data-page-art] svg")).toHaveCount(0);
    expect(scripts).toEqual([]);
  });

  test("/workshop/ sets up its page-top art once, with no CSP violation", async ({ page }) => {
    const csp = await watchCsp(page);
    await page.goto("./workshop/");
    const art = page.locator(".ph .ph-art");
    await expect(art.locator("svg")).toBeVisible();
    await expect(art.locator("[data-page-art]")).toHaveCount(0);
    expect((await stages(page)).filter((k) => k === "workshop")).toEqual(["workshop"]);
    expect(await csp()).toEqual([]);
  });

  test("every drawing is hidden from screen readers, like the still it replaces", async ({
    page,
  }) => {
    await page.goto("./");
    const drawings = page.locator("[data-page-art] svg");
    await expect(drawings.first()).toBeVisible();
    for (const hidden of await drawings.evaluateAll((all) =>
      all.map((svg) => svg.getAttribute("aria-hidden")),
    ))
      expect(hidden).toBe("true");
    expect(await page.getByRole("img", { name: /drawing/i }).count()).toBe(0);
  });
});
