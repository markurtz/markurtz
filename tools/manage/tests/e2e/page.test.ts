// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Page view end to end, as `manage` starts it: three pictures of an album are sent by a real
// Sync (local storage), staged beside the run's settings. A site page is laid out in the Site
// manager's panel, so an edit made here is refused, says so, and leaves page.yaml as it was. It
// stays on this machine and runs with the e2e project.
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { keptBeside, LOCAL_DIR, saveLocal } from "../../src/app/albums/local.ts";
import { CAMERA, photo, scratch } from "../helpers/media.ts";
import { launch } from "../helpers/launch.ts";
import { siteToRun } from "../helpers/site.ts";

const START_MS = 60_000;

/** Every file under a folder, by its path from there: none when it isn't there. */
const filesIn = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }).toSorted() : [];
const TRIP = "studio/albums/antarctica";
const TRIP_TITLE = "Silence at the Bottom of the World";

/** A picture's facts as a good export has them, so a Sync sends it. */
const good = (when: string, scene: string) => ({
  ...CAMERA,
  "ExifIFD:DateTimeOriginal": when,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": `${scene} near Ushuaia`,
  "XMP-dc:Creator": "Mark Kurtz",
  "XMP-lr:HierarchicalSubject": `Scene|${scene}`,
});

/** Opens an album from the switcher, found by its name: it opens by itself while none is open. */
const openAlbum = async (page: Page, name: string): Promise<void> => {
  const albums = page.getByRole("dialog", { name: "Albums" });
  if (!(await albums.isVisible())) await page.locator(".album-switch").click();
  await albums.getByRole("searchbox").fill(name);
  await albums.getByRole("button", { name: new RegExp(`^${name}`) }).click();
};

/** Picks an item from a menu opened by its button in the Page view's bar. */
const menu = async (page: Page, button: string | RegExp, item: string | RegExp): Promise<void> => {
  await page.locator(".page-bar").getByRole("button", { name: button }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

describe("the Page view", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let url = "";
  let site = "";

  let staged = "";
  /** What waits in the repository's own staging folder before the run: the run adds nothing. */
  let queued: string[] = [];

  beforeAll(async () => {
    const home = scratch();
    const folder = join(home, "trip");
    mkdirSync(folder);
    await photo(folder, "IMG_0001.jpg", good("2024:12:24 09:00:00", "Harbor"), {
      color: "#224466",
    });
    await photo(folder, "IMG_0002.jpg", good("2024:12:24 10:00:00", "Harbor"), {
      color: "#446622",
    });
    await photo(folder, "IMG_0003.jpg", good("2024:12:26 09:00:00", "Kayaking"), {
      color: "#662244",
    });
    const settings = join(home, "settings.yaml");
    saveLocal(
      { albums: { [TRIP]: [{ path: folder, select: "every file", skip: [] }] }, timeline: [] },
      settings,
    );
    ({ staged } = keptBeside(settings));
    queued = filesIn(keptBeside(join(LOCAL_DIR, "settings.yaml")).staged);
    site = siteToRun();
    const launched = await launch({
      ...process.env,
      MEDIA_DRIVER: "",
      MEDIA_LOCAL: settings,
      MEDIA_SITE: site,
    });
    app = launched.app;
    url = launched.window;
    browser = await chromium.launch();
  }, START_MS);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
    if (site) rmSync(site, { recursive: true, force: true });
  });

  test("a Sync stages the pictures; the page itself is laid out in the panel, not here", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await openAlbum(page, TRIP_TITLE);
    const column = page.getByRole("navigation", { name: "Album" });
    const sync = page.getByRole("dialog", { name: "Sync" });

    // The pictures go first: a real Sync, to this machine.
    await column.getByRole("button", { name: /^Sync/ }).click();
    await sync.getByRole("button", { name: "Sync 3 pictures" }).click();
    await sync.waitFor({ state: "detached", timeout: 60_000 });
    await column.getByRole("button", { name: "Up to date" }).waitFor({ timeout: 30_000 });
    // Staged beside the run's own settings, never into the queue the real Publish uploads from.
    expect(filesIn(join(staged, TRIP))).toEqual(expect.arrayContaining(["01", "02", "03"]));
    expect(filesIn(keptBeside(join(LOCAL_DIR, "settings.yaml")).staged)).toEqual(queued);

    await page.keyboard.press("Alt+Digit6");
    await page.getByRole("region", { name: "Top" }).waitFor();

    // A site page is laid out in the Site manager's panel, written as it is edited: the window
    // keeps no edits for it, and says where it is laid out.
    const before = readFileSync(join(site, "src/content", TRIP, "page.yaml"), "utf8");
    await page
      .locator(".page-bar")
      .getByRole("button", { name: /^Filter/ })
      .click();
    await page
      .getByRole("dialog", { name: "Filter" })
      .getByRole("checkbox", { name: /Kayaking/ })
      .check();
    await page.keyboard.press("Escape");
    await menu(page, "Add", /Section from the filter/);
    const section = page.getByRole("dialog", { name: "Add section" });
    await section.getByText("Scene: Kayaking").waitFor();
    await section.getByRole("textbox", { name: "Title" }).fill("On the water");
    await section.getByRole("button", { name: "Add" }).click();
    await page
      .getByText(`${TRIP} is laid out in the Site manager's panel, on its page`, { exact: false })
      .waitFor();
    await expect.poll(() => page.getByRole("region", { name: "On the water" }).count()).toBe(0);
    await column.getByRole("button", { name: "Up to date" }).waitFor();
    expect(readFileSync(join(site, "src/content", TRIP, "page.yaml"), "utf8")).toBe(before);
    expect(faults).toEqual([]);
  }, 180_000);
});
