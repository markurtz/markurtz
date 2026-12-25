// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's behaviors in a browser: search and filters, the photo
// viewer, the theme button, reading without JavaScript, embeds, the 404 page, the icons and photos
// fading in over their blurred previews, Cook and the dock with one recipe or several, Build mode
// for a project's guide, the Download button; and the shared fixture that fails a test on an uncaught page error. Every run is offline (tests/helpers/e2e.ts answers the media host).
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Locator, Page } from "@playwright/test";
import { axeViolations, expect, test, watchCsp } from "../helpers/e2e";
import { siteConfig } from "../../src/site.config";

/**
 * The recipe courses' rails and the groups of Mains, from the real recipes. Breakfast and Desserts
 * have one recipe each, so they share a rail.
 */
const COURSES = [
  "Mains",
  "Sides",
  "Salads",
  "Breads",
  "Starters",
  "Sauces",
  "Breakfast",
  "Desserts",
  "Drinks",
];
const MAIN_GROUPS = ["Chicken", "Beef", "Turkey", "Pork", "Pasta", "Vegetarian", "Flatbreads"];

test(
  "a photo's embed page loads over its blurred preview with no CSP violation",
  { tag: "@sanity" },
  async ({ page }) => {
    const violations = await watchCsp(page);
    const response = await page.goto("./embed/studio/albums/antarctica/01/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("a.cr")).toBeVisible();
    expect(await violations()).toEqual([]);
  },
);

/** An element's laid-out size, before any transform. */
/** A box's middle, across. */
const middle = (b: { x: number; width: number }): number => b.x + b.width / 2;

const size = (el: HTMLElement): number[] => [el.offsetWidth, el.offsetHeight];

test(
  "a photo shows its blurred preview while it loads, then fades in over it",
  { tag: "@sanity" },
  async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((done) => {
      release = done;
    });
    // The portrait is Home's first picture on the media host, which the test's fixture answers.
    await page.route("**/home/01/*", async (route) => {
      await held;
      await route.fallback();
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
  async ({ page, browserName }) => {
    await page.goto("./no/such/page/");
    // WebKit on macOS moves focus to links only with Alt held, as Safari does by default.
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
    const skip = page.locator(".skip-link");
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/no\/such\/page\/#main$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn't here");
  },
);

test("search and filters narrow a list from the address", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("./professional/research/?q=sparse");
  await expect(page.locator("[data-count]")).toContainText(" of ");
  const shown = await page.locator("[data-item]:visible").count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(await page.locator("[data-item]").count());
});

for (const list of ["blog", "studio", "lab/projects", "lab/recipes"])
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

test(
  "Recipes groups by course, with Mains' groups as sub-headings a filter keeps in step",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./lab/recipes/");
    await expect(page.locator("[data-list][data-enhanced]")).toBeAttached();
    await expect(page.locator("[data-groups] .rail-y")).toHaveText(COURSES);
    await expect(page.locator("#g-mains .rail-s")).toHaveText(MAIN_GROUPS);
    await page.locator("#q").fill("carnitas");
    await expect(page.locator("[data-groups] .rail-y:visible")).toHaveText(["Mains"]);
    await expect(page.locator("#g-mains .rail-s:visible")).toHaveText(["Pork"]);
    await page.locator("#q").fill("");
    /** Picks one course in the Filters panel, in place of any picked before. */
    const course = async (value: string): Promise<void> => {
      await page.locator("[data-filters-open]").click();
      await page.locator("[data-filters-clear]").click();
      await page.locator(`[data-filters] [data-param="course"][data-value="${value}"]`).click();
      await page.locator("[data-filters-show]").click();
    };
    await course("salad");
    await expect(page.locator("[data-groups] .rail-s:visible")).toHaveCount(0);
    await course("main");
    await expect(page.locator("#g-mains .rail-s:visible")).toHaveText(MAIN_GROUPS);
  },
);

test(
  "a page in a header list opens on a click, in every engine",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./");
    const arrow = page.locator(".nav-arrow").first();
    await arrow.click();
    await expect(arrow).toHaveAttribute("aria-expanded", "true");
    const link = page.locator(".nav-pages:visible a").first();
    const to = new URL((await link.getAttribute("href")) as string, page.url()).href;
    // A click focuses nothing in Safari, so the list must not close before the link takes it.
    await link.click();
    await expect(page).toHaveURL(to);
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

/** A page with an uploaded photo: Antarctica's first, live since 10 December 2026. */
const PHOTO_PAGE = "./studio/albums/antarctica/01/";
/** An album with an uploaded photo, which the stepping test grows to three. */
const ALBUM = "./studio/albums/antarctica/";
/** The photos in the stepping test's album. */
const ALBUM_SIZE = 3;

test(
  "the photo viewer opens on a photo and steps with the arrow keys",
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
  "a click beside the photo in the viewer closes it, and a click on the photo doesn't",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./studio/albums/antarctica/");
    await page.locator("[data-lightbox]").first().click();
    const viewer = page.locator("dialog.pv");
    const photo = viewer.locator(".pv-frame.on img");
    await expect
      .poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth))
      .toBeGreaterThan(0);
    const frame = (await viewer.locator(".pv-frame.on").boundingBox())!;
    const shown = (await photo.boundingBox())!;
    // The photo is as large as it shows, so the frame has room beside it or above it.
    const beside = shown.x - frame.x;
    const above = shown.y - frame.y;
    expect(Math.max(beside, above)).toBeGreaterThan(8);
    await page.mouse.click(shown.x + shown.width / 2, shown.y + shown.height / 2);
    await expect(viewer).toBeVisible();
    const [x, y] =
      beside > above
        ? [shown.x - 4, shown.y + shown.height / 3]
        : [shown.x + shown.width / 3, shown.y - 4];
    expect(
      await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.className, [x, y]),
    ).toContain("pv-frame");
    await page.mouse.click(x, y);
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

test.describe("without JavaScript", { tag: "@sanity" }, () => {
  test.use({ javaScriptEnabled: false });

  test("an album's photo links to its own page, and that page's photo to its file", async ({
    page,
  }) => {
    await page.goto(ALBUM);
    const tile = page.locator("[data-gallery] [data-lightbox]").first();
    await expect(tile).toHaveAttribute("href", /studio\/albums\/antarctica\/01\/$/);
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
    "lab/projects/",
    "lab/recipes/",
    "studio/",
    "blog/",
  ])
    test(`/${path} reads in full`, async ({ page }) => {
      await page.goto(`./${path}`);
      const items = await page.locator("[data-item]").count();
      expect(items).toBeGreaterThan(0);
      await expect(page.locator("[data-item]:visible")).toHaveCount(items);
    });
});

test(
  "embed pages fill the frame, credit the photo and stay out of search",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("./embed/studio/albums/antarctica/01/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await expect(page.getByRole("img", { name: /photo 1 of 1$/ })).toBeVisible();
    await expect(page.locator("a.cr")).toHaveAttribute(
      "href",
      /\/studio\/albums\/antarctica\/01\/$/,
    );
  },
);

test(
  "photo pages carry their own link-preview image",
  { tag: "@sanity" },
  async ({ page, request, baseURL }) => {
    await page.goto("./studio/albums/antarctica/01/");
    const og = (await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "";
    const key = /\/media\/og\/([a-z0-9-]+)\.jpg$/.exec(og)?.[1];
    expect(key, og).toBeTruthy();
    const response = await request.get(new URL(`media/og/${key}.jpg`, baseURL).href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/jpeg");
  },
);

test(
  "the favicon, touch icon and manifest load from the site root",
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
  "a tab one folder deeper leaves the kept header and footer linking where a fresh load does",
  { tag: "@sanity" },
  async ({ page }) => {
    const links = async (): Promise<string[]> =>
      page
        .locator(".site-head a[href], .site-foot a[href]")
        .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
    await page.goto("./studio/");
    await page.locator("[data-tabs] a", { hasText: "Map" }).click();
    await expect(page).toHaveURL(/\/studio\/map\/$/);
    await expect(page.locator("[data-tabs] a[aria-current='page']")).toHaveText(/Map/);
    const kept = await links();
    await page.reload();
    expect(kept).toEqual(await links());
  },
);

test(
  "the header's border follows the scroll after a tab band's switch, as on a fresh load",
  { tag: "@sanity" },
  async ({ page }) => {
    const head = page.locator(".site-head");
    await page.goto("./studio/");
    await expect(head).not.toHaveClass(/is-scrolled/);
    await page.locator("[data-tabs] a", { hasText: "Map" }).click();
    await expect(page).toHaveURL(/\/studio\/map\/$/);
    await page.evaluate(() => scrollTo(0, 0));
    await expect(head).not.toHaveClass(/is-scrolled/);
    await page.evaluate(() => {
      document.body.style.minHeight = "300vh";
      scrollTo(0, 400);
    });
    await expect(head).toHaveClass(/is-scrolled/);
    await page.evaluate(() => scrollTo(0, 0));
    await expect(head).not.toHaveClass(/is-scrolled/);
  },
);

test.describe("Lab's lists", { tag: "@sanity" }, () => {
  const LISTS = [
    ["lab/projects/", "Projects"],
    ["lab/recipes/", "Recipes"],
    ["lab/experiments/", "Experiments"],
  ] as const;

  for (const [path, name] of LISTS)
    test(`/${path} shows Lab's tab band, ${name} current, apart from the filters and with no toolkit button`, async ({
      page,
    }) => {
      await page.goto(`./${path}`);
      const tabs = page.getByRole("navigation", { name: "Lab" });
      await expect(tabs.getByRole("link")).toHaveText([/Projects/, /Recipes/, /Experiments/]);
      await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(tabs.getByRole("link", { name: new RegExp(name) })).toHaveAttribute(
        "aria-current",
        "page",
      );
      // The tabs sit above the list, outside it: the filter bar is the list's own.
      await expect(page.locator("[data-list] nav.tab-band, nav.tab-band .seg")).toHaveCount(0);
      const filters = page.locator("[data-list] .seg");
      if ((await filters.count()) > 0) {
        const [tabsBox, filtersBox] = await Promise.all([
          tabs.boundingBox(),
          filters.boundingBox(),
        ]);
        expect((tabsBox?.y ?? 0) + (tabsBox?.height ?? 0)).toBeLessThanOrEqual(filtersBox?.y ?? 0);
      }
      await expect(page.getByRole("link", { name: "See my toolkit" })).toHaveCount(0);
    });

  test("/lab/experiments/ shows its empty state centered, with a way to Projects", async ({
    page,
  }) => {
    await page.goto("./lab/experiments/");
    const box = page.locator("main .empty-state");
    await expect(box).toBeVisible();
    await expect(box.locator(".empty-state-h")).toHaveText("No experiments posted right now.");
    await expect(box.getByRole("link", { name: "See my projects" })).toHaveAttribute(
      "href",
      /lab\/projects\/$/,
    );
    await expect(page.locator("[data-list]")).toHaveCount(0);
    const [frame, own] = await Promise.all([
      box.locator("xpath=..").boundingBox(),
      box.locator(".empty-state-h").boundingBox(),
    ]);
    if (!frame || !own) throw new Error("the empty state has no box");
    expect(Math.abs(middle(own) - middle(frame))).toBeLessThanOrEqual(2);
  });
});
test(
  "a recipe scales from a quick pick, a typed scale or a number of servings, and remembers it",
  { tag: "@sanity" },
  async ({ page }) => {
    // A real recipe for four, whose first ingredient is 1 cup of quinoa.
    await page.goto("./lab/recipes/mediterranean-quinoa-salad/");
    const aids = page.locator("[data-rc-aids]");
    const custom = aids.getByRole("textbox", { name: "Scale by" });
    const servings = aids.getByRole("textbox", { name: "Servings" });
    const flour = page.locator('.rc-list [data-rc-ing="0"] .amt');
    const fact = page.locator("[data-rc-serves]");
    const pick = (name: string) => aids.getByRole("button", { name, exact: true });
    await expect(servings).toHaveValue("4");
    await expect(custom).toHaveValue("1");
    await expect(pick("1×")).toHaveAttribute("aria-pressed", "true");

    await servings.fill("6");
    await expect(custom).toHaveValue("1.5");
    await expect(flour).toHaveText("1 ½ cups");
    await expect(fact).toHaveText("6");
    await expect(pick("1×")).toHaveAttribute("aria-pressed", "false");

    await custom.fill("1 1/2x");
    await custom.press("Enter");
    await expect(custom).toHaveValue("1.5");
    await expect(page.locator("[data-rc-live]")).toHaveText("Scaled to 1.5×, 6 servings");

    await custom.fill("1/2");
    await expect(servings).toHaveValue("2");
    await expect(pick("½×")).toHaveAttribute("aria-pressed", "true");

    await custom.fill("lots");
    await expect(custom).toHaveAttribute("aria-invalid", "true");
    await custom.blur();
    await expect(custom).toHaveValue("0.5");

    await pick("2×").click();
    await expect(servings).toHaveValue("8");
    await expect(custom).toHaveValue("2");
    await expect(flour).toHaveText("2 cups");
    await page.reload();
    await expect(servings).toHaveValue("8");
    await expect(pick("2×")).toHaveAttribute("aria-pressed", "true");
  },
);
/**
 * The cooking dock. Not getByRole("region", { name }): Playwright 1.65's Firefox crashes when axe
 * runs on a page where Playwright has worked out a region's name (1.66 doesn't). The first test
 * checks the role and the name as attributes instead.
 */
const cookDock = (page: Page): Locator => page.locator('[data-dock="cook"]');

test.describe("cooking", { tag: "@sanity" }, () => {
  test("Cook opens the dock over the page at the first step; Close leaves the bar with its step and timer", async ({
    page,
  }) => {
    // A real recipe of five steps: the first has a 5 to 6 minute timer.
    await page.goto("./lab/recipes/refried-black-beans/");
    const dock = cookDock(page);
    await expect(dock).toBeHidden();
    await expect(dock).toHaveRole("region");
    await expect(dock).toHaveAttribute("aria-label", "Cooking");
    await page.getByRole("button", { name: "Cook", exact: true }).click();
    await expect(dock.locator("[data-dock-sheet]")).toBeVisible();
    await expect(dock.getByRole("heading", { name: "Cooking Refried black beans" })).toBeFocused();
    await expect(
      dock.getByText("Refried black beans · Step 1 of 5", { exact: true }),
    ).toBeVisible();
    await expect(dock.getByRole("button", { name: "Back" })).toBeDisabled();

    // A timer from the step runs in the Timers card and on the page.
    await dock.getByRole("button", { name: /^Start 5.6 minutes timer$/ }).click();
    const runs = dock.locator("[data-dock-runs]");
    await expect(runs).toContainText("Refried black beans, step 1");
    await expect(runs).toContainText(/5:\d\d|6:00/);
    await dock.getByRole("button", { name: "Next" }).click();
    await expect(
      dock.getByText("Refried black beans · Step 2 of 5", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".rc-step .rc-timer--on")).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);

    // Esc closes it to the bar, which shows the timer; the bar's button opens it again.
    await page.keyboard.press("Escape");
    const open = dock.getByRole("button", { name: "Open" });
    await expect(open).toBeFocused();
    await expect(dock.locator("[data-dock-status]")).toContainText(
      /Refried black beans · timer \d:\d\d/,
    );
    await open.click();
    await expect(
      dock.getByText("Refried black beans · Step 2 of 5", { exact: true }),
    ).toBeVisible();
  });

  test("two recipes cook together across pages, with one shopping list; Clear empties the dock", async ({
    page,
  }) => {
    await page.goto("./lab/recipes/refried-black-beans/");
    await page.getByRole("button", { name: "Cook", exact: true }).click();
    const dock = cookDock(page);
    await dock.getByRole("link", { name: "Add another" }).click();
    await expect(page).toHaveURL(/lab\/recipes\/$/);
    // Still there on the recipes list, closed.
    await expect(dock.locator("[data-dock-status] li")).toHaveCount(1);
    await page.goto("./lab/recipes/broccoli-rabe/");
    await page.getByRole("button", { name: "Cook", exact: true }).click();
    await expect(dock.getByRole("heading", { name: "Cooking 2 recipes" })).toBeVisible();
    const cards = dock.locator("[data-dock-panel]");
    await expect(cards).toHaveCount(2);
    await cards.nth(0).getByRole("button", { name: "Next" }).click();
    await expect(cards.nth(0)).toContainText("Step 2 of 5");
    await expect(cards.nth(1)).toContainText(/Step 1 of \d+/);
    await expect(dock.locator("[data-dock-shop] li").filter({ hasText: "garlic" })).toHaveCount(1);
    await expect(dock.getByText("All 2 recipes combined.")).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    await dock.getByRole("button", { name: "Clear" }).click();
    await expect(dock).toBeHidden();
    await page.reload();
    await expect(dock).toBeHidden();
  });
});

/**
 * A project's guide as its Guide page puts it in the dock (Build), with a step photo on the media
 * host and a tool linked to Toolkit. No real project has a guide yet, so the test puts this one in
 * the browser's dock before the page loads, as Build would have.
 */
const GUIDE = {
  slug: "lab/projects/bench",
  title: "Bench",
  kind: "guide",
  weights: {},
  swaps: [[], []],
  ingredients: [
    { name: "2x4 boards", amount: { from: 6, unit: "" } },
    { name: "screws", amount: { from: 24, unit: "" } },
  ],
  steps: [
    {
      n: 1,
      parts: [
        { kind: "text", text: "Cut " },
        { kind: "ingredient", index: 0 },
        { kind: "text", text: " on the " },
        { kind: "tool", name: "Ryobi table saw" },
        { kind: "text", text: "." },
      ],
      uses: [0],
      photo: {
        src: new URL("lab/projects/bench/01/0123abcd/480.webp", siteConfig.media).href,
        width: 480,
        height: 320,
        alt: "The cut boards.",
      },
      tools: [{ name: "Ryobi table saw", href: "../../toolkit/?for=lab/projects/bench" }],
    },
    {
      n: 2,
      parts: [
        { kind: "text", text: "Fix the frame with " },
        { kind: "ingredient", index: 1 },
        { kind: "text", text: "." },
      ],
      uses: [1],
    },
  ],
};

test.describe("building", { tag: "@sanity" }, () => {
  test("Build mode shows one step at a time with its photo, tools and a checklist it keeps", async ({
    page,
  }) => {
    await page.addInitScript((guide) => {
      // Only on the first load: the dock's own writes carry on from there.
      if (localStorage.getItem("cook.set") !== null) return;
      localStorage.setItem("cook.set", JSON.stringify([guide.slug]));
      localStorage.setItem("cook.recipes", JSON.stringify({ [guide.slug]: guide }));
    }, GUIDE);
    await page.goto("./lab/recipes/");
    const dock = cookDock(page);
    await expect(dock.locator("[data-dock-status] li")).toHaveText("Bench · step 1 of 2");
    await dock.getByRole("button", { name: "Open" }).click();
    await expect(dock.getByRole("heading", { name: "Building Bench" })).toBeVisible();
    const card = dock.locator("[data-dock-panel]");
    await expect(card).toContainText("Bench · Step 1 of 2");
    await expect(card.locator("[data-dock-step]")).toContainText("Cut");
    const photo = card.getByRole("img", { name: "The cut boards." });
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);
    await expect(card.getByRole("link", { name: "Ryobi table saw" })).toBeVisible();
    const list = card.getByRole("list", { name: "This step's checklist" });
    const boards = list.getByRole("checkbox", { name: /boards/ });
    await boards.check();
    expect(await axeViolations(page)).toEqual([]);

    await card.getByRole("button", { name: "Next" }).click();
    await expect(card).toContainText("Step 2 of 2");
    await expect(photo).toBeHidden();
    await expect(list.getByRole("checkbox")).toHaveCount(1);
    // The step and the tick are kept: after a reload, Back finds the box still ticked.
    await page.reload();
    await dock.getByRole("button", { name: "Open" }).click();
    await expect(card).toContainText("Step 2 of 2");
    await card.getByRole("button", { name: "Back" }).click();
    await expect(list.getByRole("checkbox", { name: /boards/ })).toBeChecked();
    // The shopping list holds the guide's materials.
    await expect(dock.locator("[data-dock-shop] li")).toHaveText(["6 2x4 boards", "24 screws"]);
  });
});

test(
  "an album's camera chip opens Toolkit with only its gear marked, focus on the line at the top, and Back returns",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./studio/albums/antarctica/");
    const link = page.locator(".dv-chips").getByRole("link", { name: "EOS R8" });
    // Without scripts the link lands on the camera itself; with them the address comes off.
    await expect(link).toHaveAttribute(
      "href",
      /toolkit\/\?for=studio\/albums\/antarctica#cameras-eos-r8$/,
    );
    await link.click();
    await expect(page).toHaveURL(/\/toolkit\/\?for=studio\/albums\/antarctica$/);
    const line = page.locator('[data-tk-for="studio/albums/antarctica"]');
    await expect(line).toBeVisible();
    await expect(line).toBeFocused();
    await expect(line).toContainText("Showing what I used for");
    await expect(page.locator(".is-used .chip")).toHaveText([
      "EOS R8",
      "RF24-240mm F4-6.3 IS USM",
      "Adobe Lightroom",
    ]);
    await expect(page.locator(".is-used .tk-used")).toHaveText([
      "Used here",
      "Used here",
      "Used here",
    ]);
    await line.getByRole("button", { name: "Clear" }).click();
    await expect(page.locator(".is-used")).toHaveCount(0);
    await expect(line).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/studio\/albums\/antarctica\/$/);
  },
);

/**
 * No real project has files yet, so the test puts the Download button's sample on Kitchen table
 * (tests/fixtures/download-menu.snap, kept equal to the component by its unit test) and serves the
 * two files it lists from a server of its own on another port: another origin, as the media host
 * is. WebKit doesn't start a download for a file from another origin that page.route answers, so
 * the files come from a real server.
 *
 * @returns Stops the files' server.
 */
const withMenu = async (page: Page): Promise<() => Promise<void>> => {
  const files = createServer((_, res) => {
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
    });
    res.end("file");
  });
  await new Promise<void>((go) => files.listen(0, "127.0.0.1", go));
  const { port } = files.address() as AddressInfo;
  const menu = (
    await readFile(new URL("../fixtures/download-menu.snap", import.meta.url), "utf8")
  ).replaceAll(siteConfig.media, `http://127.0.0.1:${port}/`);
  await page.route("**/lab/projects/kitchen-table/", async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(
      '<div class="dv-acts">',
      `<div class="dv-acts">${menu}`,
    );
    await route.fulfill({ response, body: html });
  });
  return () => new Promise<void>((done) => files.close(() => done()));
};

test.describe("downloading", () => {
  test(
    "the Download button lists each file, closes on Escape, and Download all fetches every file",
    { tag: "@sanity" },
    async ({ page }) => {
      const stop = await withMenu(page);
      try {
        await page.goto("./lab/projects/kitchen-table/");
        const summary = page.locator("[data-download] > summary");
        await expect(summary).toHaveAccessibleName("Download files from Kitchen table");
        await summary.click();
        const rows = page.locator("[data-download] .dl-list a");
        await expect(rows).toHaveCount(3);
        await expect(rows.first()).toContainText("The plans");
        await expect(rows.first()).toContainText("PDF · 14 pages · 2.4 MB");
        expect(await axeViolations(page)).toEqual([]);
        // Escape closes it and puts focus back on the button.
        await rows.first().focus();
        await page.keyboard.press("Escape");
        await expect(rows.first()).toBeHidden();
        await expect(summary).toBeFocused();
        // A click elsewhere closes it too.
        await summary.click();
        await page.locator("h1").click();
        await expect(rows.first()).toBeHidden();
        // Download all starts both files, one after the other, and the page stays.
        await summary.click();
        const names: string[] = [];
        page.on("download", (d) => names.push(d.suggestedFilename()));
        await page.getByRole("button", { name: "Download all" }).click();
        await expect.poll(() => names.toSorted()).toEqual(["plans.pdf", "top.step"]);
        await expect(page.locator("[data-dl-live]")).toHaveText("Downloading 2 files");
        await expect(summary).toBeFocused();
        await expect(rows.first()).toBeHidden();
        await expect(page).toHaveURL(/lab\/projects\/kitchen-table\/$/);
      } finally {
        await stop();
      }
    },
  );
});
