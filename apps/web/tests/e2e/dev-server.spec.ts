// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dev server (mise run serve) styles its pages. Vite serves styles there as inline style
// elements, which the built pages' CSP would block, so a page from the dev server has no CSP
// (src/lib/config.ts DEV_SERVER). The other browser tests read the built site.
import { DEV_PORT, devServer, expect, test } from "../helpers/e2e";

// Until the server starts there is nothing to stop.
const nothing = (): void => undefined;

test.describe("the dev server", { tag: ["@sanity"] }, () => {
  // It's the same server for every browser, so one browser checks it, and only this file starts it.
  test.skip(({ browserName }) => browserName !== "chromium", "one browser is enough");
  test.describe.configure({ timeout: 120_000 });
  let stop = nothing;
  test.beforeAll(async () => {
    stop = await devServer();
  });
  test.afterAll(() => {
    stop();
  });

  test("a page is styled, with no CSP to block Vite's inline styles", async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
    });
    await page.goto(`http://127.0.0.1:${DEV_PORT}/about/`);
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(0);
    // The site's stylesheet hides the skip link until it has focus; unstyled, it sits in the flow.
    await expect.poll(() => page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
    const skip = await page.locator(".skip-link").evaluate((el) => getComputedStyle(el).position);
    expect(skip).not.toBe("static");
    expect(blocked).toEqual([]);
  });
});
