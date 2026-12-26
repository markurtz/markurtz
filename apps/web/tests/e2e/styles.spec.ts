// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stylesheets in a real browser: printing in dark mode prints dark text on white and leaves out
// the timeline rows and jump bar; the More menu shows keyboard focus and a hover in both themes;
// and an article's code blocks and tables stay inside the text column.
import type { Page } from "@playwright/test";
import { THEMES, expect, test } from "../helpers/e2e";

/** How light a CSS color is, from 0 (black) to 1 (white), by its average channel. */
const lightness = (color: string): number => {
  const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return (r + g + b) / 3 / 255;
};

/** Dark enough to read on white paper. */
const DARK = 0.4;

test.describe("print", { tag: "@sanity" }, () => {
  test("in dark mode the page prints dark text on white, without the timeline rows or jump bar", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("./professional/research/");
    await expect(page.locator(".tl-row").first()).toBeVisible();
    await page.emulateMedia({ colorScheme: "dark", media: "print" });
    const h1 = page.getByRole("heading", { level: 1 });
    expect(lightness(await h1.evaluate((el) => getComputedStyle(el).color))).toBeLessThan(DARK);
    const title = page.locator(".row-title").first();
    expect(lightness(await title.evaluate((el) => getComputedStyle(el).color))).toBeLessThan(DARK);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightness(bg)).toBe(1);
    await expect(page.locator(".tl-row").first()).toBeHidden();
    await expect(page.locator(".jump").first()).toBeHidden();
  });

  test("a list's year headings print, and only the résumé's year rail is left out", async ({
    page,
  }) => {
    await page.emulateMedia({ media: "print" });
    await page.goto("./professional/research/");
    await expect(page.locator(".list-groups .rail-y").first()).toBeVisible();
    await page.goto("./professional/");
    await expect(page.locator(".roles .rail-y").first()).toBeHidden();
  });

  for (const [name, path, title, gone] of [
    ["a recipe", "./lab/recipes/biscuits/", ".ph-title", ".dv-acts"],
    ["an album", "./studio/albums/antarctica/", "h1", ".dv-acts"],
  ] as const)
    test(`${name}'s title, on a dark plate on screen, prints dark on white from the dark theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto(path);
      const h1 = page.locator(title).first();
      expect(lightness(await h1.evaluate((el) => getComputedStyle(el).color))).toBeGreaterThan(0.9);
      await page.emulateMedia({ colorScheme: "dark", media: "print" });
      expect(lightness(await h1.evaluate((el) => getComputedStyle(el).color))).toBeLessThan(DARK);
      const top = page.locator(".dv--behind, .media-hero, .cin").first();
      const plate = await top.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(plate).toBe("rgba(0, 0, 0, 0)");
      for (const line of await page.locator(".dv-line, .media-hero-meta, .ph-up").all())
        if (await line.isVisible())
          expect(lightness(await line.evaluate((el) => getComputedStyle(el).color))).toBeLessThan(
            0.6,
          );
      await expect(page.locator(gone).first()).toBeHidden();
      await expect(page.locator(".dv-cover, .dv-art").first()).toBeHidden();
      await expect(page.locator("#more-h")).toBeHidden();
    });

  test("a held fact's amber prints in its light shade from the dark theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", media: "print" });
    await page.goto("./");
    const warning = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-warning)";
      document.body.append(probe);
      return getComputedStyle(probe).color;
    });
    expect(lightness(warning)).toBeLessThan(0.6);
  });

  test("a tinted band prints, but the blog strip and the page's controls don't", async ({
    page,
  }) => {
    await page.goto("./toolkit/");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("main .section--tint").first()).toBeVisible();
    await page.goto("./professional/");
    await expect(page.locator(".post-strip")).toBeHidden();
    await page.goto("./studio/albums/antarctica/01/");
    await expect(page.locator(".share").first()).toBeHidden();
  });
});

/** A color's relative luminance, as WCAG defines it. */
const luminance = (color: string): number => {
  const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map((c) => {
    const v = Number(c) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The WCAG contrast of two colors, from 1 to 21. */
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** The filter the first element a selector finds is drawn through. */
const filterOf = (page: Page, selector: string): Promise<string> =>
  page
    .locator(selector)
    .first()
    .evaluate((img) => getComputedStyle(img).filter);

test.describe("still drawings, for a visitor who asks for less motion", { tag: "@sanity" }, () => {
  const TURNED = "invert(1) hue-rotate(180deg)";

  for (const [scheme, top, card] of [
    ["dark", TURNED, "none"],
    ["light", "none", TURNED],
  ] as const)
    test(`in the ${scheme} theme the ink of a page top's, an edge's and a card's still shows`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("./lab/projects/");
      // Drawn in black, a page top's still turns over on the dark page; a card's, drawn near
      // white for its navy plate, turns over on the light theme's white card.
      expect(await filterOf(page, ".ph-art.page-art > img")).toBe(top);
      expect(await filterOf(page, "[data-list] .art.page-art[data-page-art] > img")).toBe(card);
      await page.goto("./404.html");
      expect(await filterOf(page, ".edge-art.page-art > img")).toBe(top);
    });
});

test.describe("small text on a fill", { tag: "@sanity" }, () => {
  for (const theme of THEMES)
    test(`in ${theme}, an album's Filter count reads at 4.5 to 1 or better`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("./studio/albums/antarctica/");
      const [ink, fill] = await page
        .locator("[data-tb-badge]")
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el);
          return [style.color, style.backgroundColor];
        });
      expect(contrast(ink as string, fill as string)).toBeGreaterThanOrEqual(4.5);
    });
});

test.describe("the More menu", { tag: "@sanity" }, () => {
  for (const theme of THEMES)
    test(`in ${theme}, its entries show keyboard focus and a hover that stands out`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("./studio/albums/antarctica/");
      const more = page.locator("[data-more]").first();
      await more.focus();
      await page.keyboard.press("Enter");
      const menu = page.locator(".tile-menu");
      await expect(menu).toBeVisible();
      const first = menu.getByRole("menuitem").first();
      await expect(first).toBeFocused();
      const ring = await first.evaluate((el) => {
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      expect(ring.style).not.toBe("none");
      expect(ring.width).toBeGreaterThan(0);
      const last = menu.getByRole("menuitem").last();
      await last.hover();
      const [hover, plate] = await last.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el.parentElement as HTMLElement).backgroundColor,
      ]);
      expect(hover).not.toBe(plate);
      expect(hover).not.toBe("rgba(0, 0, 0, 0)");
    });
});

test.describe("articles", { tag: "@sanity" }, () => {
  test("a code block and a wide table stay inside the text column, and the other parts are styled", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("./about/");
    const prose = page.locator(".prose").first();
    await prose.evaluate((el) => {
      const long = "x".repeat(200);
      el.insertAdjacentHTML(
        "beforeend",
        `<h3>A sub-heading</h3><ol><li>One</li><li>Two</li></ol><hr>
<pre><code>const line = "${long}";</code></pre>
<div class="prose-table"><table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>${long}</td><td>1</td></tr></tbody></table></div>`,
      );
    });
    const width = await prose.evaluate((el) => el.clientWidth);
    // The table is still a table for a screen reader, its box scrolls, and the privacy page's
    // table rules stay off it: a heading cell is the size of the cells under it.
    const table = await prose.locator("table").evaluate((el) => ({
      display: getComputedStyle(el).display,
      box: getComputedStyle(el.parentElement as HTMLElement).overflowX,
      th: getComputedStyle(el.querySelector("th") as HTMLElement).fontSize,
      td: getComputedStyle(el.querySelector("td") as HTMLElement).fontSize,
    }));
    expect(table).toEqual({ display: "table", box: "auto", th: table.td, td: table.td });
    const right = await prose.locator("pre, .prose-table").evaluateAll((parts) =>
      parts.map((el) => {
        const outer = el.closest(".prose") as HTMLElement;
        return el.getBoundingClientRect().right - outer.getBoundingClientRect().left;
      }),
    );
    expect(right).toHaveLength(2);
    for (const edge of right) expect(edge).toBeLessThanOrEqual(width + 1);
    const scroll = await prose.locator("pre").evaluate((el) => getComputedStyle(el).overflowX);
    expect(scroll).toBe("auto");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    const ol = await prose.locator("ol").evaluate((el) => getComputedStyle(el).paddingLeft);
    expect(parseFloat(ol)).toBeGreaterThan(0);
    const hr = await prose.locator("hr").evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(hr).not.toBe("inset");
  });
});

test.describe("the pager under a photo", { tag: "@sanity" }, () => {
  test("its arrow sits on the title's line, and a phone stacks the two links", async ({ page }) => {
    // No album has two photos yet, so the pager's own markup (Pager.astro) is put on a page.
    await page.goto("./about/");
    await page.locator("main").evaluate((main) => {
      const arrow = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 8h12" /></svg>';
      main.insertAdjacentHTML(
        "beforeend",
        `<nav class="pager frame"><a class="pager-link" href="#a"><span class="pager-title">${arrow} Earlier photo</span></a>` +
          `<a class="pager-link pager-link--next" href="#b"><span class="pager-title">Later photo ${arrow}</span></a></nav>`,
      );
    });
    const lines = await page.locator(".pager-title").evaluateAll((titles) =>
      titles.map((title) => {
        const arrow = (title.querySelector("svg") as SVGElement).getBoundingClientRect();
        const box = title.getBoundingClientRect();
        return arrow.height > 0 && arrow.top >= box.top - 1 && arrow.bottom <= box.bottom + 1;
      }),
    );
    expect(lines).toEqual([true, true]);
    const tops = (): Promise<number[]> =>
      page
        .locator(".pager-link")
        .evaluateAll((links) => links.map((a) => Math.round(a.getBoundingClientRect().top)));
    const [prev, next] = await tops();
    expect(prev).toBe(next);
    await page.setViewportSize({ width: 390, height: 800 });
    const [first, second] = await tops();
    expect(second as number).toBeGreaterThan(first as number);
  });
});

test.describe("a dialog over the page", { tag: "@sanity" }, () => {
  test("keeps its scrolling to itself, and so do the search results", async ({ page }) => {
    await page.goto("./");
    const held = await page.evaluate(() => {
      const dialog = document.body.appendChild(document.createElement("dialog"));
      dialog.showModal();
      const modal = getComputedStyle(dialog).overscrollBehaviorY;
      dialog.close();
      const plain = getComputedStyle(dialog).overscrollBehaviorY;
      dialog.remove();
      const results = document.body.appendChild(document.createElement("div"));
      results.className = "search-results";
      results.textContent = "x";
      const list = getComputedStyle(results).overscrollBehaviorY;
      results.remove();
      return { modal, plain, list };
    });
    expect(held).toEqual({ modal: "contain", plain: "auto", list: "contain" });
  });
});

test.describe("the Sort menu", { tag: "@sanity" }, () => {
  test("its label sits beside the value at any text size, and its arrow follows the theme", async ({
    page,
  }) => {
    await page.goto("./studio/albums/antarctica/");
    const box = page.locator(".tb-sort").first();
    await expect(box).toBeVisible();
    const [label, menu] = await box.evaluate((el) => {
      const word = el.querySelector(".tb-sort-l") as HTMLElement;
      word.style.fontSize = "2rem";
      return [
        word.getBoundingClientRect().right,
        (el.querySelector("select") as HTMLElement).getBoundingClientRect().left,
      ];
    });
    expect(label as number).toBeLessThanOrEqual(menu as number);
    const arrow = await box.evaluate((el) => {
      const style = getComputedStyle(el, "::after");
      const ink = getComputedStyle(document.documentElement).getPropertyValue("--color-ink-muted");
      const probe = document.createElement("i");
      probe.style.color = ink;
      el.append(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return [
        style.backgroundColor,
        want,
        getComputedStyle(el.querySelector("select")!).backgroundImage,
      ];
    });
    expect(arrow[0]).toBe(arrow[1]);
    expect(arrow[2]).toBe("none");
  });
});
