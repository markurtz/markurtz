// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The client portal in a real browser. Against the built site, a stand-in for the client Worker
// answers /clients/api/: a link opens its gallery, filters and selection work, a share is made,
// and nothing breaks the CSP. Nightly, against dev.markurtz.com, a short-lived link the run mints
// (CLIENT_LINK) opens the sample gallery from the real Worker and its photos load.
import type { Page, Route } from "@playwright/test";
import sharp from "sharp";
import { expect, test, watchCsp } from "../helpers/e2e";

const LINK = "L".repeat(16);
const BASE = `/clients/api/t/${LINK}/`;
const PARTS = [
  { id: "ready", title: "Getting ready" },
  { id: "ceremony", title: "Ceremony" },
  { id: "party", title: "Party" },
];
const PHOTOS = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i + 1}`,
  taken: `2026-06-14T${String(14 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 10).padStart(2, "0")}:00`,
  w: i % 3 === 0 ? 2000 : 3000,
  h: i % 3 === 0 ? 3000 : 2000,
  part: (PARTS[Math.floor(i / 4)] as { id: string }).id,
  delivery: "1",
  file: `IMG_${i + 1}.jpg`,
  kind: i % 2 === 0 ? "Candid" : "Portrait",
}));
const SESSION = {
  link: { id: LINK, kind: "client", download: true, whole: true },
  gallery: {
    id: "sample",
    title: "Sample wedding",
    date: "2026-06-14",
    cover: "p1",
    parts: PARTS,
    deliveries: [{ id: "1", date: "2026-06-20" }],
    photos: PHOTOS,
  },
  base: BASE,
};

/** The stand-in Worker: the session, small photos, and shares kept in memory. */
const standIn = async (page: Page): Promise<{ shares: unknown[] }> => {
  const picture = await sharp({
    create: { width: 300, height: 200, channels: 3, background: "#2c7a78" },
  })
    .webp()
    .toBuffer();
  const shares: {
    id: string;
    url: string;
    count: number | null;
    download: boolean;
    made: string;
    photos: string[];
  }[] = [];
  await page.route("**/clients/api/**", async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/clients/api/session") return route.fulfill({ json: SESSION });
    if (path.startsWith(`${BASE}photo/`))
      return route.fulfill({ status: 200, contentType: "image/webp", body: picture });
    if (path === `${BASE}shares` && req.method() === "POST") {
      const body = req.postDataJSON() as { photos: string[] | null; download: boolean };
      const made = {
        id: `S${shares.length}`.padEnd(16, "x"),
        url: `/s/share${shares.length}`,
        count: body.photos?.length ?? null,
        download: body.download,
        made: "2026-06-30T00:00:00Z",
        photos: body.photos ?? ["p1"],
      };
      shares.unshift(made);
      return route.fulfill({ status: 201, json: made });
    }
    if (path === `${BASE}shares`) return route.fulfill({ json: { shares } });
    return route.fulfill({ status: 404, json: { error: "Not found." } });
  });
  return { shares };
};

test.describe("the client portal", () => {
  test(
    "a link opens its gallery by part, filters and selects, and shares with no CSP violation",
    { tag: ["@sanity"] },
    async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
      const csp = await watchCsp(page);
      const worker = await standIn(page);
      await page.goto("./clients/#a-client-token");
      await expect(page.locator("[data-title]")).toHaveText("Sample wedding");
      await expect(page).toHaveURL(/\/clients\/$/);
      await expect(page.locator("li[data-photo]")).toHaveCount(12);
      await expect(page.locator("[data-jump]")).toHaveCount(3);

      await page.locator("[data-filter] summary").click();
      await page.locator('.cg-pop .chip[data-v="Candid"]').click();
      await expect(page.locator("li[data-photo]:visible")).toHaveCount(6);
      await expect(page.locator("[data-share-view]")).toHaveText("Share these 6");
      await page.keyboard.press("Escape");
      await page.locator("[data-count] [data-clear]").click();
      await expect(page.locator("li[data-photo]:visible")).toHaveCount(12);

      const first = page.locator('li[data-photo="p1"]');
      await first.hover();
      await first.locator(".pick").click();
      await expect(page.locator("[data-sel-count]")).toHaveText("1 selected");
      await page.locator("[data-sel-share]").click();
      await page.locator("[data-sheet-go]").click();
      await expect(page.locator("[data-open-links]")).toHaveText("Links you've made · 1");
      expect(worker.shares).toHaveLength(1);
      await expect(page.locator("[data-toast]")).toContainText("Link");
      expect(await csp()).toEqual([]);
    },
  );
});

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
