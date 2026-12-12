// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The client portal in every browser the site is tested in, with a stand-in for the client Worker
// answering /clients/api/: a link opens its gallery, filters and selection work, a share is made,
// and nothing breaks the CSP. The portal against the real Worker is tested in apps/api/tests/e2e.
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
      await page.goto("./clients/#a-client.token");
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
