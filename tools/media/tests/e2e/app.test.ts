// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media app end to end, as `media` starts it: local settings of its own (MEDIA_LOCAL) with a
// Local only folder of sample pictures, driven in Chromium through Playwright. It writes alt text through the review, then
// undoes it from the history, and checks the file each time; then tags through the dock. It stays on this machine: local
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

    const dock = page.locator(".dock");
    await dock.getByRole("button", { name: "History" }).click();
    await page
      .getByRole("region", { name: "History" })
      .getByRole("button", { name: "Undo" })
      .first()
      .click();
    await page.locator("dialog.review").waitFor();
    await page.getByRole("button", { name: /^Write/ }).click();
    await expect.poll(() => tagsOf(file, `-${ALT}`)[ALT]).toBeUndefined();

    // A tag typed in the dock's tag box is collected as a change; a quick tag key takes it off.
    await dock.getByRole("button", { name: "Tags" }).click();
    const tags = page.getByRole("region", { name: "Tags" });
    await tags.getByRole("combobox", { name: "Add a tag" }).first().fill("what|Penguin");
    await tags.getByRole("combobox", { name: "Add a tag" }).first().press("Enter");
    await expect
      .poll(() => dock.getByRole("button", { name: /^Changes/ }).textContent())
      .toBe("Changes1");
    await tags.locator(".pin-from").getByRole("button", { name: "Penguin" }).click();
    await page.keyboard.press("1");
    await expect
      .poll(() => dock.getByRole("button", { name: /^Changes/ }).textContent())
      .toBe("Changes2");
    expect(faults).toEqual([]);
  }, 60_000);
});
