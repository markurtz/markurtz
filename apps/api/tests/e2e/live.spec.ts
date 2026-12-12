// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The deployed dev site, nightly: a short-lived link the run mints (CLIENT_LINK) opens the sample
// gallery from the Worker Cloudflare runs, and its photos load.
import { expect, test, watchCsp } from "../../../../tests/helpers/e2e";

/** A link minted for this run against dev's sample gallery, or nothing outside the nightly run. */
const CLIENT_LINK = process.env["CLIENT_LINK"] ?? "";

test(
  "dev.markurtz.com opens the sample gallery from a fresh link, from the real Worker",
  { tag: ["@sanity", "@on_nightly", "@live"] },
  async ({ page }) => {
    test.skip(!CLIENT_LINK, "CLIENT_LINK is minted only by the nightly run");
    // The whole page is on dev's own host, so let it through.
    await page.unroute("**/*");
    const csp = await watchCsp(page);
    await page.goto(CLIENT_LINK);
    await expect(page.locator("[data-title]")).not.toBeEmpty();
    const img = page.locator("li[data-photo] img").first();
    await expect
      .poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth))
      .toBeGreaterThan(0);
    expect(await page.locator("meta[name=robots]").getAttribute("content")).toContain("noindex");
    expect(await csp()).toEqual([]);
  },
);
