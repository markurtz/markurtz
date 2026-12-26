// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A blocked picture's words, measured in a real browser on a copy of the site: pictures blocked
// for every kind of reason at once (a RAW with no export, no place, no words, a long name), at
// Panel, Wide and Full, in Fill in's list and table. The words stay inside their own row and inside
// the panel.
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
  /** Its row. */
  readonly home: Box;
  readonly panel: Box;
}

/** Finds the panel in the page: it is in a shadow root inside the toolbar's own. */
const FIND = `(from) => {
    for (const e of from.querySelectorAll("*")) {
      if (!e.shadowRoot) continue;
      if (e.shadowRoot.querySelector(".pw-root")) return e.shadowRoot;
      const deeper = find(e.shadowRoot);
      if (deeper) return deeper;
    }
    return undefined;
  }`;

/**
 * Every blocked picture's words on the page, with the boxes they must stay in and clear of. Run
 * in the page, so written as the page's own script: the panel is in a shadow root inside the
 * toolbar's own, and each is looked through.
 */
const MEASURE = `(() => {
  const find = ${FIND};
  const root = find(document);
  if (!root) return [];
  const boxOf = (e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const panel = boxOf(root.querySelector(".pw-root"));
  return [...root.querySelectorAll(".pw-mark.blocked")].map((w) => ({
    words: w.textContent ?? "",
    box: boxOf(w),
    home: boxOf(w.closest("tr, li")),
    panel,
  }));
})()`;

const measure = (page: Page): Promise<Measured[]> => page.evaluate<Measured[]>(MEASURE);

/** Whether a box is inside another, to the pixel. */
const inside = (a: Box, b: Box): boolean =>
  a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;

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
      `albums:\n  studio/albums/antarctica:\n    - path: ${JSON.stringify(shots)}\ntimeline: []\n`,
    );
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
    // Only ticked pictures are filled in: tick the day, the same for every window after the first.
    const day = panel.getByRole("checkbox", { name: /^Tick Day/ }).first();
    await day.waitFor({ timeout: 60_000 });
    if (!(await day.isChecked())) {
      await day.click({ force: true });
      await panel
        .getByText(/^Fill in/)
        .first()
        .waitFor();
      await expect.poll(() => day.isChecked(), { timeout: 30_000 }).toBe(true);
    }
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
    "at %s in a %i px window, stay in their row and in the panel",
    { timeout: 180_000 },
    async (dock, width) => {
      const page = await fillIn(dock, width);
      // Fill in's first view says them: a list at Panel, the table with more room.
      // The RAWs carry the longest reasons there are, cut to a few words; a row's words can
      // come a moment after the row, so both are waited for.
      const long = (rows: Awaited<ReturnType<typeof measure>>): number =>
        rows.filter((m) => /export|\+\d/u.test(m.words)).length;
      await expect
        .poll(
          async () => {
            const rows = await measure(page);
            return rows.length >= 4 && long(rows) > 0;
          },
          { timeout: 60_000 },
        )
        .toBe(true);
      const all = await measure(page);
      for (const m of all) {
        const at = `${dock} ${width}: "${m.words}"`;
        expect(inside(m.box, m.home), `${at} leaves its row`).toBe(true);
        expect(inside(m.box, m.panel), `${at} leaves the panel`).toBe(true);
      }
      // A row's time is whole beside them: the name gives way first.
      const cut = await page.evaluate(`(() => {
        const find = ${FIND};
        const root = find(document);
        return [...root.querySelectorAll(".pw-row-top .k-fill-value")]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.textContent);
      })()`);
      expect(cut, `times cut at ${dock} ${width}`).toEqual([]);
      // The stage bar's words keep clear of each other and inside the bar; the table's places and
      // times are whole, on a second line where one is long.
      const faults = await page.evaluate(`(() => {
        const find = ${FIND};
        const root = find(document);
        const out = [];
        const bar = root.querySelector(".pw-stages").getBoundingClientRect();
        const stages = [...root.querySelectorAll(".pw-stages button")].map((b) =>
          b.getBoundingClientRect(),
        );
        stages.forEach((r, i) => {
          if (i && r.left < stages[i - 1].right - 1) out.push("stage " + (i + 1) + " runs over");
          if (r.right > bar.right + 1) out.push("stage " + (i + 1) + " leaves the bar");
        });
        const whole = ".pw-stages small, .pw-stage-words > span, .pw-table .pw-cell-edit > span";
        for (const e of root.querySelectorAll(whole))
          if (e.scrollWidth > e.clientWidth + 1) out.push("cut: " + e.textContent);
        return out;
      })()`);
      expect(faults, `at ${dock} ${width}`).toEqual([]);
      await page.close();
    },
  );

  test(
    "Detach's question sits inside its own box, under its folder",
    { timeout: 180_000 },
    async () => {
      const page = await fillIn("panel", 1100);
      const panel = page.getByRole("region", { name: "Site manager" });
      await panel
        .getByRole("button", { name: /^Choose/ })
        .first()
        .click();
      await panel.getByRole("button", { name: "Folders" }).click();
      await panel
        .getByRole("button", { name: /^Detach / })
        .first()
        .click();
      const ask = panel.getByRole("group", { name: /^Detach / });
      await ask.waitFor();
      const boxes = await ask.evaluate((e) => {
        // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page
        const of = (x: typeof e) => {
          const r = x.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        const path = e.closest("li")?.querySelector(".pic-path") as typeof e;
        return { ask: of(e), words: of(e.querySelector("legend") as typeof e), path: of(path) };
      });
      expect(inside(boxes.words, boxes.ask)).toBe(true);
      // Its words are below the box's border, not on it; the folder's path keeps its line.
      expect(boxes.words.top).toBeGreaterThan(boxes.ask.top + 1);
      expect(boxes.ask.top).toBeGreaterThanOrEqual(boxes.path.bottom - 1);
      expect(boxes.path.bottom - boxes.path.top).toBeLessThan(40);
      await panel.getByRole("button", { name: "Keep it" }).click();
      await page.close();
    },
  );
});
