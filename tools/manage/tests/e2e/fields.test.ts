// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's forms end to end, on a copy of the site in its own dev server: a project's Facts
// written into its page.yaml as picked, its gear from Toolkit's names, Toolkit's gear written
// in its shortest form, and Settings listing each list of labels with the pages that use it. It
// stays on this machine and runs with the e2e project.
import type { ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const START_MS = 90_000;

describe("the panel's forms", { tags: ["sanity"] }, () => {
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

  /** Goes to a page with the panel open about it. */
  const openOn = async (page: Page, address: string) => {
    await page.goto(`${base}${address}`);
    const panel = page.getByRole("region", { name: "Site manager" });
    await page
      .locator('[data-app-id="site-manager"]')
      .first()
      .waitFor({ state: "attached", timeout: 60_000 });
    const open = async (tries: number): Promise<void> => {
      if (tries === 0 || (await panel.isVisible())) return;
      await page.keyboard.press("Alt+KeyE");
      await panel.waitFor({ timeout: 5000 }).catch(() => undefined);
      await open(tries - 1);
    };
    await open(5);
    return panel;
  };

  test(
    "write a project's facts and Toolkit's gear, and list the labels",
    { timeout: 180_000 },
    async () => {
      const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      const faults: string[] = [];
      page.on("pageerror", (e) => faults.push(e.message));
      await page.goto(start);
      await page.waitForURL(`${base}/`);

      // A project's Facts: its gear, picked from Toolkit's names and written at once.
      const project = join(site, "src/content/lab/projects/coffee-table/page.yaml");
      let panel = await openOn(page, "/lab/projects/coffee-table/");
      const rows = panel.getByRole("region", { name: "What can change on this page" });
      await rows.getByRole("button", { name: /^Facts/ }).click();
      const gear = panel.getByRole("group", { name: /^Gear/ });
      await gear.getByRole("button", { name: "Add from Toolkit" }).click({ timeout: 60_000 });
      await page.keyboard.type("table saw");
      await gear.getByRole("button", { name: "DeWalt DWE7491X table saw" }).click();
      await expect
        .poll(() => readFileSync(project, "utf8"), { timeout: 10_000 })
        .toMatch(/gear:\s*(?:\[DeWalt DWE7491X table saw\]|\n\s+- DeWalt DWE7491X table saw)/u);

      // Toolkit's gear: a thing's why written in its shortest form.
      const toolkit = join(site, "src/content/toolkit/page.yaml");
      panel = await openOn(page, "/toolkit/");
      await panel
        .getByRole("button", { name: /Cameras/ })
        .first()
        .click();
      const why = panel.getByLabel("Why, if worth saying, Canon bodies, line 1");
      await why.fill("My main body.");
      await expect
        .poll(() => readFileSync(toolkit, "utf8"), { timeout: 10_000 })
        .toMatch(/- EOS R5 Mark II: My main body\./u);
      // The page waits to reload while the field is in use; leaving it lets the reload land.
      await Promise.all([page.waitForEvent("load"), why.blur()]);

      // Settings: each list of labels, with the pages that use each value.
      await panel.getByRole("button", { name: "Menu" }).click();
      await panel.getByRole("menuitem", { name: "Settings" }).click();
      const orgs = panel.getByRole("button", { name: /^Organization/ });
      await orgs.click();
      await expect.poll(() => orgs.getAttribute("aria-expanded")).toBe("true");
      await expect.poll(() => panel.getByText(/\d+ pages?$/u).count()).toBeGreaterThan(0);
      expect(faults).toEqual([]);
    },
  );

  test(
    "stages a talk's picture dropped on its facts and names it by number",
    { timeout: 180_000 },
    async () => {
      const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(start);
      await page.waitForURL(`${base}/`);
      const talk = "src/content/professional/speaking/ai-reality-check";
      const panel = await openOn(page, "/professional/speaking/ai-reality-check/");
      const rows = panel.getByRole("region", { name: "What can change on this page" });
      await rows.getByRole("button", { name: /^Facts/ }).click();
      const box = panel.getByLabel(/Drop a picture here/);
      await box.setInputFiles(join(import.meta.dirname, "../fixtures/hdr-pattern.jpg"), {
        timeout: 60_000,
      });
      await expect
        .poll(() => readFileSync(join(site, talk, "page.yaml"), "utf8"), { timeout: 60_000 })
        .toMatch(/^ {2}img: 1$/mu);
      expect(readFileSync(join(site, talk, "media.yaml"), "utf8")).toContain("draft: true");
      // The page draws again as its media changes: the field still names it and what it lacks.
      await expect
        .poll(() => panel.getByText("Picture 1 of this page's own").count(), { timeout: 60_000 })
        .toBe(1);
      await expect.poll(() => panel.getByText(/It has no words yet/u).count()).toBe(1);
      // The site still draws the talks, the picture waiting off the page.
      expect((await page.request.get(`${base}/professional/speaking/`)).status()).toBe(200);
    },
  );
});
