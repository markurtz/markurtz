// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The portal's layout, where only a browser can measure it: the toolbar, the lines that stick, the
// viewer's filmstrip, the title, the toast and the way back.
import type { Locator } from "@playwright/test";
import { expect } from "../../apps/web/tests/helpers/e2e";
import { test } from "../helpers/e2e";

/** An element's place in the window. */
const box = async (at: Locator) => {
  const b = await at.boundingBox();
  if (!b) throw new Error("not on the page");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};
/** A pixel of rounding. */
const ROUNDING = 1;

const middle = (b: { y: number; height: number }): number => b.y + b.height / 2;

test.describe("the portal's layout", { tag: ["@regression"] }, () => {
  test("search is 260 px wide, then Filter, then Sort at the right", async ({ page, open }) => {
    await open();
    const search = await box(page.locator(".cg-toolbar .tb-search"));
    const filter = await box(page.locator(".cg-toolbar [data-tb-filter]"));
    const sort = await box(page.locator(".cg-toolbar [data-tb-sort-box]"));
    const bar = await box(page.locator(".cg-toolbar"));
    expect(Math.abs(search.width - 260)).toBeLessThanOrEqual(ROUNDING);
    expect(filter.x).toBeGreaterThan(search.right);
    expect(sort.x).toBeGreaterThan(filter.right);
    expect(Math.abs(sort.right - bar.right)).toBeLessThanOrEqual(ROUNDING);
  });

  test("the Jump to line sticks under the header, and a part's heading under that", async ({
    page,
    open,
  }) => {
    await open();
    await page.locator('[data-jump="row-part-ceremony"]').click();
    await expect(page.locator('[data-jump="row-part-ceremony"]')).toHaveAttribute(
      "aria-current",
      "true",
    );
    // Partway into the part, its heading is held by the line rather than by the part.
    await page.evaluate(() => scrollBy({ top: 200, behavior: "instant" }));
    const line = page.locator("[data-stick]");
    const heading = page.locator("#row-part-ceremony .ptl-y");
    await expect(line).toHaveClass(/is-stuck/);
    await expect(heading).toBeInViewport();
    const [head, stuck, title] = [
      await box(page.locator(".site-head")),
      await box(line),
      await box(heading),
    ];
    expect(Math.abs(stuck.y - head.bottom)).toBeLessThanOrEqual(ROUNDING);
    expect(title.y).toBeGreaterThanOrEqual(stuck.bottom - ROUNDING);
    expect(title.y).toBeLessThan(stuck.bottom + 40);
  });

  test("a jump lands with the part's heading in full view", async ({ page, open }) => {
    await open();
    await page.locator('[data-jump="row-part-ceremony"]').click();
    const heading = page.locator("#row-part-ceremony .ptl-y");
    await expect
      .poll(async () => {
        const gap = (await box(heading)).y - (await box(page.locator("[data-stick]"))).bottom;
        return gap >= -ROUNDING && gap < 60;
      })
      .toBe(true);
  });

  test("the viewer's filmstrip is one row around the photo", async ({ page, open }) => {
    await open();
    await page.locator('li[data-photo="p20"] a[data-lightbox]').click();
    const thumbs = page.locator(".pv-strip li:visible");
    await expect(thumbs).toHaveCount(11);
    await expect(thumbs.nth(5)).toHaveClass(/\bon\b/);
    const tops = await thumbs.evaluateAll((all) => [
      ...new Set(all.map((li) => Math.round(li.getBoundingClientRect().top))),
    ]);
    expect(tops).toHaveLength(1);
  });

  test("the title is one line, the toast sits at the bottom and goes with its view", async ({
    page,
    open,
  }) => {
    await open("engagement");
    const lines = await page.locator(".media-hero .h1").evaluate((h) => {
      const style = getComputedStyle(h);
      return Math.round(h.getBoundingClientRect().height / Number.parseFloat(style.lineHeight));
    });
    expect(lines).toBe(1);
    const toast = page.locator("[data-toast]");
    const gap = (page.viewportSize()?.height ?? 0) - (await box(toast)).bottom;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(40);
    await page.locator("[data-open-links]").click();
    await expect(toast).toBeHidden();
  });

  test("the way back's arrow is on the line with its words", async ({ page, open }) => {
    await open();
    await page.locator("[data-open-links]").click();
    const arrow = await box(page.locator(".cg-back .icon"));
    const words = await box(page.locator("[data-back]"));
    expect(Math.abs(middle(arrow) - middle(words))).toBeLessThanOrEqual(3);
    expect(arrow.right).toBeLessThanOrEqual(words.x);
  });

  test("each tile shows its number and its time", async ({ page, open }) => {
    await open();
    const tile = page.locator('li[data-photo="p3"]');
    await tile.hover();
    const [n, time, whole] = [
      await box(tile.locator(".cg-num")),
      await box(tile.locator(".cg-time")),
      await box(tile),
    ];
    await expect(tile.locator(".cg-num")).toHaveText("03");
    expect(n.x).toBeGreaterThanOrEqual(whole.x);
    expect(time.right).toBeLessThanOrEqual(whole.right);
    expect(n.right).toBeLessThan(time.x);
  });
});
