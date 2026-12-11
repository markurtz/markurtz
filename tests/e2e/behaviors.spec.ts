// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The site's behaviors in a browser (browser map rows 5 to 10): search and filters, the photo
// viewer, the theme button, reading without JavaScript, embeds, the 404 page, the icons and photos
// fading in over their blurred previews; and the shared fixture that fails a test on an uncaught
// page error. Every run is offline (tests/helpers/e2e.ts answers the media host).
import { expect, test, watchCsp } from "../helpers/e2e";

for (const [what, path] of [
  ["a placeholder", "hawaii-2022/1"],
  ["a photo over its blurred preview", "antarctica/1"],
])
  test(`${what}'s embed page loads with no CSP violation`, { tag: "@sanity" }, async ({ page }) => {
    const violations = await watchCsp(page);
    const response = await page.goto(`./embed/studio/${path}/`);
    expect(response?.status()).toBe(200);
    await expect(page.locator("a.cr")).toBeVisible();
    expect(await violations()).toEqual([]);
  });

/** An element's laid-out size, before any transform. */
const size = (el: HTMLElement): number[] => [el.offsetWidth, el.offsetHeight];

test(
  "a photo shows its blurred preview while it loads, then fades in over it (media N-035, media N-036)",
  { tag: "@sanity" },
  async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/_astro/avatar*", async (route) => {
      await held;
      await route.continue();
    });
    // The photo is held back, so the page's load event waits for it.
    await page.goto("./about/", { waitUntil: "domcontentloaded" });
    const pic = page.locator(".about-portrait .pic");
    const photo = pic.locator("img:not(.pic-blur)");
    const blur = pic.locator("img.pic-blur");
    await expect(photo).toHaveClass(/pic-wait/);
    await expect(photo).toHaveCSS("opacity", "0");
    await expect(blur).toBeVisible();
    // The preview fills the photo's box (before its slight zoom, which hides the blur's soft edge).
    expect(await blur.evaluate(size)).toEqual(await pic.evaluate(size));
    release();
    await expect(photo).not.toHaveClass(/pic-wait/);
    await expect(photo).toHaveCSS("opacity", "1");
    expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  },
);

test(
  "a missing path serves the 404 page, and its links work at any depth",
  { tag: "@smoke" },
  async ({ page }) => {
    const response = await page.goto("./no/such/page/");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn't here");
    await page.locator(".center-page").getByRole("link", { name: "Studio", exact: true }).click();
    await expect(page).toHaveURL(/\/studio\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Studio");
  },
);

test(
  "on a missing path, the skip link stays on the 404 page and moves focus to its content",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./no/such/page/");
    await page.keyboard.press("Tab");
    const skip = page.locator(".skip-link");
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/no\/such\/page\/#main$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn't here");
  },
);

test("search and filters narrow a list from the address", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("./professional/research/?q=sparse");
  await expect(page.locator("[data-count]")).toContainText("for “sparse”");
  const shown = await page.locator("[data-item]:visible").count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(await page.locator("[data-item]").count());
});

for (const list of ["blog", "studio", "workshop/builds"])
  test(
    `/${list}/ keeps every item when a shared link adds tracking parameters`,
    { tag: "@sanity" },
    async ({ page }) => {
      await page.goto(`./${list}/`);
      const all = await page.locator("[data-item]:visible").count();
      expect(all).toBeGreaterThan(0);
      await page.goto(`./${list}/?utm_source=newsletter&utm_medium=email&fbclid=aaaaaaaaaaa`);
      await expect(page.locator("[data-list][data-enhanced]")).toBeAttached();
      await expect(page.locator("[data-item]:visible")).toHaveCount(all);
      await expect(page.locator("[data-empty]")).toBeHidden();
    },
  );

test("an uncaught error in the page fails the test", { tag: "@sanity" }, async ({ page }) => {
  test.fail();
  await page.goto("./");
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("an error no handler catches");
    });
  });
  await page.waitForTimeout(100);
});

/** A page with an uploaded photo: Antarctica's first, live since 10 December 2026 (media plan N-030). */
const PHOTO_PAGE = "./studio/antarctica/1/";
/** An album with an uploaded photo, which the stepping test grows to three. */
const ALBUM = "./studio/antarctica/";
/** The photos in the stepping test's album. */
const ALBUM_SIZE = 3;

test(
  "media N-092: the photo viewer opens on a photo and steps with the arrow keys",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto(ALBUM);
    const tiles = page.locator("[data-gallery] [data-lightbox]");
    await expect(tiles.first()).toBeAttached();
    // A fixture album: the album's photo and two copies of it, each with its own address, so the
    // arrow key has a next photo to move to.
    await tiles.first().evaluate((a, total) => {
      const tile = a.parentElement as HTMLElement;
      for (let n = 2; n <= total; n++) {
        const copy = tile.cloneNode(true) as HTMLElement;
        const link = copy.querySelector("[data-lightbox]") as HTMLAnchorElement;
        link.dataset["full"] = `${link.dataset["full"]}?photo=${n}`;
        tile.parentElement?.append(copy);
      }
    }, ALBUM_SIZE);
    const photos = await tiles.count();
    expect(photos).toBe(ALBUM_SIZE);
    await tiles.first().click();
    const viewer = page.locator("dialog.pv");
    await expect(viewer).toBeVisible();
    await expect(viewer.locator("[data-pos]")).toHaveText(`1 / ${photos}`);
    // The photo itself loads from the media host.
    await expect
      .poll(() =>
        viewer
          .locator("img")
          .first()
          .evaluate((i: HTMLImageElement) => i.naturalWidth),
      )
      .toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
    await expect(viewer.locator("[data-pos]")).toHaveText(`2 / ${photos}`);
    await expect(viewer.locator(".pv-frame.on img")).toHaveAttribute("src", /\?photo=2$/);
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.locator("[data-pos]")).toHaveText(`1 / ${photos}`);
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  },
);

test(
  "the theme button cycles System, Light and Dark and remembers it",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./");
    const button = page.locator("[data-theme-toggle]");
    await button.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await button.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  },
);

test.describe(
  "without JavaScript (0.1.0 public-site N-069, media N-092)",
  { tag: "@sanity" },
  () => {
    test.use({ javaScriptEnabled: false });

    test("an album's photo links to its own page, and that page's photo to its file", async ({
      page,
    }) => {
      await page.goto(ALBUM);
      const tile = page.locator("[data-gallery] [data-lightbox]").first();
      await expect(tile).toHaveAttribute("href", /studio\/antarctica\/1\/$/);
      await page.goto(PHOTO_PAGE);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Silence at the Bottom");
      await expect(page.locator("[data-lightbox]").first()).toHaveAttribute(
        "href",
        /^https:\/\/.+\.(webp|jpe?g)$/,
      );
    });

    for (const path of [
      "professional/research/",
      "professional/software/",
      "professional/speaking/",
      "workshop/builds/",
      "workshop/designs/",
      "studio/",
      "blog/",
    ])
      test(`/${path} reads in full`, async ({ page }) => {
        await page.goto(`./${path}`);
        const items = await page.locator("[data-item]").count();
        expect(items).toBeGreaterThan(0);
        await expect(page.locator("[data-item]:visible")).toHaveCount(items);
      });
  },
);

test(
  "embed pages fill the frame, credit the photo and stay out of search",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("./embed/studio/hawaii-2022/1/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await expect(page.locator("main img")).toBeVisible();
    await expect(page.locator("a.cr")).toHaveAttribute("href", /\/studio\/hawaii-2022\/1\/$/);
  },
);

test(
  "photo pages carry their own link-preview image",
  { tag: "@sanity" },
  async ({ page, request, baseURL }) => {
    await page.goto("./studio/hawaii-2022/1/");
    const og = (await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "";
    const key = /\/media\/og\/([a-z0-9-]+)\.jpg$/.exec(og)?.[1];
    expect(key, og).toBeTruthy();
    const response = await request.get(new URL(`media/og/${key}.jpg`, baseURL).href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/jpeg");
  },
);

test(
  "the favicon, touch icon and manifest load from the site root (N-099)",
  { tag: "@smoke" },
  async ({ request, baseURL }) => {
    const get = async (path: string) => {
      const response = await request.get(new URL(path, baseURL).href);
      expect(response.status(), path).toBe(200);
      return response;
    };
    await Promise.all(["favicon.ico", "favicon.svg", "apple-touch-icon.png"].map(get));
    const manifest = (await (await get("site.webmanifest")).json()) as { icons: { src: string }[] };
    await Promise.all(manifest.icons.map(async (icon) => get(icon.src)));
  },
);
