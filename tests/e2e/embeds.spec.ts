// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The embed pages as the site's Worker serves them, with the built _headers applied: the policy a
// browser gets in the header and the one in the page's meta must both let the embed's stylesheet
// in, and only an embed may be framed by another site.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, watchCsp } from "../../apps/web/tests/helpers/e2e";
import { WEB_DIR } from "../../apps/web/tests/helpers/site";
import { test } from "../helpers/e2e";

/** The first album embed in the build. */
const embedPath = (): string => {
  const albums = join(WEB_DIR, "dist/embed/studio/albums");
  const [album] = readdirSync(albums);
  const [which] = readdirSync(join(albums, album as string));
  return `/embed/studio/albums/${album}/${which}/`;
};

test.describe("embeds", { tag: ["@sanity"] }, () => {
  test("an embed may be framed anywhere, is styled, and breaks no policy", async ({
    page,
    portal,
  }) => {
    const violations = await watchCsp(page);
    const res = await page.goto(new URL(embedPath(), portal.url).href);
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
