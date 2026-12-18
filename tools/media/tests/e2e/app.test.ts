// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media app end to end, as `media` starts it: local settings of its own (MEDIA_LOCAL) with a
// Local only folder of sample pictures, driven in Chromium through Playwright. It writes alt text through the review, then
// undoes it from the history, and checks the file each time. It stays on this machine: local
// folders only, and the map's tiles are refused. On the map it fills a place from the same
// camera's neighbor, into Changes only, and the timeline gives the camera its column. Run by hand with the e2e project
// (`mise run test --block media --e2e`, MEDIA_E2E=1).
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { saveLocal } from "../../src/app/albums/local.ts";
import { CAMERA, photo, scratch, tagsOf } from "../helpers/media.ts";

const MEDIA = join(import.meta.dirname, "../../bin/media");
const START_MS = 60_000;
const ALT = "XMP-iptcCore:AltTextAccessibility";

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

describe("the media app", { tags: ["regression"] }, () => {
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
    saveLocal({ albums: {}, loose: [folder, ship], timeline: [] }, settings);
    [app, url] = await start(
      { ...process.env, MEDIA_DRIVER: "", MEDIA_LOCAL: settings },
      await freePort(),
    );
    browser = await chromium.launch();
  }, START_MS);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
  });

  test("writes alt text through the review, then undoes it from the history", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await page
      .getByRole("region", { name: "Albums" })
      .getByRole("button", { name: /^trip/ })
      .click();
    await page.locator(".tile").first().click();
    await page.getByRole("button", { name: "Edit words" }).click();
    await page.getByRole("textbox", { name: "Alt" }).fill("A gentoo penguin on the ice");
    await page.getByRole("button", { name: "Review changes" }).click();
    await page.locator("dialog.review").waitFor();
    await page.getByRole("button", { name: /^Write/ }).click();
    await page.locator(".toast").waitFor();
    expect(tagsOf(file, `-${ALT}`)[ALT]).toBe("A gentoo penguin on the ice");

    await page.locator(".dock").getByRole("button", { name: "History" }).click();
    await page.locator("dialog.drawer").getByRole("button", { name: "Undo" }).first().click();
    await page.locator("dialog.review").waitFor();
    await page.getByRole("button", { name: /^Write/ }).click();
    await expect.poll(() => tagsOf(file, `-${ALT}`)[ALT]).toBeUndefined();
    expect(faults).toEqual([]);
  }, 60_000);

  test("fills a place on the map into Changes, and gives the camera a timeline column", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    await page
      .getByRole("region", { name: "Albums" })
      .getByRole("button", { name: /^ship/ })
      .click();
    await page.locator(".tile").first().waitFor();
    await page.keyboard.press("Alt+Digit4");
    await page.locator("canvas.maplibregl-canvas").waitFor();
    const strip = page.getByRole("region", { name: "No place yet" });
    await strip.getByRole("button", { name: "IMG_0101.jpg" }).click();
    await page.getByRole("button", { name: "Fill places" }).click();
    await page.getByText("Fill places: 1 suggestion in Changes.").waitFor();
    // A suggestion waits in Changes; the file is not written.
    expect(tagsOf(bare, "-GPSLatitude")).not.toHaveProperty("GPS:GPSLatitude");

    await page.keyboard.press("Alt+Digit5");
    await expect.poll(() => page.locator(".tl-col .tl-dot").count()).toBe(2);
    expect(await page.getByRole("list", { name: /Canon EOS R8/ }).count()).toBeGreaterThan(0);
    expect(faults).toEqual([]);
  }, 60_000);
});
