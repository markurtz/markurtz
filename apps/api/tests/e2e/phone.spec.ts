// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The portal on a phone, in the phone project only (playwright.config.ts): nothing scrolls
// sideways, search takes the whole line, and a photo can be picked and shared by touch.
import { axeViolations, expect } from "../../../../tests/helpers/e2e";
import { shareFrom, test } from "../helpers/e2e";

const sideways = (): number =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.describe("the portal at phone size", { tag: ["@sanity"] }, () => {
  test("no view scrolls sideways, and search takes the whole line", async ({ page, open }) => {
    await open();
    expect(await page.evaluate(sideways)).toBeLessThanOrEqual(1);
    const search = await page.locator(".cg-toolbar .tb-search").boundingBox();
    const bar = await page.locator(".cg-toolbar").boundingBox();
    expect(Math.abs((search?.width ?? 0) - (bar?.width ?? -10))).toBeLessThanOrEqual(1);
    await page.locator("[data-filter] summary").tap();
    expect(await page.evaluate(sideways)).toBeLessThanOrEqual(1);
    await page.locator("[data-filter] summary").tap();
    await shareFrom(page, "[data-share-view]");
    await page.locator("[data-open-links]").tap();
    await expect(page.locator("[data-link-id]")).toHaveCount(1);
    expect(await page.evaluate(sideways)).toBeLessThanOrEqual(1);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("the line with the parts of the day stays in sight", async ({ page, open }) => {
    await open();
    await page.locator("[data-part]").last().scrollIntoViewIfNeeded();
    const line = page.locator("[data-stick]");
    await expect(line).toHaveClass(/is-stuck/);
    await expect(line).toBeInViewport();
  });

  test("a photo is picked and shared by touch, and its share fits too", async ({ page, open }) => {
    await open();
    await page.locator('li[data-photo="p1"] .pick').tap();
    await expect(page.locator("[data-sel-count]")).toHaveText("1 selected");
    const url = await shareFrom(page, "[data-sel-share]");
    const toast = await page.locator("[data-toast]").boundingBox();
    const bar = await page.locator("[data-selbar]").boundingBox();
    expect((toast?.y ?? 0) + (toast?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
    await page.goto(url);
    await expect(page.locator("li[data-photo]")).toHaveCount(1);
    expect(await page.evaluate(sideways)).toBeLessThanOrEqual(1);
  });
});
