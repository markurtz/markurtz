// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media app end to end, as `media` starts it: local settings of its own (MEDIA_LOCAL) with
// folders of sample pictures attached to albums of a copy of the site (MEDIA_SITE) that nothing
// has been sent to yet, driven in Chromium through Playwright.
// It writes alt text through the review, then undoes it from the history, and checks the file each
// time; then tags from the foot of the right column. On the map it fills a place from the same camera's neighbor,
// into Changes only, and the timeline gives the camera its column. It opens an album from the
// drop-down and looks at its Sync, which sends nothing. It stays on this machine: local
// folders only, and the map's tiles are refused. It runs with the e2e project, in CI too
// (`mise run test --block media --e2e`).
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { saveLocal } from "../../src/app/albums/local.ts";
import { CAMERA, photo, scratch, tagsOf } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";

const MEDIA = join(import.meta.dirname, "../../bin/media");
const START_MS = 60_000;
const ALT = "XMP-iptcCore:AltTextAccessibility";
/** An album with a folder but no record yet: its Sync can only say so. */
const ICE = "studio/albums/e2e-ice";
/** Albums the site has a file for, with nothing sent yet: the sample pictures' folders feed them. */
const TRIP = "studio/albums/antarctica";
const SHIP = "studio/albums/iceland-2025";
/** Their titles, as the drop-down lists them. */
const TRIP_TITLE = "Silence at the Bottom of the World";
const SHIP_TITLE = "Chasing Solar Maximum";

/** Opens an album from the drop-down, found by its name. */
const openAlbum = async (page: Page, name: string): Promise<void> => {
  const albums = page.getByRole("region", { name: "Albums" });
  await albums.getByRole("searchbox").fill(name);
  await albums.getByRole("button", { name: new RegExp(`^${name}`) }).click();
};

/**
 * Opens an album and shows only its blocked pictures: the samples have no place or alt text, so
 * the next Sync wouldn't send them.
 */
const openBlocked = async (page: Page, name: string): Promise<void> => {
  await openAlbum(page, name);
  await page
    .getByRole("navigation", { name: "Album" })
    .getByRole("button", { name: /^Blocked/ })
    .click();
};

/** A port nothing is listening on. */
const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

/** Starts `media` and gives the address it prints, key and all. */
const start = (env: NodeJS.ProcessEnv, port: number): Promise<[ChildProcess, string]> =>
  new Promise((done, fail) => {
    const app = spawn(MEDIA, ["--no-open", "--port", String(port)], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let said = "";
    const hear = (chunk: Buffer): void => {
      said += chunk.toString();
      const url = /http:\/\/127\.0\.0\.1:\d+\/\?key=\S+/.exec(said)?.[0];
      if (url) done([app, url]);
    };
    app.stdout.on("data", hear);
    app.stderr.on("data", hear);
    app.once("exit", (code) => fail(new Error(`media stopped (${code}): ${said}`)));
  });

describe("the media app", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let url = "";
  let file = "";
  let bare = "";

  beforeAll(async () => {
    const home = scratch();
    const folder = join(home, "trip");
    mkdirSync(folder);
    file = await photo(folder, "IMG_0001.jpg", {
      "ExifIFD:DateTimeOriginal": "2026:06:14 15:00:00",
    });
    const own = join(home, "ice");
    mkdirSync(own);
    await photo(own, "IMG_0002.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:15 15:00:00" });
    const ship = join(home, "ship");
    mkdirSync(ship);
    await photo(ship, "IMG_0100.jpg", {
      ...CAMERA,
      "ExifIFD:DateTimeOriginal": "2026:06:15 08:00:00",
      "GPS:GPSLatitude": 54.8,
      "GPS:GPSLatitudeRef": "S",
      "GPS:GPSLongitude": 68.3,
      "GPS:GPSLongitudeRef": "W",
    });
    bare = await photo(ship, "IMG_0101.jpg", {
      ...CAMERA,
      "ExifIFD:DateTimeOriginal": "2026:06:15 08:05:00",
    });
    const settings = join(home, "settings.yaml");
    saveLocal(
      {
        albums: {
          [ICE]: [{ path: own, skip: [] }],
          // Every file is included: none of them has stars.
          [TRIP]: [{ path: folder, select: "every file", skip: [] }],
          [SHIP]: [{ path: ship, select: "every file", skip: [] }],
        },
        timeline: [],
      },
      settings,
    );
    [app, url] = await start(
      // A copy of the site with no records: nothing has been sent to any item yet.
      { ...process.env, MEDIA_DRIVER: "", MEDIA_LOCAL: settings, MEDIA_SITE: siteCopy() },
      await freePort(),
    );
    browser = await chromium.launch();
  }, START_MS);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
  });

  test("collects alt text, writes it through the review, then undoes it from the history", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await openBlocked(page, TRIP_TITLE);
    await page.locator(".tile").first().click();
    const alt = page.getByRole("complementary", { name: "Picked" }).getByRole("textbox", {
      name: "Alt text",
    });
    await alt.fill("A gentoo penguin on the ice");
    await alt.press("Enter");
    // The table shows the change collected, and writes it through the one review. View keys
    // are left to the field while one has the focus.
    await alt.blur();
    await page.keyboard.press("Alt+Digit3");
    await page.getByRole("table", { name: "Pictures as a table" }).getByTitle("Changed").waitFor();
    await page.getByRole("button", { name: "Review changes" }).click();
    await page.locator("dialog.review").waitFor();
    await page.getByRole("button", { name: /^Write/ }).click();
    await page.locator(".toast").waitFor();
    expect(tagsOf(file, `-${ALT}`)[ALT]).toBe("A gentoo penguin on the ice");

    await page.locator(".top").getByRole("button", { name: "History" }).click();
    await page
      .getByRole("dialog", { name: "History" })
      .getByRole("button", { name: /^Undo / })
      .first()
      .click();
    await page.locator("dialog.review").waitFor();
    await page.getByRole("button", { name: /^Write/ }).click();
    await expect.poll(() => tagsOf(file, `-${ALT}`)[ALT]).toBeUndefined();

    // A tag typed in the tag box is collected as a change; a quick tag key takes it off, and the
    // two cancel: nothing is left to write.
    const dock = page.locator(".pending-buttons");
    await dock.getByRole("button", { name: "Tags" }).click();
    const tags = page.getByRole("region", { name: "Tags" });
    await tags.getByRole("combobox", { name: "Add a tag" }).first().fill("what|Penguin");
    await tags.getByRole("combobox", { name: "Add a tag" }).first().press("Enter");
    await expect
      .poll(() => dock.getByRole("button", { name: /^Unsaved edits/ }).textContent())
      .toBe("Unsaved edits1");
    await tags.locator(".pin-from").getByRole("button", { name: "Penguin" }).click();
    await page.keyboard.press("1");
    await expect
      .poll(() => dock.getByRole("button", { name: /^Unsaved edits/ }).textContent())
      .toBe("Unsaved edits0");
    expect(faults).toEqual([]);
  }, 60_000);

  test("picks in the gallery with a box and keys, steps through one picture, and In view picks", async () => {
    const folder = dirname(file);
    await Promise.all(
      [
        ["IMG_0002.jpg", "2026:06:15 09:00:00"],
        ["IMG_0003.jpg", "2026:06:15 10:00:00"],
      ].map(([name, taken]) =>
        photo(
          folder,
          name as string,
          { "ExifIFD:DateTimeOriginal": taken as string },
          { width: 32, height: 48 },
        ),
      ),
    );
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await openBlocked(page, TRIP_TITLE);
    await expect.poll(() => page.locator(".gallery .tile").count()).toBe(3);
    // Two days, each a heading; the second day's picks its two pictures.
    await page.locator(".gallery-head").filter({ hasText: "Jun 15" }).getByRole("button").click();
    await page.getByRole("toolbar", { name: "Selection" }).getByText("2 selected").waitFor();
    // A box dragged from empty space picks every tile it covers.
    const rows = (await page.locator(".gallery-rows").boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    await page.mouse.move(rows.x + rows.width - 4, rows.y + 4);
    await page.mouse.down();
    await page.mouse.move(rows.x + 2, rows.y + rows.height - 2, { steps: 4 });
    await page.mouse.up();
    await page.getByRole("toolbar", { name: "Selection" }).getByText("3 selected").waitFor();
    // The keys: Escape clears, an arrow picks the first, Enter opens it alone.
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.locator(".single-name").textContent()).toBe("IMG_0001.jpg");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => page.locator(".single-name").textContent()).toBe("IMG_0002.jpg");
    await page.keyboard.press(" ");
    await page.locator(".gallery").waitFor();
    // With nothing picked, In view picks the pictures with no alt text.
    await page.keyboard.press("Escape");
    const inView = page.getByRole("region", { name: "In view" });
    await inView.getByRole("button", { name: /^No alt text/ }).click();
    await page.getByRole("toolbar", { name: "Selection" }).getByText("3 selected").waitFor();
    expect(faults).toEqual([]);
  }, 60_000);

  test("opens an album from the drop-down, then looks at its Sync and New", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await openAlbum(page, "e2e-ice");
    const albums = page.getByRole("region", { name: "Albums" });
    const column = page.getByRole("navigation", { name: "Album" });
    await column.getByText("ice", { exact: true }).waitFor();
    await column.getByRole("button", { name: "Sync" }).click();
    const sync = page.getByRole("dialog", { name: "Sync" });
    await sync.getByText(/has no record/).waitFor();
    await page.keyboard.press("Escape");
    await column.getByRole("button", { name: "e2e-ice" }).click();
    await albums.getByRole("button", { name: "New in Albums" }).click();
    const made = page.getByRole("dialog", { name: "New" });
    await made.getByRole("textbox", { name: "Title" }).fill("Ice cave");
    await made.getByText("Shown at /studio/albums/ice-cave").waitFor();
    await page.keyboard.press("Escape");
    expect(faults).toEqual([]);
  }, 60_000);

  test("draws the map with no network, places a picture there, and gives the camera a timeline column", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    // The street detail and its names can't load; the map's own parts must.
    page.on("console", (m) => {
      if (m.type() === "error" && !/openfreemap|Failed to load resource/.test(m.text()))
        faults.push(m.text());
    });
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await openBlocked(page, SHIP_TITLE);
    await page.locator(".tile").first().waitFor();
    await page.keyboard.press("Alt+Digit4");
    await page.locator("canvas.maplibregl-canvas").waitFor();
    await page.getByText(/Street detail didn't load/).waitFor();
    const tray = page.getByRole("region", { name: "No place yet" });
    await tray.getByRole("button", { name: "IMG_0101.jpg" }).click();
    // Away from the placed picture's pin, a click offers the spot.
    const box = await page.locator(".map-box").boundingBox();
    if (!box) throw new Error("no map on the page");
    await page.mouse.click(box.x + box.width / 2 + 160, box.y + box.height / 2 + 60);
    await page.getByRole("button", { name: "Place IMG_0101.jpg here" }).click();
    await page.getByText(/for IMG_0101\.jpg, added to unsaved edits\./).waitFor();
    // An unsaved edit: the file is not written.
    expect(tagsOf(bare, "-GPSLatitude")).not.toHaveProperty("GPS:GPSLatitude");

    await page.keyboard.press("Alt+Digit5");
    await expect.poll(() => page.locator(".tl-col .tl-dot").count()).toBe(2);
    expect(await page.getByRole("list", { name: /Canon EOS R8/ }).count()).toBeGreaterThan(0);
    expect(faults).toEqual([]);
  }, 60_000);
});
