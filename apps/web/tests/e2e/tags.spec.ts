// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's photo tags in a browser, in light and dark: the tag menu, a tag's photos by album and a
// photo's tags (one linked, one plain) pass axe at WCAG 2.2 AA with the site's own styles. The
// site's photos carry no tags yet, so the built pages hold none: each test puts fixture markup, as
// studio/index.astro and studio/albums/[slug]/[which].astro write it (their unit tests pin that markup),
// into the built page, then checks the page.
import { type Page } from "@playwright/test";
import { THEMES, axeViolations, expect, test } from "../helpers/e2e";

/** Studio's tag menu and one tag's photos in two albums, chosen, in place of the timeline. */
const tagFilter = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const list = document.querySelector("[data-list]") as HTMLElement;
    const img = list.querySelector("article.gc img")?.cloneNode() as HTMLImageElement;
    const photo = (href: string, alt: string): string => {
      const pic = img.cloneNode() as HTMLImageElement;
      pic.alt = alt;
      return `<li><a href="${href}">${pic.outerHTML}</a></li>`;
    };
    list.querySelector(".toolbar .select")?.insertAdjacentHTML(
      "beforebegin",
      `<div class="select tag-pick">
        <label class="vh" for="tag">Filter photos by tag</label>
        <select id="tag" name="tag" data-extra>
          <option value="">All tags</option>
          <option value="penguin" selected>penguin (3)</option>
        </select>
      </div>`,
    );
    list.querySelector("[data-empty]")?.insertAdjacentHTML(
      "beforebegin",
      `<div class="tag-results" data-tag-results>
        <section class="tag-set is-on" id="tag-penguin" aria-labelledby="tag-penguin-h"
          data-tag="penguin" data-name="penguin">
          <h2 class="vh" id="tag-penguin-h">Photos tagged penguin</h2>
          <section class="group" aria-label="Antarctica" data-album="antarctica">
            <h3 class="group-h"><a href="albums/antarctica/">Antarctica</a></h3>
            <ul class="tag-photos" role="list">
              ${photo("albums/antarctica/01/", "Antarctica, photo 1")}
              ${photo("albums/antarctica/02/", "Antarctica, photo 2")}
            </ul>
          </section>
          <section class="group" aria-label="Iceland" data-album="iceland-2025">
            <h3 class="group-h"><a href="albums/iceland-2025/">Iceland</a></h3>
            <ul class="tag-photos" role="list">${photo("albums/iceland-2025/01/", "Iceland, photo 1")}</ul>
          </section>
        </section>
      </div>`,
    );
    list.classList.add("is-tagged");
    (list.querySelector("[data-count]") as HTMLElement).textContent = "3 photos tagged penguin";
  });

/**
 * A photo's tags among its chips, as DetailChips writes them: one the filter offers, a link to
 * that filter, and one below it, a plain fact. Each is a copy of a chip the page already
 * has (its license, a link; its place, a fact), so the markup is the page's own.
 */
const photoTags = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const row = document.querySelector(".dv-chips") as HTMLElement;
    const link = row.querySelector("a.chip--link")?.closest("li")?.cloneNode(true) as HTMLElement;
    const a = link.querySelector("a") as HTMLAnchorElement;
    a.href = "../../../?tag=penguin#tag-penguin";
    a.title = "penguin";
    (a.querySelector("span:last-child") as HTMLElement).textContent = "penguin";
    const fact = row.querySelector(".chip--fact")?.closest("li")?.cloneNode(true) as HTMLElement;
    const span = fact.querySelector(".chip") as HTMLElement;
    span.title = "aurora";
    (span.querySelector("span:last-child") as HTMLElement).textContent = "aurora";
    row.append(link, fact);
  });

for (const theme of THEMES) {
  test(
    `Studio's tag filter in ${theme} has no accessibility problem`,
    { tag: "@sanity" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("./studio/");
      await tagFilter(page);
      await expect(page.getByRole("combobox", { name: "Filter photos by tag" })).toHaveValue(
        "penguin",
      );
      // Not getByRole("region", { name }): Playwright 1.65's Firefox crashes when axe runs on a
      // page where Playwright has worked out a region's name from aria-labelledby (1.66 doesn't).
      // The role, the label's link to its heading and the heading's text say the same.
      const set = page.locator("#tag-penguin");
      await expect(set).toBeVisible();
      await expect(set).toHaveRole("region");
      await expect(set).toHaveAttribute("aria-labelledby", "tag-penguin-h");
      await expect(page.locator("#tag-penguin-h")).toHaveText("Photos tagged penguin");
      const albums = page.locator("[data-groups]");
      await expect(albums).toHaveCount(1);
      await expect(albums).toBeHidden();
      expect(await axeViolations(page)).toEqual([]);
    },
  );

  test(
    `a photo's tags in ${theme} have no accessibility problem`,
    { tag: "@sanity" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("./studio/albums/antarctica/01/");
      await photoTags(page);
      await expect(page.locator('.dv-chips a[href*="?tag="]')).toHaveText("penguin");
      expect(await axeViolations(page)).toEqual([]);
    },
  );
}

test(
  "a photo's tag chip opens Studio's filter for that tag",
  { tag: "@sanity" },
  async ({ page }) => {
    await page.goto("./studio/albums/antarctica/01/");
    await photoTags(page);
    await page.locator('.dv-chips a[href*="?tag="]').click();
    await expect(page).toHaveURL(/\/studio\/\?tag=penguin#tag-penguin$/);
  },
);

test.describe("without JavaScript", { tag: "@sanity" }, () => {
  test.use({ javaScriptEnabled: false });

  test("a photo's tag link opens its photos by fragment, and the menu stays out of sight", async ({
    page,
  }) => {
    await page.goto("./studio/");
    await tagFilter(page);
    // The fixture marks its tag chosen, as the script does; with no script, nothing does.
    await page.evaluate(() => {
      document.querySelector("#tag-penguin")?.classList.remove("is-on");
      document.querySelector("[data-list]")?.classList.remove("is-tagged");
    });
    await expect(page.locator(".tag-pick")).toBeHidden();
    await expect(page.locator("#tag-penguin")).toBeHidden();
    await page.evaluate(() => {
      location.hash = "#tag-penguin";
    });
    await expect(page.locator("#tag-penguin")).toBeVisible();
    await expect(page.locator("#tag-penguin img")).toHaveCount(3);
  });
});
