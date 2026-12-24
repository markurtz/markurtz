// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page's structure in the panel end to end, on a copy of the site in its own dev server: on
// Home, a featured card is taken off and another picked, a section moves with the keyboard and a
// new section of cards is added; on Speaking, a talk moves down its list. Each is checked against
// the files, and the site still draws the page. It stays on this machine and runs with the e2e
// project.
import type { ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { parse } from "yaml";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const START_MS = 90_000;

/** The label of what has the focus in the panel, in the Site manager's canvas. Run in the page. */
const FOCUSED_IN_PANEL =
  "document.querySelector('astro-dev-toolbar')?.shadowRoot?.querySelector('astro-dev-toolbar-app-canvas[data-app-id=\"site-manager\"]')?.shadowRoot?.activeElement?.getAttribute('aria-label')";

/** A page's body rows, as its file holds them now. */
const bodyOf = (file: string): Record<string, unknown>[] =>
  (parse(readFileSync(file, "utf8")) as { body: Record<string, unknown>[] }).body;

/** The order a talk's file holds now. */
const orderOf = (file: string): number =>
  (parse(readFileSync(file, "utf8")) as { order: number }).order;

describe("the page's structure in the panel", { tags: ["sanity"] }, () => {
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
      MEDIA_DRIVER: "",
      MEDIA_LOCAL: settings,
      MEDIA_SITE: site,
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

  /** Goes to a page of the site with the panel open on it. */
  const opened = async (page: Page, path: string) => {
    await page.goto(`${base}${path}`);
    const panel = page.getByRole("region", { name: "Site manager" });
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
    await open(5);
    return { panel, rows: panel.getByRole("list", { name: "What can change on this page" }) };
  };

  test(
    "Home: swap a featured card, move a section, add a section of cards",
    { timeout: 180_000 },
    async () => {
      const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      const faults: string[] = [];
      page.on("pageerror", (e) => faults.push(e.message));
      await page.goto(start);
      await page.waitForURL(`${base}/`);
      const home = join(site, "src/content/page.yaml");
      const { panel, rows } = await opened(page, "/");

      // Built in the open: take speculators off, pick git-versioned.
      await rows
        .getByRole("button", { name: /3 projects/ })
        .first()
        .click();
      await panel.getByRole("button", { name: /^Take speculators off/ }).click();
      await expect
        .poll(() => JSON.stringify(bodyOf(home)[5]?.["cards"]), { timeout: 10_000 })
        .toBe(
          JSON.stringify([
            "/professional/software/llm-compressor",
            "/professional/software/guidellm",
          ]),
        );
      await panel.getByRole("searchbox", { name: "Add a card" }).fill("git-versioned");
      await panel.getByRole("button", { name: /^git-versioned/ }).click();
      await expect
        .poll(() => (bodyOf(home)[5]?.["cards"] as string[] | undefined)?.at(-1), {
          timeout: 10_000,
        })
        .toBe("/professional/software/git-versioned");
      // The site draws the new card.
      await expect
        .poll(() => page.locator("main").getByText("git-versioned").count(), { timeout: 20_000 })
        .toBeGreaterThan(0);

      // Back on the list, "Shared on stage and on air" moves above "Built in the open" by the keyboard.
      // The edit reloads the page; the panel opens again on the same screen.
      await panel.getByRole("button", { name: "Back" }).click();
      const grip = panel.getByRole("button", { name: "Move Shared on stage and on air" });
      await grip.focus();
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Space");
      await expect
        .poll(
          () =>
            bodyOf(home)
              .filter((r) => "section" in r)
              .map((r) => r["section"]),
          {
            timeout: 10_000,
          },
        )
        .toEqual([
          "Take it apart. Make it better.",
          "Shared on stage and on air",
          "Built in the open",
          "Published and patented",
          "Made in the lab",
          "Captured on the road",
          "Written between projects",
        ]);
      // The site redraws with the new order (the page reloads) before the next edit.
      await expect
        .poll(
          () =>
            page
              .locator("main h2")
              .allTextContents()
              .then(
                (all) =>
                  all.indexOf("Shared on stage and on air") < all.indexOf("Built in the open"),
              ),
          { timeout: 20_000 },
        )
        .toBe(true);
      await panel.getByRole("button", { name: "Move Shared on stage and on air" }).waitFor();
      // Drawn anew, the moved row's grip has the focus where it landed.
      await expect
        .poll(() => page.evaluate<string | null | undefined>(FOCUSED_IN_PANEL), { timeout: 10_000 })
        .toBe("Move Shared on stage and on air");
      // And it moves again from there: Alt with an arrow key, back below "Built in the open".
      const sectionsNow = () =>
        bodyOf(home)
          .filter((r) => "section" in r)
          .map((r) => r["section"]);
      await page.keyboard.press("Alt+ArrowDown");
      await expect
        .poll(() => sectionsNow().slice(1, 3), { timeout: 10_000 })
        .toEqual(["Built in the open", "Shared on stage and on air"]);
      await expect
        .poll(
          () =>
            page
              .locator("main h2")
              .allTextContents()
              .then(
                (all) =>
                  all.indexOf("Shared on stage and on air") > all.indexOf("Built in the open"),
              ),
          { timeout: 20_000 },
        )
        .toBe(true);
      await expect
        .poll(() => page.evaluate<string | null | undefined>(FOCUSED_IN_PANEL), { timeout: 10_000 })
        .toBe("Move Shared on stage and on air");

      // + Add a row: a section of albums, the newest three.
      await panel.getByRole("button", { name: "Add a row" }).click();
      // The choices are chips: the label is what takes the click.
      await panel.locator("label", { hasText: "Section of albums" }).click();
      await expect
        .poll(() => panel.getByRole("radio", { name: "Section of albums" }).isChecked())
        .toBe(true);
      await panel.getByRole("textbox", { name: "Title" }).fill("More travel");
      await panel.getByRole("button", { name: "Section of albums" }).click();
      await expect
        .poll(() => JSON.stringify(bodyOf(home).slice(-2)), { timeout: 10_000 })
        .toBe(JSON.stringify([{ section: "More travel" }, { cards: "album", limit: 3 }]));
      await expect
        .poll(() => page.getByRole("heading", { name: "More travel" }).count(), { timeout: 20_000 })
        .toBe(1);
      expect(faults).toEqual([]);
    },
  );

  test("Speaking: a talk moves down its list", { timeout: 120_000 }, async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(start);
    await page.waitForURL(`${base}/`);
    const { panel } = await opened(page, "/professional/speaking/");
    const list = panel.getByRole("list", { name: "talk" });
    const first = list.getByRole("button").nth(1);
    const name = (await first.textContent()) ?? "";
    const grip = list.getByRole("button", { name: /^Move / }).first();
    const folder = join(site, "src/content/professional/speaking");
    const firstName = (await grip.getAttribute("aria-label"))?.replace(/^Move /, "") ?? "";
    expect(name).toContain(firstName);
    await first.focus();
    await page.keyboard.press("Alt+ArrowDown");
    // The second talk now holds the first place.
    await expect
      .poll(
        async () =>
          (await list
            .getByRole("button", { name: /^Move / })
            .nth(1)
            .getAttribute("aria-label")) ?? "",
        {
          timeout: 10_000,
        },
      )
      .toBe(`Move ${firstName}`);
    const orders = readFileSync(join(folder, "page.yaml"), "utf8");
    expect(orders).toContain("cards: talk");
    expect(typeof orderOf(join(folder, "what-survives-compression/page.yaml"))).toBe("number");
  });
});
