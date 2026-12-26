// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site search pop-up on the built site (src/scripts/search.ts): opened by its header button and
// by Ctrl K / Cmd K, results move with the arrow keys and open with Enter, Escape closes it and
// gives focus back; nothing of Pagefind loads until it opens; it passes axe in both themes; and the
// client portal and shared links offer no search.
import type { Page } from "@playwright/test";
import { THEMES, axeViolations, expect, test, watchCsp } from "../helpers/e2e";

/** Every request a page makes for the search dialog's script, the index or its script, from here on. */
const pagefindRequests = (page: Page): string[] => {
  const seen: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.includes("/pagefind/") || path.includes("/search-dialog.")) seen.push(r.url());
  });
  return seen;
};

/** The dialog, its search box and its results. */
const parts = (page: Page) => {
  const dialog = page.locator("dialog[data-search-dialog]");
  return {
    open: page.locator("button[data-search-open]"),
    dialog,
    box: dialog.getByRole("combobox"),
    options: dialog.getByRole("option"),
    status: dialog.locator("[data-search-status]"),
  };
};

test.describe("the search pop-up", { tag: "@smoke" }, () => {
  test("opens from the header button, finds a recipe as it is typed and opens it with Enter", async ({
    page,
  }) => {
    const csp = await watchCsp(page);
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await expect(s.dialog).toBeVisible();
    await expect(s.box).toBeFocused();
    await s.box.fill("carnitas");
    await expect(s.options.first()).toContainText("Carnitas");
    await expect(s.status).toHaveText(/\d+ results?/);
    await expect(s.box).toHaveAttribute("aria-expanded", "true");
    await s.box.press("Enter");
    await expect(page).toHaveURL(/\/lab\/recipes\/carnitas\/$/);
    expect(await csp()).toEqual([]);
  });

  test("the box shows keyboard focus with a line under its row", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await page.locator("[data-theme-toggle]").focus();
    await page.keyboard.press("Control+k");
    await expect(s.box).toBeFocused();
    const row = page.locator(".search-top");
    await expect
      .poll(async () => row.evaluate((el) => getComputedStyle(el).boxShadow))
      .toMatch(/inset/);
    // A forced-colors theme drops the shadow and draws the outline, so the box keeps one.
    expect(await s.box.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  });

  for (const key of ["Control+k", "Meta+k"])
    test(`${key} opens it, Escape closes it and focus goes back to what had it`, async ({
      page,
    }) => {
      await page.goto("./about/");
      const s = parts(page);
      await expect(s.open).toBeVisible();
      const theme = page.locator("[data-theme-toggle]");
      await theme.focus();
      await page.keyboard.press(key);
      await expect(s.dialog).toBeVisible();
      await expect(s.box).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(s.dialog).toBeHidden();
      await expect(theme).toBeFocused();
    });

  test("its close button closes it and focus goes back to the header button", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await expect(s.dialog).toBeVisible();
    await s.dialog.locator("[data-search-close]").click();
    await expect(s.dialog).toBeHidden();
    await expect(s.open).toBeFocused();
  });

  test("a click outside it, on the backdrop, closes it and focus goes back", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await expect(s.dialog).toBeVisible();
    const box = await s.dialog.boundingBox();
    if (!box) throw new Error("the dialog has no box");
    // Below the dialog, still inside the window: only the backdrop is there.
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    await page.mouse.click(
      box.x + box.width / 2,
      Math.min(box.y + box.height + 20, viewport.height - 5),
    );
    await expect(s.dialog).toBeHidden();
    await expect(s.open).toBeFocused();
  });

  test("a bare k or slash types into the page and opens nothing", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await expect(s.open).toBeVisible();
    await page.keyboard.press("k");
    await page.keyboard.press("/");
    await expect(s.dialog).toBeHidden();
  });
});

test.describe("moving through results", { tag: "@sanity" }, () => {
  test("the arrow keys move the selection, Enter opens it, and focus stays in the box", async ({
    page,
  }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await s.box.fill("table");
    await expect(s.options.nth(1)).toBeVisible();
    await expect(s.options.first()).toHaveAttribute("aria-selected", "true");
    await s.box.press("ArrowDown");
    const second = s.options.nth(1);
    await expect(second).toHaveAttribute("aria-selected", "true");
    await expect(s.options.first()).toHaveAttribute("aria-selected", "false");
    await expect(s.box).toHaveAttribute(
      "aria-activedescendant",
      (await second.getAttribute("id"))!,
    );
    await expect(s.box).toBeFocused();
    await s.box.press("ArrowUp");
    await expect(s.options.first()).toHaveAttribute("aria-selected", "true");
    await s.box.press("ArrowDown");
    const href = (await second.getAttribute("href"))!;
    await s.box.press("Enter");
    await expect(page).toHaveURL(new URL(href, page.url()).href);
  });

  test("Escape from the button's pop-up gives focus back to the button", async ({ page }) => {
    await page.goto("./lab/recipes/");
    const s = parts(page);
    await s.open.click();
    await s.box.fill("chili");
    await expect(s.options.first()).toBeVisible();
    await s.box.press("Escape");
    await expect(s.dialog).toBeHidden();
    await expect(s.open).toBeFocused();
  });

  test("Tab keeps focus inside the open pop-up", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await s.box.fill("table");
    await expect(s.options.first()).toBeVisible();
    /* oxlint-disable no-await-in-loop -- each Tab moves focus from where the last one left it */
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(await s.dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    /* oxlint-enable no-await-in-loop */
  });

  test("results come grouped by section, Lab before Studio, and say how many", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await s.box.fill("antarctica");
    await expect(s.options.first()).toBeVisible();
    const groups = await s.dialog.locator(".search-group-h").allTextContents();
    expect(groups.length).toBeGreaterThan(0);
    const order = ["Professional", "Lab", "Studio", "Posts", "About this site"];
    const at = groups.map((g) => order.indexOf(g.trim()));
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    await expect(s.status).toHaveText(`${await s.options.count()} results`);
  });

  test("a search that finds nothing says so and suggests the site's sections", async ({ page }) => {
    await page.goto("./about/");
    const s = parts(page);
    await s.open.click();
    await s.box.fill("xqzvw");
    await expect(s.status).toContainText("Nothing found for");
    await expect(s.dialog.locator("[data-search-none]")).toBeVisible();
    await expect(s.dialog.locator("[data-search-none] a").first()).toBeVisible();
    await expect(s.options).toHaveCount(0);
  });
});

test.describe("the not-found page's box", { tag: "@sanity" }, () => {
  test("searches the whole site in the pop-up, with the words typed there", async ({ page }) => {
    await page.goto("./no-such-page/");
    const box = page.getByRole("search").getByRole("searchbox");
    await box.fill("carnitas");
    await box.press("Enter");
    const s = parts(page);
    await expect(s.dialog).toBeVisible();
    await expect(s.box).toHaveValue("carnitas");
    await expect(s.options.first()).toContainText("Carnitas");
  });
});

test.describe("loading", { tag: "@sanity" }, () => {
  test("a page asks for nothing of the search until the pop-up opens", async ({ page }) => {
    const seen = pagefindRequests(page);
    await page.goto("./lab/projects/");
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Tab");
    expect(seen).toEqual([]);
    await parts(page).open.click();
    await expect.poll(() => seen.some((u) => u.endsWith("/pagefind/pagefind.js"))).toBe(true);
  });
});

test.describe("accessibility", { tag: "@sanity" }, () => {
  for (const theme of THEMES)
    test(`the open pop-up with results in ${theme} has no accessibility violation`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("./about/");
      const s = parts(page);
      await s.open.click();
      await s.box.fill("table");
      await expect(s.options.first()).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
      await s.box.fill("xqzvw");
      await expect(s.dialog.locator("[data-search-none]")).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
});

test.describe("private pages", { tag: "@sanity" }, () => {
  for (const [what, path] of [
    ["the client portal", "studio/clients/"],
    ["a shared link's page", "s/"],
  ])
    test(`${what} has no search button and Ctrl K opens nothing`, async ({ page }) => {
      const seen = pagefindRequests(page);
      await page.goto(`./${path}`);
      await expect(page.locator("[data-theme-toggle]")).toBeVisible();
      await expect(page.locator("[data-search-open]")).toHaveCount(0);
      await expect(page.locator("[data-search-dialog]")).toHaveCount(0);
      await page.keyboard.press("Control+k");
      expect(seen).toEqual([]);
    });
});
