// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Page view end to end, as `manage` starts it: three pictures of an album are sent by a real
// Sync (local storage), then its page is laid out in the Page view: a section from the filter, a
// text block next to a picture, dragged beside another, and two covers as a slideshow. The Sync
// button then counts the page edits alone, its preview lists them, and confirming writes them into
// the album's page.yaml. It stays on this machine and runs with the e2e project.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { saveLocal } from "../../src/app/albums/local.ts";
import { CAMERA, photo, scratch } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";

const MANAGE = join(import.meta.dirname, "../../bin/manage");
const START_MS = 60_000;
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

/** Starts `manage` and gives the address it prints, key and all. */
const start = (env: NodeJS.ProcessEnv, port: number): Promise<[ChildProcess, string]> =>
  new Promise((done, fail) => {
    const app = spawn(MANAGE, ["--no-open", "--port", String(port)], {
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
    app.once("exit", (code) => fail(new Error(`manage exited (${code}): ${said}`)));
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
    site = siteCopy();
    [app, url] = await start(
      { ...process.env, MEDIA_DRIVER: "", MEDIA_LOCAL: settings, MEDIA_SITE: site },
      await freePort(),
    );
    browser = await chromium.launch();
  }, START_MS);

  afterAll(async () => {
    await browser?.close();
    app?.kill("SIGTERM");
  });

  test("lays out the page: a section from the filter, a block by a picture, dragged, covers; Sync writes page.yaml", async () => {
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

    await page.keyboard.press("Alt+Digit6");
    await page.getByRole("region", { name: "Top" }).waitFor();

    // A section from the filter: Scene Kayaking.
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
    await page.getByRole("region", { name: "On the water" }).waitFor();
    // The filter off again, every picture shows.
    await page
      .locator(".page-bar")
      .getByRole("button", { name: /^Filter/ })
      .click();
    await page
      .getByRole("dialog", { name: "Filter" })
      .getByRole("checkbox", { name: /Kayaking/ })
      .uncheck();
    await page.keyboard.press("Escape");

    // Text after the first picture, then dragged to after the second.
    await page.getByRole("button", { name: /^file 1\b/ }).click();
    await menu(page, "Add", /^Text/);
    const text = page.getByRole("dialog", { name: "Add text" });
    await text.getByRole("textbox", { name: "Words" }).fill("Ice in the **harbor**.");
    await text.getByRole("button", { name: "Add" }).click();
    const block = page.getByRole("article", { name: /^Text/ });
    await expect.poll(() => block.locator("strong").textContent()).toBe("harbor");
    const second = page.getByRole("button", { name: /^file 2\b/ });
    const box = await second.boundingBox();
    if (!box) throw new Error("the second picture isn't on the page");
    await block.dragTo(second, { targetPosition: { x: box.width - 8, y: box.height / 2 } });
    // Three edits: the section, the text, and its move.
    await page.getByRole("button", { name: "3 page edits", exact: true }).waitFor();

    // Two covers: a slideshow.
    await page.getByRole("button", { name: /^file 1\b/ }).click();
    await page.getByRole("button", { name: "Make cover", exact: true }).click();
    await page.getByRole("button", { name: /^file 3\b/ }).click();
    await page.getByRole("button", { name: "Add to slideshow" }).click();
    await page.getByText("Slideshow of 2").waitFor();

    // Only the page waits now: the Sync counts its edits, lists them, and writes them.
    const button = column.getByRole("button", { name: /^Sync \d+ page edits$/ });
    await button.waitFor();
    await button.click();
    const part = sync.getByRole("region", { name: "Page" });
    await part.getByText(`written into src/content/${TRIP}/page.yaml`, { exact: false }).waitFor();
    await sync.getByRole("button", { name: /^Write \d+ page edits$/ }).click();
    await sync.waitFor({ state: "detached", timeout: 60_000 });
    await column.getByRole("button", { name: "Up to date" }).waitFor({ timeout: 30_000 });

    const written = readFileSync(join(site, "src/content", TRIP, "page.yaml"), "utf8");
    expect(written).toContain("covers: [1, 3]");
    expect(written).toContain(
      "sections:\n  - id: on-the-water\n    title: On the water\n    rule:\n      scene: [Kayaking]\n",
    );
    expect(written).toContain(
      "blocks:\n  - id: ice-in-the-harbor\n    type: text\n    at: {after: 2}\n    text: Ice in the **harbor**.\n",
    );
    // What was written by hand stays as it was.
    expect(written).toContain("title: Silence at the Bottom of the World\n");
    expect(faults).toEqual([]);
  }, 180_000);
});
