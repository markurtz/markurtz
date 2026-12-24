// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A blocked picture's words, measured in a real browser on a copy of the site: pictures blocked
// for every kind of reason at once (a RAW with no export, no place, no words, a long name), at
// Panel, Wide and Full, in the list and the grid. The words stay inside their own tile or row and
// inside the panel, and never cover a tile's tick or its state icons.
import type { ChildProcess } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { photo, raw, scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const ALBUM = "/studio/albums/antarctica/";

/** A box on the page. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What was measured of one blocked picture's words. */
interface Measured {
  readonly words: string;
  readonly box: Box;
  /** Its tile or row. */
  readonly home: Box;
  readonly panel: Box;
  /** The controls it must not cover: a tile's tick and state icons. */
  readonly controls: readonly Box[];
}

/**
 * Every blocked picture's words on the page, with the boxes they must stay in and clear of. Run
 * in the page, so written as the page's own script: the panel is in a shadow root inside the
 * toolbar's own, and each is looked through.
 */
const MEASURE = `(() => {
  const find = (from) => {
    for (const e of from.querySelectorAll("*")) {
      if (!e.shadowRoot) continue;
      if (e.shadowRoot.querySelector(".pw-root")) return e.shadowRoot;
      const deeper = find(e.shadowRoot);
      if (deeper) return deeper;
    }
    return undefined;
  };
  const root = find(document);
  if (!root) return [];
  const boxOf = (e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const panel = boxOf(root.querySelector(".pw-root"));
  return [...root.querySelectorAll(".pw-tile-blocked, .k-state-word")].map((w) => {
    const home = w.closest(".pw-tile, tr, li");
    return {
      words: w.textContent ?? "",
      box: boxOf(w),
      home: boxOf(home),
      panel,
      controls: w.classList.contains("pw-tile-blocked")
        ? [...home.querySelectorAll(".pw-tile-tick, .pw-tile-states")].map(boxOf)
        : [],
    };
  });
})()`;

const measure = (page: Page): Promise<Measured[]> => page.evaluate<Measured[]>(MEASURE);

/** Whether a box is inside another, to the pixel. */
const inside = (a: Box, b: Box): boolean =>
  a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;

/** Whether two boxes overlap. */
const overlap = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** A four-star picture's tags, taken at an hour, with no zone, place or words. */
const when = (h: number) => ({
  "ExifIFD:DateTimeOriginal": `2024:12:28 0${h}:00:00`,
  "XMP-xmp:Rating": 4,
});

describe("a blocked picture's words", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let site = "";
  let base = "";
  let start = "";

  beforeAll(async () => {
    const local = scratch();
    const shots = join(local, "Antarctica");
    mkdirSync(shots);
    // No zone, no place and no words; then a RAW with no export, which adds the longest reason.
    await photo(shots, "a.jpg", when(1), { color: "#204060" });
    await photo(shots, "a-very-long-name-from-an-export-preset-2024-12-28.jpg", when(2), {
      color: "#406080",
    });
    raw(shots, "IMG_0001.CR3", when(3));
    raw(shots, "IMG_0002.CR3", when(4));
    const settings = join(local, "settings.yaml");
    writeFileSync(
      settings,
      `albums:\n  studio/albums/antarctica:\n    - path: ${shots}\ntimeline: []\n`,
    );
    site = siteToRun();
    const launched = await launch({
      ...process.env,
      MEDIA_DRIVER: "",
      MEDIA_LOCAL: settings,
      MEDIA_SITE: site,
    });
    ({ app, start } = launched);
    base = launched.site;
    browser = await chromium.launch(OFFLINE);
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
    if (site) rmSync(site, { recursive: true, force: true });
  });

  /** The album's Fill in stage at a dock width, in a window of a size. */
  const fillIn = async (dock: string, width: number): Promise<Page> => {
    if (!browser) throw new Error("no browser");
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(start);
    await page.waitForURL(`${base}/`);
    await page.evaluate((d) => localStorage.setItem("manage:dock", JSON.stringify(d)), dock);
    await page.goto(`${base}${ALBUM}`);
    await page
      .locator('[data-app-id="site-manager"]')
      .first()
      .waitFor({ state: "attached", timeout: 60_000 });
    const panel = page.getByRole("region", { name: "Site manager" });
    const open = async (tries: number): Promise<void> => {
      if (tries === 0 || (await panel.isVisible())) return;
      await page.keyboard.press("Alt+KeyE");
      await panel.waitFor({ timeout: 5000 }).catch(() => undefined);
      await open(tries - 1);
    };
    await open(5);
    await panel
      .getByRole("button", { name: /Pictures/ })
      .first()
      .click();
    await panel
      .getByRole("button", { name: /^Fill in/ })
      .first()
      .click();
    return page;
  };

  test.each([
    ["panel", 1100],
    ["wide", 1100],
    ["wide", 1440],
    ["full", 1440],
  ] as const)(
    "at %s in a %i px window, stay in their tile or row and clear of its controls",
    { timeout: 180_000 },
    async (dock, width) => {
      const page = await fillIn(dock, width);
      const panel = page.getByRole("region", { name: "Site manager" });
      for (const view of ["List", "Grid"] as const) {
        // oxlint-disable-next-line no-await-in-loop -- one view at a time, in one window
        await panel.getByRole("radio", { name: view }).click({ force: true });
        // oxlint-disable-next-line no-await-in-loop -- as above
        await expect
          .poll(async () => (await measure(page)).length, { timeout: 60_000 })
          .toBeGreaterThanOrEqual(4);
        // oxlint-disable-next-line no-await-in-loop -- as above
        const all = await measure(page);
        // The RAWs carry the longest reasons there are, cut to a few words.
        expect(
          all.map((m) => m.words).filter((w) => /export|\+\d/u.test(w)).length,
        ).toBeGreaterThan(0);
        for (const m of all) {
          const at = `${view} at ${dock} ${width}: "${m.words}"`;
          expect(inside(m.box, m.home), `${at} leaves its tile or row`).toBe(true);
          expect(inside(m.box, m.panel), `${at} leaves the panel`).toBe(true);
          expect(
            m.controls.some((c) => overlap(m.box, c)),
            `${at} covers a control`,
          ).toBe(false);
        }
      }
      await page.close();
    },
  );
});
