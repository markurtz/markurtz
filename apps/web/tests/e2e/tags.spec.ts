// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's photo tags in a browser, in light and dark: the tag menu, a tag's photos by album and a
// photo's tags (one linked, one plain) pass axe at WCAG 2.2 AA with the site's own styles, and the
// page's own script runs the filter. The site's photos carry no tags yet, so the built pages hold
// none: each test serves the built page with the markup the pages write for fixture tags
// (tests/fixtures/studio-tags.snap and photo-tags.snap, kept equal to the pages by their unit
// tests), then checks the page.
import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { THEMES, axeViolations, expect, test } from "../helpers/e2e";

/** A snapshot's markup, without the license lines it starts with. */
const snap = async (name: string): Promise<string> =>
  (await readFile(new URL(`../fixtures/${name}`, import.meta.url), "utf8")).replace(
    /^(?:<!-- SPDX[^\n]*\n)+/,
    "",
  );

/** Serves a built page with one change to its HTML, which has to take. */
const served = async (
  page: Page,
  at: string | RegExp,
  change: (html: string) => string,
): Promise<void> => {
  await page.route(at, async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const body = change(html);
    expect(body).not.toBe(html);
    await route.fulfill({ response, body });
  });
};

/** Studio with a tag menu and one tag's photos in two albums, where the page writes them. */
const tagFilter = async (page: Page): Promise<void> => {
  const [pick, results] = (await snap("studio-tags.snap")).split("<!-- results -->") as [
    string,
    string,
  ];
  await served(page, /\/studio\/(?:\?[^#]*)?$/, (html) => {
    const tools = html.replace(
      /<\/div>(\s*<div class="filter-panel" id="list-filters")/,
      (_, panel: string) => `${pick}</div>${panel}`,
    );
    expect(tools).not.toBe(html);
    return tools.replace(/<div class="empty-state" data-empty/, (empty) => `${results}${empty}`);
  });
};

/**
 * A photo page with two tags among its chips: one the filter offers, a link to that filter, and
 * one below it, a plain fact.
 */
const photoTags = async (page: Page): Promise<void> => {
  const chips = await snap("photo-tags.snap");
  await served(page, "**/studio/albums/antarctica/01/", (html) =>
    html.replace(
      /(<ul class="dv-chips[^>]*>[\s\S]*?)(<\/ul>)/,
      (_, row: string, end: string) => `${row}${chips}${end}`,
    ),
  );
};

for (const theme of THEMES) {
  test(
    `Studio's tag filter in ${theme} has no accessibility problem`,
    { tag: "@sanity" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await tagFilter(page);
      await page.goto("./studio/");
      const menu = page.getByRole("combobox", { name: "Filter photos by tag" });
      const albums = page.locator("[data-groups]");
      await expect(albums).toHaveCount(1);
      await expect(albums).toBeVisible();
      // The page's own script swaps the timeline for the tag's photos, and counts them.
      await menu.selectOption("penguin");
      await expect(page).toHaveURL(/[?&]tag=penguin/);
      const set = page.getByRole("region", { name: "Photos tagged penguin" });
      await expect(set).toBeVisible();
      await expect(set).toHaveAttribute("id", "tag-penguin");
      await expect(albums).toBeHidden();
      await expect(page.locator("[data-list] [data-count]")).toHaveText(/3 photos tagged penguin/);
      expect(await axeViolations(page)).toEqual([]);
    },
  );

  test(
    `a photo's tags in ${theme} have no accessibility problem`,
    { tag: "@sanity" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await photoTags(page);
      await page.goto("./studio/albums/antarctica/01/");
      await expect(page.locator('.dv-chips a[href*="?tag="]')).toHaveText("penguin");
      await expect(page.locator(".dv-chips .chip--fact", { hasText: "aurora" })).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    },
  );
}

test(
  "a photo's tag chip opens Studio's filter for that tag",
  { tag: "@sanity" },
  async ({ page }) => {
    await photoTags(page);
    await tagFilter(page);
    await page.goto("./studio/albums/antarctica/01/");
    await page.locator('.dv-chips a[href*="?tag="]').click();
    await expect(page).toHaveURL(/\/studio\/\?tag=penguin#tag-penguin$/);
    // Studio opens on the tag's photos, with its menu on the tag.
    await expect(page.locator("#tag-penguin")).toBeVisible();
    await expect(page.locator("select[name=tag]")).toHaveValue("penguin");
  },
);

test.describe("without JavaScript", { tag: "@sanity" }, () => {
  test.use({ javaScriptEnabled: false });

  test("a photo's tag link opens its photos by fragment, and the menu stays out of sight", async ({
    page,
  }) => {
    await tagFilter(page);
    await page.goto("./studio/");
    await expect(page.locator(".tag-pick")).toBeHidden();
    await expect(page.locator("#tag-penguin")).toBeHidden();
    await page.goto("./studio/#tag-penguin");
    await expect(page.locator("#tag-penguin")).toBeVisible();
    await expect(page.locator("#tag-penguin .tag-photos a")).toHaveCount(3);
  });
});
