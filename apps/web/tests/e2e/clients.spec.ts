// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client portal in every browser the site is tested in, with a stand-in for the client Worker
// answering /clients/api/: a link opens its gallery, filters and selection work, a share is made,
// the gallery's page lays out its sections and notes in every sort, a share link shows the page
// with every way to share hidden, and nothing breaks the CSP. The joined tests (tests/e2e/ at the root) open it against the real
// Worker.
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
  what: [i % 2 === 0 ? "Candid" : "Portrait"],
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
const standIn = async (page: Page, session: unknown = SESSION): Promise<{ shares: unknown[] }> => {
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
    if (path === "/clients/api/session") return route.fulfill({ json: session });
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
      await page.goto("./studio/clients/#a-client.token");
      await expect(page.locator("[data-title]")).toHaveText("Sample wedding");
      await expect(page).toHaveURL(/\/studio\/clients\/$/);
      await expect(page.locator("li[data-photo]")).toHaveCount(12);
      await expect(page.locator("[data-jump]")).toHaveCount(3);

      await page.locator("[data-tb-filter] summary").click();
      await page.locator('.cg-pop .chip[data-v="Candid"]').click();
      await expect(page.locator("li[data-photo]:visible")).toHaveCount(6);
      await expect(page.locator("[data-share-view]")).toHaveText("Share these 6");
      await page.keyboard.press("Escape");
      await page.locator("[data-tb-active] .chip").click();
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

/** The sample gallery with a page: a welcome note, a section of portraits and two notes. */
const PAGED = {
  ...SESSION,
  gallery: {
    ...SESSION.gallery,
    page: {
      flow: "time",
      intro: "Thank you both! **Enjoy** these.",
      top: { layout: "side", covers: ["p5", "p2"] },
      sections: [{ id: "portraits", title: "Portraits", rule: { what: ["Portrait"] } }],
      blocks: [
        { id: "hello", type: "note", text: "The first look.", width: 1, at: { before: "p1" } },
        { id: "toast", type: "text", text: "Then the toasts.", at: { end: "portraits" } },
      ],
    },
  },
};

test.describe("a gallery's page", () => {
  test(
    "lays out its sections and notes, sorts, and thins with the filters",
    { tag: ["@sanity"] },
    async ({ page }) => {
      const csp = await watchCsp(page);
      await standIn(page, PAGED);
      await page.goto("./studio/clients/#a-client.token");
      await expect(page.locator("[data-intro]")).toContainText("Thank you both! Enjoy these.");
      await expect(page.locator(".media-hero")).toHaveAttribute("data-layout", "side");
      await expect(page.locator(".media-hero .cg-hero")).toHaveCount(2);
      const rows = page.locator("[data-row]");
      await expect(rows).toHaveCount(4);
      await expect(page.locator("#row-portraits h2")).toContainText("Portraits");
      await expect(page.locator("#row-portraits li[data-photo]")).toHaveCount(6);
      await expect(page.locator('[data-block="hello"]')).toHaveClass(/pg-1/);
      await expect(page.locator("#row-portraits li").last()).toHaveAttribute("data-block", "toast");

      const sort = page.locator("[data-tb-sort]");
      await sort.selectOption("newest");
      await expect(page.locator("li[data-photo]").first()).toHaveAttribute("data-photo", "p12");
      await sort.selectOption("az");
      await expect(rows).toHaveCount(1);
      await expect(page.locator("[data-block]")).toHaveCount(0);
      await expect(page.locator("li[data-photo]").first()).toHaveAttribute("data-photo", "p1");
      await sort.selectOption("oldest");

      await page.locator("[data-tb-filter] summary").click();
      await page.locator('.cg-pop .chip[data-v="Candid"]').click();
      await expect(page.locator("#row-portraits")).toHaveCount(0);
      await expect(page.locator('[data-block="hello"]')).toBeVisible();
      expect(await csp()).toEqual([]);
    },
  );

  test(
    "a gallery with pinned towns has a map, and a town shows its photos on the timeline",
    { tag: ["@sanity"] },
    async ({ page }) => {
      const csp = await watchCsp(page);
      const mapped = {
        ...PAGED,
        gallery: {
          ...PAGED.gallery,
          photos: PHOTOS.map((p, i) =>
            Object.assign({}, p, { where: i < 8 ? "Lenox" : "Stockbridge" }),
          ),
          places: {
            Lenox: { pin: [42.36, -73.28], country: "United States" },
            Stockbridge: { pin: [42.28, -73.31], country: "United States" },
          },
        },
      };
      await standIn(page, mapped);
      await page.goto("./studio/clients/#a-client.token");
      await page.locator("#map-tab").click();
      await expect(page.locator("#map .smap-c--on").first()).toBeAttached();
      await expect(page.locator("#map [data-towns] button")).toHaveText([
        "8 photos · Lenox",
        "4 photos · Stockbridge",
      ]);
      await page.locator('#map [data-towns] button[data-town="Stockbridge"]').click();
      await expect(page.locator("#timeline")).toBeVisible();
      await expect(page.locator("li[data-photo]")).toHaveCount(4);
      expect(await csp()).toEqual([]);
    },
  );

  test(
    "a share link shows the page with every way to share hidden",
    { tag: ["@sanity"] },
    async ({ page }) => {
      const shared = {
        ...PAGED,
        link: { id: LINK, kind: "share", download: false, whole: false },
      };
      await standIn(page, shared);
      // The client Worker answers every /s/ address with the /s/ page; the preview has only that.
      await page.route("**/s/a-share.token", async (route) =>
        route.fulfill({
          response: await route.fetch({ url: new URL("/s/", route.request().url()).href }),
        }),
      );
      await page.goto("./s/a-share.token");
      await expect(page.locator("[data-title]")).toHaveText("Sample wedding");
      await expect(page.locator("#row-portraits h2")).toContainText("Portraits");
      await expect(page.locator("[data-intro]")).toBeVisible();
      await expect(
        page.locator("[data-share-view], [data-open-links], [data-sel-share], [data-sheet]"),
      ).toHaveCount(0);
      await expect(page.locator("[data-download-view]")).toBeHidden();
      await expect(page.locator("[data-photo-share]:visible")).toHaveCount(0);
      await expect(page.locator("[data-select]")).toBeHidden();
    },
  );
});
