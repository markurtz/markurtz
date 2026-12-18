// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media app end to end, as `media` starts it: local settings of its own (MEDIA_LOCAL) with a
// Local only folder of sample pictures, driven in Chromium through Playwright. It writes alt text through the review, then
// undoes it from the history, and checks the file each time. It stays on this machine: local
// folders only, and the map's tiles are refused. Run by hand with the e2e project
// (`mise run test --block media --e2e`, MEDIA_E2E=1).
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { saveLocal } from "../../src/app/albums/local.ts";
import { photo, scratch, tagsOf } from "../helpers/media.ts";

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

  beforeAll(async () => {
    const home = scratch();
    const folder = join(home, "trip");
    mkdirSync(folder);
    file = await photo(folder, "IMG_0001.jpg", {
      "ExifIFD:DateTimeOriginal": "2026:06:14 15:00:00",
    });
    const settings = join(home, "settings.yaml");
    saveLocal({ albums: {}, loose: [folder], timeline: [] }, settings);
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
    await page
      .getByRole("region", { name: "Albums" })
      .getByRole("button", { name: /^trip/ })
      .click();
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
});
