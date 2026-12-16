// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's behaviors in a browser: search and filters, the photo
// viewer, the theme button, reading without JavaScript, embeds, the 404 page, the icons and photos
// fading in over their blurred previews, cook mode and cooking several recipes at once; and the
// shared fixture that fails a test on an uncaught page error. Every run is offline (tests/helpers/e2e.ts answers the media host).
import { axeViolations, expect, test, watchCsp } from "../helpers/e2e";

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

  test("cooking several recipes at once says it needs scripts, and points to the recipes", async ({
    page,
  }) => {
    await page.goto("./lab/recipes/cook/");
    await expect(page.getByText(/needs JavaScript/)).toBeVisible();
    await expect(page.locator(".ck-together").getByRole("link", { name: "Recipes" })).toBeVisible();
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
test.describe("cooking", { tag: "@sanity" }, () => {
  test("cook mode fills the window, scrolls a long step and keeps its timers running from step to step", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 400 });
    // A real recipe of five steps: the first has a 5 to 6 minute timer, the third two ingredients.
    await page.goto("./lab/recipes/refried-black-beans/");
    await page.getByRole("button", { name: "Cook mode" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 400 });
    await expect(dialog.getByText("Step 1 of 5")).toBeVisible();

    // A timer keeps running in the strip after moving on with the arrow key.
    await dialog.getByRole("button", { name: /^Start 5.6 minutes timer$/ }).click();
    const strip = dialog.getByRole("group", { name: "Running timers" });
    await expect(strip).toContainText("Step 1");
    await expect(strip).toContainText(/5:\d\d|6:00/);
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByText("Step 2 of 5")).toBeVisible();
    const before = await strip.textContent();
    await expect.poll(() => strip.textContent()).not.toBe(before);
    await expect(strip).toContainText("Step 1");

    // The step list jumps to any step; a long one scrolls inside the window.
    await dialog.getByRole("button", { name: "Steps" }).click();
    await dialog.getByRole("button", { name: /^3 / }).click();
    await expect(dialog.getByText("Step 3 of 5")).toBeVisible();
    await expect(dialog.locator("[data-ck-ings] li")).toHaveCount(2);
    expect(await axeViolations(page)).toEqual([]);
    const main = dialog.locator("[data-ck-main]");
    expect(
      await main.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return [el.scrollHeight > el.clientHeight, el.scrollTop > 0];
      }),
    ).toEqual([true, true]);
    await expect(dialog.getByRole("button", { name: "Next" })).toBeInViewport();

    // Esc leaves; the timer is still running on the page.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.locator(".rc-timer--on")).toHaveCount(1);
  });

  test("two recipes cook side by side, each at its own step, with one timer strip and one shopping list", async ({
    page,
  }) => {
    await page.goto("./lab/recipes/");
    await page.getByRole("button", { name: "Add Refried black beans to cook" }).click();
    await page.getByRole("button", { name: "Add Broccoli rabe to cook" }).click();
    const tray = page.getByRole("region", { name: "Cooking together" });
    await expect(tray.getByRole("listitem")).toHaveCount(2);
    await tray.getByRole("link", { name: "Start cooking" }).click();
    await expect(page).toHaveURL(/lab\/recipes\/cook\/$/);

    const panels = page.locator("[data-ck-panel]");
    await expect(panels).toHaveCount(2);
    const [beans, rabe] = [panels.nth(0), panels.nth(1)];
    await expect(beans).toBeVisible();
    await expect(rabe).toBeVisible();
    await beans.getByRole("button", { name: "Next" }).click();
    await expect(beans.getByText("Step 2 of 5")).toBeVisible();
    await expect(rabe.getByText(/^Step 1 of \d+$/)).toBeVisible();

    await beans.getByRole("button", { name: /^Start 30 seconds timer$/ }).click();
    await rabe.getByRole("button", { name: "Next" }).click();
    await rabe
      .getByRole("button", { name: /^Start .+ timer$/ })
      .first()
      .click();
    const strip = page.getByRole("group", { name: "Running timers" });
    await expect(strip.getByRole("listitem")).toHaveCount(2);
    await expect(strip).toContainText("Refried black beans, step 2");
    await expect(strip).toContainText("Broccoli rabe");
    await expect(page.locator("[data-ck-shop] li").filter({ hasText: "garlic" })).toHaveCount(1);
    // At the top, where the sticky site header covers nothing.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await axeViolations(page)).toEqual([]);

    // On a phone, one recipe at a time behind its button.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(rabe).toBeHidden();
    await page.getByRole("button", { name: "Broccoli rabe", exact: true }).click();
    await expect(rabe).toBeVisible();
    await expect(beans).toBeHidden();
  });
});

test(
  "an album's toolkit card opens Toolkit with only its gear marked, focus on the line at the top, and Back returns",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./studio/albums/antarctica/");
    const card = page.locator(".tk-from");
    await expect(card.getByRole("heading", { name: "From my toolkit" })).toBeVisible();
    const link = card.getByRole("link", { name: "See these in my toolkit" });
    // Without scripts the link lands on the first card; with them the card's name comes off.
    await expect(link).toHaveAttribute(
      "href",
      /toolkit\/\?for=studio\/albums\/antarctica#cameras$/,
    );
    await link.click();
    await expect(page).toHaveURL(/\/toolkit\/\?for=studio\/albums\/antarctica$/);
    const line = page.locator('[data-tk-for="studio/albums/antarctica"]');
    await expect(line).toBeVisible();
    await expect(line).toBeFocused();
    await expect(line).toContainText("Showing what I used for");
    await expect(page.locator(".is-used b")).toHaveText(["EOS R8", "RF24-240mm F4-6.3 IS USM"]);
    await expect(page.locator(".is-used .tk-used")).toHaveText(["Used here", "Used here"]);
    await expect(page.locator(".tk-toggle[aria-expanded=true]")).toHaveCount(2);
    await line.getByRole("button", { name: "Clear" }).click();
    await expect(page.locator(".is-used")).toHaveCount(0);
    await expect(line).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/studio\/albums\/antarctica\/$/);
  },
);
