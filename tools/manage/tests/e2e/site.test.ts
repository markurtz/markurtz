// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Site manager's panel end to end, on a copy of the site in its own dev server, as `manage`
// starts it: the way in sets the launch's cookie and lands on the site; ⌥E opens the panel about the
// page shown; Details writes the title into the page's file; Escape steps back, then closes; ⌘K in
// the open panel finds another album; the edge takes the arrow keys. It stays on this machine and
// runs with the e2e project.
import type { ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const START_MS = 90_000;
const ALBUM = "/studio/albums/antarctica/";
const TITLE = "Silence at the Bottom of the World";

/** Where the link that has the focus on the page goes, if one has. Run in the page. */
const FOCUSED_LINK = "document.activeElement?.getAttribute('href')";

/** The hosted post, whose title is long. */
const POST = "/blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow/";

/**
 * What reaches past the panel's right edge, by tag and class, and the panel itself if it's wider than
 * its set width or past the window. Run in the page.
 */
const PAST_EDGE = `(() => {
  const canvas = document.querySelector('astro-dev-toolbar')?.shadowRoot
    ?.querySelector('astro-dev-toolbar-app-canvas[data-app-id="site-manager"]')?.shadowRoot;
  const panel = canvas?.querySelector('.panel');
  if (!panel) return ['no panel'];
  const box = panel.getBoundingClientRect();
  const width = parseFloat(panel.style.width);
  const right = box.right + 1;
  return [
    ...(box.right > innerWidth ? ['the panel, past the window'] : []),
    ...(box.width > width + 1 ? ['the panel, wider than ' + width] : []),
    ...[...panel.querySelectorAll('*')]
      .filter((el) => el.getBoundingClientRect().right > right)
      .map((el) => el.localName + '.' + el.className),
  ];
})()`;

/** The label of what has the focus in the panel, in the Site manager's canvas. Run in the page. */
const FOCUSED_IN_PANEL =
  "document.querySelector('astro-dev-toolbar')?.shadowRoot?.querySelector('astro-dev-toolbar-app-canvas[data-app-id=\"site-manager\"]')?.shadowRoot?.activeElement?.getAttribute('aria-label')";

describe("the Site manager's panel", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let site = "";
  let base = "";
  let start = "";

  beforeAll(async () => {
    const settings = join(scratch(), "settings.yaml");
    writeFileSync(settings, "albums: {}\ntimeline: []\n");
    site = siteToRun();
    const launched = await launch({
      ...process.env,
      MANAGE_DRIVER: "",
      MANAGE_LOCAL: settings,
      MANAGE_SITE: site,
    });
    ({ app, start } = launched);
    base = launched.site;
    browser = await chromium.launch(OFFLINE);
  }, START_MS);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
    if (site) rmSync(site, { recursive: true, force: true });
  });

  test(
    "opens about the page, writes its title, steps back and closes, and finds another album",
    { timeout: 180_000 },
    async () => {
      const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      const faults: string[] = [];
      page.on("pageerror", (e) => faults.push(e.message));
      await page.goto(start);
      await page.waitForURL(`${base}/`);
      await page.goto(`${base}${ALBUM}`);

      // ⌥E opens the panel, its heading focused, listing what can change on the page.
      const panel = page.getByRole("region", { name: "Site manager" });
      // The toolbar starts its apps once the page is idle: until then ⌥E has nothing to open.
      await page
        .locator('[data-app-id="site-manager"]')
        .first()
        .waitFor({ state: "attached", timeout: 60_000 });
      // One press at a time, each waited on: a press toggles the panel.
      const open = async (tries: number): Promise<void> => {
        if (tries === 0 || (await panel.isVisible())) return;
        await page.keyboard.press("Alt+KeyE");
        await panel.waitFor({ timeout: 5000 }).catch(() => undefined);
        await open(tries - 1);
      };
      // Opened from a link on the page, which takes the focus back as the panel closes.
      const from = page.locator("header a[href]").first();
      const fromHref = await from.getAttribute("href");
      await from.focus();
      await open(5);
      const heading = panel.getByRole("heading", { level: 2 });
      await expect.poll(() => heading.textContent()).toBe(TITLE);
      const rows = panel.getByRole("region", { name: "What can change on this page" });
      expect(await rows.getByRole("button").first().textContent()).toContain("Details");

      // Details: the title written into the page's file after a pause.
      await rows.getByRole("button", { name: /^Details/ }).click();
      const title = panel.getByRole("textbox", { name: "Title" });
      await title.fill(`${TITLE}!`);
      const file = join(site, "src/content/studio/albums/antarctica/page.yaml");
      await expect
        .poll(() => readFileSync(file, "utf8"), { timeout: 10_000 })
        .toContain(`title: ${TITLE}!`);
      await expect.poll(() => panel.getByRole("status").textContent()).toBe("Saved");
      expect(readFileSync(file, "utf8")).toContain("summary: Kayaking with penguins");

      // Escape steps back to the list at once, inside the pause: the words typed are written
      // still. A second Escape closes the panel.
      await panel.getByRole("textbox", { name: "Summary" }).fill("Penguins, kayaks and ice.");
      await page.keyboard.press("Escape");
      await expect.poll(() => heading.textContent()).toContain(TITLE);
      await expect
        .poll(() => readFileSync(file, "utf8"), { timeout: 10_000 })
        .toContain("summary: Penguins, kayaks and ice.");
      // The dev server redraws the page after each write, and the panel opens again as it was: the
      // next steps wait for the redraw with the new words, or a reload could land on a click.
      await expect
        .poll(() => page.getByText("Penguins, kayaks and ice.").count(), { timeout: 60_000 })
        .toBeGreaterThan(0);
      await expect.poll(() => panel.isVisible(), { timeout: 30_000 }).toBe(true);
      await page.waitForLoadState("networkidle");
      // The page it was opened from is gone with the redraw: close, and open it from the link again.
      await page.keyboard.press("Escape");
      await expect.poll(() => panel.isVisible()).toBe(false);
      await from.focus();
      await open(5);
      await page.keyboard.press("Escape");
      await expect.poll(() => panel.isVisible()).toBe(false);
      // The focus goes back to the link it was opened from, and stays there once Astro's toolbar
      // has settled.
      await page.waitForTimeout(300);
      expect(await page.evaluate<string | null | undefined>(FOCUSED_LINK)).toBe(fromHref);

      // In the open panel, ⌘K opens Search (closed, it's the site's own), which goes to another
      // album; the panel opens there too.
      await page.keyboard.press("Alt+KeyE");
      await expect.poll(() => panel.isVisible()).toBe(true);
      await expect.poll(() => heading.textContent()).toContain(TITLE);
      // Escape from Search goes back to the Search button it came from.
      await page.keyboard.press("Control+KeyK");
      const search = panel.getByRole("searchbox", { name: "Go to a page" });
      await search.waitFor();
      await page.keyboard.press("Escape");
      await expect.poll(() => page.evaluate<string | undefined>(FOCUSED_IN_PANEL)).toBe("Search");
      await page.keyboard.press("Control+KeyK");
      await search.fill("solar");
      await panel.getByRole("link", { name: /^Chasing Solar Maximum/ }).click();
      await page.waitForURL(`${base}/studio/albums/iceland-2025/`);
      await expect.poll(() => panel.isVisible(), { timeout: 30_000 }).toBe(true);

      // The width button: Panel, then Wide, the site narrowing beside the panel each time.
      await expect
        .poll(() => heading.textContent(), { timeout: 30_000 })
        .toContain("Chasing Solar Maximum");
      await page.waitForLoadState("networkidle");
      const siteWidth = (): Promise<number> =>
        page.evaluate<number>("document.documentElement.getBoundingClientRect().width");
      const panelWidth = (): Promise<number> =>
        panel.evaluate((el) => el.getBoundingClientRect().width);
      await expect.poll(panelWidth).toBe(480);
      await expect.poll(siteWidth).toBe(1440 - 480);
      await panel.getByRole("button", { name: "Width: Panel" }).click();
      await expect.poll(panelWidth).toBe(960);
      await expect.poll(siteWidth).toBe(1440 - 960);
      await panel.getByRole("button", { name: "Width: Wide" }).click();
      await panel.getByRole("button", { name: "Width: Full" }).click();
      await expect.poll(panelWidth).toBe(480);

      // A long title at the narrowest panel, in a narrow window: everything stays inside the
      // panel, on each screen, its head's tools in reach.
      await page.setViewportSize({ width: 1100, height: 900 });
      await page.goto(`${base}${POST}`, { waitUntil: "networkidle" });
      await expect.poll(() => panel.isVisible(), { timeout: 30_000 }).toBe(true);
      await expect.poll(() => heading.textContent()).toContain("Downfall of TensorFlow");
      const inside = (): Promise<string[]> => page.evaluate<string[]>(PAST_EDGE);
      expect(await inside()).toEqual([]);
      await panel.getByRole("button", { name: "Close" }).waitFor();
      // A post's own page opens on its entry screen, its title first.
      await panel.getByRole("textbox", { name: "Title" }).waitFor();
      expect(await inside()).toEqual([]);
      await page.keyboard.press("Control+KeyK");
      await search.waitFor();
      expect(await inside()).toEqual([]);
      expect(faults).toEqual([]);
    },
  );
});
