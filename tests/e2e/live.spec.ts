// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The live media host, nightly only (browser map row 4): the one test that leaves the fixtures
// and loads a real photo from media.markurtz.com.
import { expect, test, watchCsp } from "../helpers/e2e";

test(
  "media N-093: the Antarctica page loads its photo from the live host with no CSP violation",
  { tag: ["@sanity", "@on_nightly", "@live"] },
  async ({ page }) => {
    const csp = await watchCsp(page);
    await page.goto("./studio/antarctica/1/");
    const img = page.locator("[data-lightbox] img:not(.pic-blur)").first();
    await expect
      .poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth))
      .toBeGreaterThan(0);
    expect(await img.getAttribute("src")).toMatch(/^https:\/\/media\.markurtz\.com\//);
    expect(await csp()).toEqual([]);
  },
);
