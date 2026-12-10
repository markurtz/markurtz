// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The built site in a browser: every page answers with its heading, has no accessibility
// violations, keeps working without JavaScript, and its machine files parse.
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Records every Content Security Policy violation on the page, from before its first script. */
const watchCsp = async (page: Page): Promise<() => Promise<string[]>> => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (e) =>
      seen.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  return () =>
    page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
};

/** One page of each kind, by path under the site's base, with its heading. */
const PAGES = [
  ["", "Mark Kurtz"],
  ["professional/", "Professional"],
  ["professional/software/", "Software"],
  ["professional/research/", "Research"],
  ["professional/speaking/", "Speaking"],
  ["workshop/", "Workshop"],
  ["workshop/builds/", "Builds"],
  ["workshop/designs/kitchen-table/", "Kitchen table"],
  ["colophon/", "How this site is made"],
  ["studio/", "Studio"],
  ["studio/antarctica/", "Silence at the Bottom of the World"],
  ["studio/antarctica/1/", "Silence at the Bottom of the World"],
  ["studio/hawaii-2022/1/", "The Road to Hana"],
  ["blog/", "Blog"],
  ["about/", "Hi, I'm Mark."],
  ["uses/", "My kit"],
  ["privacy/", "Privacy"],
  ["accessibility/", "Accessibility"],
] as const;

for (const [path, heading] of PAGES) {
  test(
    `/${path} renders with no accessibility violations`,
    path === "" ? { tag: "@smoke" } : {},
    async ({ page }) => {
      const violations = await watchCsp(page);
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      const response = await page.goto(`./${path}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
      await expect(
        page
          .getByRole("navigation", { name: "Footer" })
          .getByRole("link", { name: "Accessibility" }),
      ).toHaveCount(1);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
        ),
      ).toEqual([]);
      expect(errors).toEqual([]);
      expect(await violations()).toEqual([]);
    },
  );
}

test("a photo's embed page loads with no CSP violation", async ({ page }) => {
  const violations = await watchCsp(page);
  const response = await page.goto("./embed/studio/hawaii-2022/1/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("a.cr")).toBeVisible();
  expect(await violations()).toEqual([]);
});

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

test("search and filters narrow a list from the address", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("./professional/research/?q=sparse");
  await expect(page.locator("[data-count]")).toContainText("for “sparse”");
  const shown = await page.locator("[data-item]:visible").count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(await page.locator("[data-item]").count());
});

/** A page with an uploaded photo: Antarctica's first, live since 10 December 2026 (media plan N-030). */
const PHOTO_PAGE = "./studio/antarctica/1/";
/** If that photo were ever taken down, the page would show a placeholder with no viewer. */
const NO_PHOTOS = "no uploaded photo on the page; this runs once there is one";

test("the photo viewer opens on a photo and steps with the arrow keys", async ({ page }) => {
  await page.goto(PHOTO_PAGE);
  const photos = await page.locator("[data-lightbox]").count();
  test.skip(photos === 0, NO_PHOTOS);
  await page.locator("[data-lightbox]").first().click();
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
  await expect(viewer.locator("[data-pos]")).toHaveText(`${photos > 1 ? 2 : 1} / ${photos}`);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
});

test("the theme button cycles System, Light and Dark and remembers it", async ({ page }) => {
  await page.goto("./");
  const button = page.locator("[data-theme-toggle]");
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("photos link to their files", async ({ page }) => {
    await page.goto(PHOTO_PAGE);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Silence at the Bottom");
    test.skip((await page.locator("[data-lightbox]").count()) === 0, NO_PHOTOS);
    expect(await page.locator("[data-lightbox]").first().getAttribute("href")).toBeTruthy();
  });

  test("lists read in full", async ({ page }) => {
    await page.goto("./professional/research/");
    await expect(page.locator("[data-item]:visible")).toHaveCount(
      await page.locator("[data-item]").count(),
    );
  });
});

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

test("photo pages carry their own link-preview image", async ({ page, request, baseURL }) => {
  await page.goto("./studio/hawaii-2022/1/");
  const og = (await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "";
  const key = /\/media\/og\/([a-z0-9-]+)\.jpg$/.exec(og)?.[1];
  expect(key, og).toBeTruthy();
  const response = await request.get(new URL(`media/og/${key}.jpg`, baseURL).href);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/jpeg");
});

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

test(
  "the feeds, sitemap and machine files parse",
  { tag: "@smoke" },
  async ({ request, baseURL }) => {
    const get = async (path: string): Promise<string> => {
      const response = await request.get(new URL(path, baseURL).href);
      expect(response.status(), path).toBe(200);
      return response.text();
    };
    expect(await get("blog/feed.xml")).toContain('<rss version="2.0"');
    expect(await get("blog/atom.xml")).toContain('<feed xmlns="http://www.w3.org/2005/Atom"');
    const feed = JSON.parse(await get("blog/feed.json")) as { version: string; items: unknown[] };
    expect(feed.version).toBe("https://jsonfeed.org/version/1.1");
    expect(feed.items.length).toBeGreaterThan(0);
    expect(await get("sitemap.xml")).toContain("<urlset");
    expect(await get("robots.txt")).toContain("Sitemap:");
    expect(await get("llms.txt")).toMatch(/^# Mark Kurtz/);
    expect(await get(".well-known/security.txt")).toMatch(/^Contact: /m);
  },
);
