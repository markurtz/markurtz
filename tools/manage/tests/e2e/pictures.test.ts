// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's pictures end to end, on a copy of the site in its own dev server, with a folder of
// photos attached: Choose (tick the pictures), Fill in (give them words), then Check, with a reload
// and a second window on the same album in the middle. The ticks and every edit made in either
// window are kept on this machine, each window sees the other's, and Check's Save originals
// writes them all into the photo files.
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { exif, photo, scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const START_MS = 90_000;
const ALBUM = "/studio/albums/antarctica/";

/** Types a picture's words, then leaves the field, as a person does. */
const say = async (page: Page, name: string, words: string): Promise<void> => {
  const box = page
    .getByRole("region", { name: "Site manager" })
    .getByRole("textbox", { name: `Words for ${name}` });
  await box.fill(words);
  await box.press("Tab");
};

describe("an album's pictures", { tags: ["sanity"] }, () => {
  let app: ChildProcess | undefined;
  let browser: Browser | undefined;
  let site = "";
  let base = "";
  let start = "";
  let local = "";
  let shots = "";

  beforeAll(async () => {
    local = scratch();
    shots = join(local, "Antarctica");
    mkdirSync(shots);
    for (const [i, name] of ["a.jpg", "b.jpg", "c.jpg"].entries())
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
          "XMP-xmp:Rating": 4,
        },
        { color: ["#204060", "#406080", "#6080a0"][i] as string },
      );
    const settings = join(local, "settings.yaml");
    writeFileSync(
      settings,
      `albums:\n  studio/albums/antarctica:\n    - path: ${shots}\ntimeline: []\n`,
    );
    // Only ticked pictures go up, and a new folder's files wait unticked: these are ticked, as
    // Choose would have left them.
    mkdirSync(join(local, "ticked"));
    writeFileSync(
      join(local, "ticked", `${encodeURIComponent("studio/albums/antarctica")}.json`),
      JSON.stringify({
        version: 1,
        stamp: "start",
        from: "new",
        ticked: ["a.jpg", "b.jpg", "c.jpg"].map((name) => ({ name, file: join(shots, name) })),
      }),
    );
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

  /** The album's page with the panel open on it. */
  const opened = async (): Promise<Page> => {
    if (!browser) throw new Error("no browser");
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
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
    return page;
  };

  /** The words of each edit kept on this machine for Publish, by its title. */
  const kept = (): string[] => {
    const dir = join(local, "held");
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((f) =>
      (JSON.parse(readFileSync(join(dir, f), "utf8")) as { held: { title: string }[] }).held.map(
        (h) => h.title,
      ),
    );
  };

  /** A photo file's alt text, as exiftool reads it. */
  const altOf = (name: string): string =>
    exif(["-s3", "-XMP-iptcCore:AltTextAccessibility", join(shots, name)]).trim();

  test(
    "edits made across a reload and in two windows are all kept, and Save edits writes them all",
    { timeout: 240_000 },
    async () => {
      const one = await opened();
      const panel = one.getByRole("region", { name: "Site manager" });
      await panel
        .getByRole("button", { name: /Pictures/ })
        .first()
        .click();
      // Choose: nothing goes up until it is ticked. A day's tick takes all three.
      await panel.getByRole("button", { name: "Choose: 0 ticked" }).waitFor({
        timeout: 30_000,
      });
      await panel
        .getByRole("checkbox", { name: /^Tick Day 1/ })
        .first()
        .click({ force: true });
      await panel.getByRole("button", { name: "Choose: 3 ticked" }).waitFor({ timeout: 30_000 });
      // Fill in: the ticked pictures, each with what it still needs.
      await panel.getByRole("button", { name: /^Fill in: 3 need you/ }).click();
      await say(one, "a.jpg", "Gentoo on the ice");
      await expect.poll(kept, { timeout: 15_000 }).toEqual(["Words of a.jpg"]);
      await panel.getByRole("button", { name: /^Fill in: 2 need you/ }).waitFor();

      // A reload loses nothing: the stage, the ticks and the words come back, not from the tab.
      await one.reload();
      const again = one.getByRole("region", { name: "Site manager" });
      await expect
        .poll(() => again.getByRole("textbox", { name: "Words for a.jpg" }).inputValue(), {
          timeout: 60_000,
        })
        .toBe("Gentoo on the ice");

      // A second window on the same album sees the first's words, and adds its own.
      const two = await opened();
      const other = two.getByRole("region", { name: "Site manager" });
      await other
        .getByRole("button", { name: /Pictures/ })
        .first()
        .click();
      // It starts on Choose, with the first window's ticks.
      await other.getByRole("button", { name: "Choose: 3 ticked" }).waitFor({ timeout: 60_000 });
      await other.getByRole("button", { name: /^Fill in: 2 need you/ }).click();
      await expect
        .poll(() => other.getByRole("textbox", { name: "Words for a.jpg" }).inputValue(), {
          timeout: 60_000,
        })
        .toBe("Gentoo on the ice");
      await say(two, "b.jpg", "Seal on a floe");
      await expect.poll(kept, { timeout: 15_000 }).toEqual(["Words of a.jpg", "Words of b.jpg"]);

      // Back in the first window, the second's words are there, and an edit here keeps them.
      await one.bringToFront();
      await expect
        .poll(() => again.getByRole("textbox", { name: "Words for b.jpg" }).inputValue(), {
          timeout: 30_000,
        })
        .toBe("Seal on a floe");
      await say(one, "c.jpg", "Ice in the bay");
      await expect
        .poll(kept, { timeout: 15_000 })
        .toEqual(["Words of a.jpg", "Words of b.jpg", "Words of c.jpg"]);

      // Check: all three go up, nothing is blocked; Save originals lists every edit, from both
      // windows, and writes each into its photo file.
      await again
        .getByRole("button", { name: /^Fill in: All filled/ })
        .waitFor({ timeout: 30_000 });
      await again.getByRole("button", { name: /^Check: / }).click();
      await again.getByRole("button", { name: "Save originals only" }).click();
      const save = again.getByRole("region", { name: "Save edits" });
      for (const words of ["Gentoo on the ice", "Seal on a floe", "Ice in the bay"])
        // oxlint-disable-next-line no-await-in-loop -- each line in turn, as the list shows them
        await save.getByText(words, { exact: false }).first().waitFor({ timeout: 30_000 });
      await save.getByRole("button", { name: "Write into 3 files" }).click();
      await expect.poll(() => altOf("c.jpg"), { timeout: 60_000 }).toBe("Ice in the bay");
      expect(altOf("a.jpg")).toBe("Gentoo on the ice");
      expect(altOf("b.jpg")).toBe("Seal on a floe");
      // Written, the edits are no longer kept for Publish.
      await expect.poll(kept, { timeout: 15_000 }).toEqual([]);
      await one.close();
      await two.close();
    },
  );
});
