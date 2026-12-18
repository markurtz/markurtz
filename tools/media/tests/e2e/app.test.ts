// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media app end to end, as `media` starts it: local settings of its own (MEDIA_LOCAL) with a
// Local only folder of sample pictures and an album's folder, driven in Chromium through Playwright.
// It writes alt text through the review, then undoes it from the history, and checks the file each
// time; and it opens an album from the drop-down and looks at its Sync, which sends nothing. It stays on this machine: local
// folders only, and the map's tiles are refused. Run by hand with the e2e project
// (`mise run test --block media --e2e`, MEDIA_E2E=1).
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { saveLocal } from "../../src/app/albums/local.ts";
import { photo, scratch, tagsOf } from "../helpers/media.ts";

const MEDIA = join(import.meta.dirname, "../../bin/media");
const START_MS = 60_000;
const ALT = "XMP-iptcCore:AltTextAccessibility";
/** An album with a folder but no record yet: its Sync can only say so. */
const ICE = "studio/albums/e2e-ice";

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
    const settings = join(home, "settings.yaml");
    saveLocal(
      { albums: { [ICE]: [{ path: own, skip: [] }] }, loose: [folder], timeline: [] },
      settings,
    );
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

  test("opens an album from the drop-down, then looks at its Sync and New", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.route(/openfreemap/, (r) => r.abort());
    await page.goto(url);
    const albums = page.getByRole("region", { name: "Albums" });
    await albums.getByRole("searchbox").fill("e2e-ice");
    await albums.getByRole("button", { name: /^e2e-ice/ }).click();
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
});
