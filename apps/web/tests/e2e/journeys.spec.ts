// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a visitor does, start to finish, on the built site: search a list; filter it and pick a
// year; follow a chip to what it names; clear a search that found nothing; open a list from an address with odd parameters; cycle
// the theme; play a video under the page's CSP; read the 404, link-expired and embed pages with
// assistive technology; print the Professional page from the dark theme; meet a photo that fails
// to load; see photos without JavaScript; and browse the site built under /dev/.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { siteConfig } from "../../src/site.config";
import { axeViolations, expect, test, watchCsp } from "../helpers/e2e";
import { BUILD_ROOT, OFFLINE_MEDIA, TARGETS } from "../helpers/site";

/** How light a CSS color is, from 0 (black) to 1 (white), by its average channel. */
const lightness = (color: string): number => {
  const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return (r + g + b) / 3 / 255;
};

/** Below this a background reads as dark, above it as light. */
const MIDDLE = 0.5;

/** The page's background color. */
const background = (page: import("@playwright/test").Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe("lists", { tag: "@sanity" }, () => {
  test("typing a search narrows the list and puts it in the address; clearing it shows all", async ({
    page,
  }) => {
    await page.goto("./professional/research/");
    const all = await page.locator("[data-item]:visible").count();
    await page.locator("#q").fill("sparse");
    await expect(page).toHaveURL(/\?q=sparse$/);
    await expect(page.locator("[data-count]")).toContainText(" of ");
    const shown = await page.locator("[data-item]:visible").count();
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(all);
    await page.locator("#q").fill("");
    await expect(page.locator("[data-item]:visible")).toHaveCount(all);
    // The address follows once the typing pauses.
    await expect.poll(() => new URL(page.url()).search).toBe("");
  });

  test("a filter from the panel narrows the list, a sort reorders it, and its chip clears it", async ({
    page,
  }) => {
    await page.goto("./studio/");
    const all = await page.locator("[data-item]:visible").count();
    const open = page.locator("[data-filters-open]");
    await open.click();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    const pick = page.locator('[data-filters] [data-param="region"]').first();
    const value = (await pick.getAttribute("data-value")) as string;
    await pick.click();
    await expect(pick).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-filters-show]")).toContainText(/^Show \d+ /);
    await page.locator("[data-filters-show]").click();
    await expect(page.locator("[data-filters]")).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`\\?region=${value}$`));
    const regions = await page
      .locator("[data-item]:visible")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-f-region") ?? ""));
    expect(regions.length).toBeGreaterThan(0);
    for (const r of regions) expect(r.split(" ")).toContain(value);
    await page.locator("#sort").selectOption("az");
    await expect(page).toHaveURL(new RegExp(`region=${value}&sort=az$`));
    await expect(page.locator("[data-item]:visible")).toHaveCount(regions.length);
    const chip = page.locator("[data-chips] [data-drop]");
    await expect(chip).toHaveCount(1);
    await chip.click();
    await expect(page).toHaveURL(/\?sort=az$/);
    await expect(page.locator("[data-item]:visible")).toHaveCount(all);
  });

  for (const [list, card] of [
    ["studio", ".gc--over"],
    ["lab/recipes", ".gc"],
  ] as const)
    test(`a /${list}/ card follows its link from a click on its picture`, async ({ page }) => {
      await page.goto(`./${list}/`);
      const first = page.locator(`[data-groups] ${card}`).first();
      const href = (await first.locator("a.stretch").first().getAttribute("href")) as string;
      const to = new URL(href, page.url()).href;
      // Near the top left of the picture, away from the title and any badge or button.
      await first.click({ position: { x: 40, y: 40 } });
      await expect(page).toHaveURL(to);
    });

  test("a role's chip lands on its card, and All software opens the list filtered to the role", async ({
    page,
  }) => {
    await page.goto("./professional/");
    const chip = page.locator(".built-chips a.chip").first();
    const href = (await chip.getAttribute("href")) as string;
    const id = new URL(href, page.url()).hash.slice(1);
    await chip.click();
    await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
    await page.goto("./professional/");
    const all = page.locator(".built-all a").first();
    const role = new URL((await all.getAttribute("href")) as string, page.url()).searchParams.get(
      "role",
    );
    await all.click();
    await expect(page).toHaveURL(new RegExp(`[?&]role=${role}`));
    await expect(page.locator("[data-groups] .card:visible").first()).toBeVisible();
  });

  test("a project's gear chip opens Toolkit at that piece, marked", async ({ page }) => {
    await page.goto("./lab/projects/kitchen-table/");
    const chip = page.locator('.dv-chips a.chip[href*="toolkit/"]').first();
    // Toolkit takes the piece's name off the address once it has opened it, so read it first.
    const id = new URL((await chip.getAttribute("href")) ?? "", page.url()).hash.slice(1);
    expect(id).not.toBe("");
    await chip.click();
    await expect(page).toHaveURL(/toolkit\/\?for=lab\/projects\/kitchen-table/);
    await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
  });

  test("a search that finds nothing says so, and its clear button brings every item back", async ({
    page,
  }) => {
    await page.goto("./blog/");
    const all = await page.locator("[data-item]:visible").count();
    await page.goto("./blog/?q=zzzzqqqq");
    await expect(page.locator("[data-empty]")).toBeVisible();
    await expect(page.locator("[data-item]:visible")).toHaveCount(0);
    await page.locator("[data-clear]").click();
    await expect(page.locator("[data-empty]")).toBeHidden();
    await expect(page.locator("[data-item]:visible")).toHaveCount(all);
    await expect(page.locator("#q")).toHaveValue("");
    expect(new URL(page.url()).search).toBe("");
  });

  for (const [what, query] of [
    ["markup in the search", "?q=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E"],
    ["a broken escape", "?q=%E0%A4%A"],
    ["an unknown filter value and year", "?section=nowhere&year=abc"],
    ["the same filter twice", "?section=professional&section=lab"],
    ["an unknown sort", "?sort=nowhere"],
  ])
    test(`/blog/ with ${what} in the address shows the list and runs nothing`, async ({ page }) => {
      let dialogs = 0;
      page.on("dialog", async (d) => {
        dialogs++;
        await d.dismiss();
      });
      await page.goto(`./blog/${query}`);
      await expect(page.locator("[data-list][data-enhanced]")).toBeAttached();
      await expect(page.locator("[data-count]")).not.toBeEmpty();
      expect(await page.locator("[data-list] img[src='x']").count()).toBe(0);
      const shown = await page.locator("[data-item]:visible").count();
      await expect(page.locator("[data-empty]")).toBeVisible({ visible: shown === 0 });
      expect(dialogs).toBe(0);
    });
});

test.describe("the theme", { tag: "@sanity" }, () => {
  test("cycling System, Light and Dark changes the page's colors, and System follows the device", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("./");
    const button = page.locator("[data-theme-toggle]");
    expect(lightness(await background(page))).toBeLessThan(MIDDLE);
    await button.click();
    await expect(button).toHaveAttribute("aria-label", /Light/);
    expect(lightness(await background(page))).toBeGreaterThan(MIDDLE);
    await button.click();
    await expect(button).toHaveAttribute("aria-label", /Dark/);
    expect(lightness(await background(page))).toBeLessThan(MIDDLE);
    await button.click();
    await expect(button).toHaveAttribute("aria-label", /System/);
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    expect(lightness(await background(page))).toBeLessThan(MIDDLE);
    await page.emulateMedia({ colorScheme: "light" });
    expect(lightness(await background(page))).toBeGreaterThan(MIDDLE);
  });
});

test.describe("video", { tag: "@sanity" }, () => {
  test("a talk's video plays in YouTube's privacy player, with no CSP violation", async ({
    page,
  }) => {
    await page.route("https://www.youtube-nocookie.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>player</title>" }),
    );
    const csp = await watchCsp(page);
    await page.goto("./professional/speaking/");
    const video = page.locator("a.video[data-yt]").first();
    const id = (await video.getAttribute("data-yt")) as string;
    await video.click();
    const frame = page.locator(`iframe[src^="https://www.youtube-nocookie.com/embed/${id}"]`);
    await expect(frame).toBeVisible();
    await expect(frame).toBeFocused();
    expect(page.url()).not.toContain("youtube.com");
    expect(await csp()).toEqual([]);
  });
});

test.describe("pages outside the sitemap", { tag: "@sanity" }, () => {
  for (const [what, path] of [
    ["the 404 page", "no/such/page/"],
    ["the link-expired page", "link-expired/"],
    ["Lab's Experiments page", "lab/experiments/"],
    ["a photo's embed page", "embed/studio/albums/antarctica/01/"],
  ])
    for (const theme of ["light", "dark"] as const)
      test(`${what} in ${theme} has no accessibility violation`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto(`./${path}`);
        expect(await axeViolations(page)).toEqual([]);
      });
});

test.describe("print", { tag: "@sanity" }, () => {
  test("/professional/ printed from the dark theme is dark text on white, without the site's chrome", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("./professional/");
    expect(lightness(await background(page))).toBeLessThan(MIDDLE);
    await page.emulateMedia({ colorScheme: "dark", media: "print" });
    expect(lightness(await background(page))).toBe(1);
    const h1 = page.getByRole("heading", { level: 1 });
    expect(lightness(await h1.evaluate((el) => getComputedStyle(el).color))).toBeLessThan(MIDDLE);
    await expect(page.locator(".site-head")).toBeHidden();
    await expect(page.locator(".site-foot")).toBeHidden();
  });
});

test.describe("photos", { tag: "@sanity" }, () => {
  test("a photo that fails to load leaves its blurred preview, and the page carries on", async ({
    page,
  }) => {
    await page.route(`${siteConfig.media}**`, (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto("./studio/albums/antarctica/01/");
    const pic = page.locator(".pic").first();
    const photo = pic.locator("img:not(.pic-blur)");
    await expect(photo).not.toHaveClass(/pic-wait/);
    expect(await photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(0);
    await expect(pic.locator("img.pic-blur")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});

test.describe("without JavaScript", { tag: "@sanity" }, () => {
  test.use({ javaScriptEnabled: false });

  test("an album's photos show at once, and each links to its own page", async ({ page }) => {
    await page.goto("./studio/albums/antarctica/");
    const photos = page.locator(".pic > img:not(.pic-blur)");
    expect(await photos.count()).toBeGreaterThan(0);
    // Every photo is shown as it loads: none is held back for a script that never runs.
    await page.evaluate(() => {
      for (const img of document.querySelectorAll<HTMLImageElement>(".pic > img"))
        img.loading = "eager";
    });
    await page.waitForLoadState("load");
    await expect
      .poll(() =>
        photos.evaluateAll(
          (all) =>
            all.filter(
              (img) =>
                !(img as HTMLImageElement).naturalWidth || getComputedStyle(img).opacity !== "1",
            ).length,
        ),
      )
      .toBe(0);
    const link = page.locator("[data-lightbox]").first();
    await expect(link).toHaveAttribute("href", /studio\/albums\/antarctica\/01\/$/);
    await link.click();
    await expect(page).toHaveURL(/\/studio\/albums\/antarctica\/01\/$/);
  });
});

/** The site built for /dev/, the same way the integration tests build it. */
const DEV_DIR = join(BUILD_ROOT, "dev");

/** The file types the /dev/ build serves. */
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".xml": "application/xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

test.describe("the site under /dev/", { tag: "@sanity" }, () => {
  test.beforeAll(() => {
    const built = join(DEV_DIR, "index.html");
    const fresh =
      existsSync(built) && statSync(built).mtimeMs >= statSync("dist/index.html").mtimeMs;
    if (fresh) return;
    execFileSync("pnpm", ["exec", "astro", "build", "--outDir", DEV_DIR], {
      stdio: "ignore",
      env: { ...process.env, WEB_BASE_PATH: TARGETS.dev, PUBLIC_MEDIA_BASE: OFFLINE_MEDIA },
    });
  });
  test.setTimeout(180_000);

  test("its pages link, style and answer a missing path under /dev/, and stay out of search", async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL as string).origin;
    // The preview server serves the launch build, so /dev/ is answered from the dev build here,
    // as GitHub Pages would: a folder's index.html, or 404.html with status 404.
    await page.route(`${origin}/dev/**`, (route) => {
      const path = decodeURIComponent(
        new URL(route.request().url()).pathname.slice("/dev/".length),
      );
      let file = join(DEV_DIR, path);
      if (!extname(file)) file = join(file, "index.html");
      const found = existsSync(file);
      return route.fulfill({
        status: found ? 200 : 404,
        contentType: TYPES[found ? extname(file) : ".html"] ?? "application/octet-stream",
        body: readFileSync(found ? file : join(DEV_DIR, "404.html")),
      });
    });
    await page.route(`${OFFLINE_MEDIA}**`, (route) => route.fulfill({ status: 404, body: "" }));
    const response = await page.goto(`${origin}/dev/`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect(await page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
    const links = await page
      .locator("a[href]")
      .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    const local = links.filter((h) => h.startsWith(origin));
    expect(local.length).toBeGreaterThan(0);
    expect(local.filter((h) => !h.startsWith(`${origin}/dev/`))).toEqual([]);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Studio", exact: true })
      .click();
    await expect(page).toHaveURL(`${origin}/dev/studio/`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Studio");
    const missing = await page.goto(`${origin}/dev/no/such/page/`);
    expect(missing?.status()).toBe(404);
    await page.locator(".center-page").getByRole("link", { name: "Studio", exact: true }).click();
    await expect(page).toHaveURL(`${origin}/dev/studio/`);
  });
});
