// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel across the reloads it causes, on a copy of the site in its own dev server: ticking
// pictures makes their web copies, which reloads the page once the field being typed in is left, and
// the panel comes back open on the same screen with the words kept.
import type { ChildProcess } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { photo, scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const ALBUM = "/studio/albums/antarctica/";

describe("a reload the panel causes", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let site = "";
  let base = "";
  let start = "";

  beforeAll(async () => {
    const local = scratch();
    const shots = join(local, "Antarctica");
    mkdirSync(shots);
    // a.jpg's one star leaves it unticked, until it is ticked here.
    for (const [i, name] of ["a.jpg", "b.jpg"].entries())
      // oxlint-disable-next-line no-await-in-loop -- one exiftool write at a time
      await photo(
        shots,
        name,
        {
          "ExifIFD:DateTimeOriginal": `2024:12:28 0${i + 1}:00:00`,
          "ExifIFD:OffsetTimeOriginal": "-03:00",
          "XMP-photoshop:City": "Ushuaia",
          "XMP-photoshop:Country": "Argentina",
          "XMP-iptcCore:CountryCode": "AR",
          "XMP-iptcCore:AltTextAccessibility": "A penguin",
          "XMP-xmp:Rating": i === 0 ? 1 : 4,
        },
        { color: ["#204060", "#406080"][i] as string },
      );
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

  test("keeps the panel open, on its screen, its words kept", { timeout: 180_000 }, async () => {
    if (!browser) throw new Error("no browser");
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    let loads = 0;
    page.on("load", () => {
      loads += 1;
    });
    await page.goto(start);
    await page.waitForURL(`${base}/`);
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
    await panel.getByRole("button", { name: "Choose: 0 ticked" }).waitFor({ timeout: 30_000 });
    const before = loads;
    // Both are ticked in Choose; their words are typed in Fill in.
    await panel.getByRole("checkbox", { name: /^Tick Day 1/ }).click({ force: true });
    await panel.getByRole("button", { name: "Choose: 2 ticked" }).waitFor({ timeout: 30_000 });
    await panel.getByRole("button", { name: /^Fill in:/ }).click();
    // Typing as the copy is made: the page waits for the field to be left, then reloads.
    const words = panel.getByRole("textbox", { name: "Words for b.jpg" });
    await words.click();
    await words.pressSequentially("Seal on a floe", { delay: 40 });
    await page.waitForTimeout(3000);
    expect(loads).toBe(before);
    await words.press("Shift+Tab");
    await panel
      .getByRole("listitem")
      .filter({ hasText: "a.jpg" })
      .getByRole("button", { name: "On this Mac and the site" })
      .waitFor({ timeout: 60_000 });
    await expect.poll(() => loads, { timeout: 30_000 }).toBeGreaterThan(before);
    await panel.getByRole("heading", { name: "Pictures" }).waitFor({ timeout: 30_000 });
    await expect
      .poll(() => words.inputValue(), { timeout: 30_000 })
      .toBe("A penguinSeal on a floe");
    await panel.getByRole("button", { name: "Choose: 2 ticked" }).waitFor({ timeout: 30_000 });
    // The focus is back in the list where it was left, not on the screen's heading.
    await expect
      .poll(
        () =>
          panel.evaluate((e) => {
            const at = (e.getRootNode() as unknown as { activeElement: typeof e | null })
              .activeElement;
            return at?.closest("[data-row]") != null;
          }),
        { timeout: 15_000 },
      )
      .toBe(true);
    // Made and waiting for Publish, both still go up.
    await panel.getByRole("button", { name: "Check: 2 go up" }).waitFor({ timeout: 30_000 });
  });
});
