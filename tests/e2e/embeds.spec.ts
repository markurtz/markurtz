// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The embed pages as the site's Worker serves them, with the built _headers applied: the policy a
// browser gets in the header and the one in the page's meta must both let the embed's stylesheet
// in, and only an embed may be framed by another site.
import { expect, watchCsp } from "../../apps/web/tests/helpers/e2e";
import { test } from "../helpers/e2e";

/** A photo embed with a blurred preview: the photo the site's own tests use (helpers/places.ts). */
const EMBED = "/embed/studio/albums/antarctica/01/";

test.describe("embeds", { tag: ["@sanity"] }, () => {
  test("an embed may be framed anywhere, is styled, and breaks no policy", async ({
    page,
    portal,
  }) => {
    const violations = await watchCsp(page);
    const res = await page.goto(new URL(EMBED, portal.url).href);
    expect(res?.status()).toBe(200);
    const policy = (await res?.headerValue("content-security-policy")) ?? "";
    expect(policy).toMatch(/; frame-ancestors \*$/);
    expect(policy).toContain("style-src 'self'");
    await expect(page.locator("main")).toHaveCSS("overflow", "hidden");
    await expect(page.locator("main .pic-blur")).toHaveCSS("object-fit", "cover");
    expect(await violations()).toEqual([]);
  });

  test("any other page may not be framed", async ({ page, portal }) => {
    const res = await page.goto(new URL("/privacy/", portal.url).href);
    expect((await res?.headerValue("content-security-policy")) ?? "").toMatch(
      /; frame-ancestors 'none'$/,
    );
  });
});
