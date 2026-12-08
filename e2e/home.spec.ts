// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import site from "../src/site.json" with { type: "json" };

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test(
  "the home page renders with no accessibility violations",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(site.name);
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  },
);

test(
  "a missing path serves the 404 page with a home link and no accessibility violations",
  { tag: "@smoke" },
  async ({ page }) => {
    const response = await page.goto("./missing-page/");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByRole("link", { name: `Back to ${site.name}` })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  },
);
// >>> hello-agentic:demo

test("the text statistics update as you type", { tag: "@sanity" }, async ({ page }) => {
  await page.goto("./");
  const text = page.getByLabel("Text to analyze");
  await text.fill("the cat and the hat");
  await expect(page.getByTestId("words")).toHaveText("5");
  await expect(page.getByRole("list", { name: "Most common words" })).toContainText("the: 2");
});
// <<< hello-agentic:demo
