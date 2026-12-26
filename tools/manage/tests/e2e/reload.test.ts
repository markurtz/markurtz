// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel across the site's reloads, end to end on a copy of the site in its own dev server. A
// write redraws the page with a reload, on a project and on an album: while a field has the focus
// the page waits, every word reaches the file, and leaving the field lets the page follow. Keys
// typed while the page reloads anyway are held and typed into the field once it is back.
// A value the site's own checks refuse leaves the page as it was and the panel open, saying why,
// and the page follows again once the value is put right.
import type { ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { launch } from "../helpers/launch.ts";
import { scratch } from "../helpers/media.ts";
import { OFFLINE, siteToRun } from "../helpers/site.ts";

const START_MS = 90_000;
const PROJECT = "/lab/projects/coffee-table/";
const PROJECT_FILE = "src/content/lab/projects/coffee-table/page.yaml";
const ALBUM = "/studio/albums/antarctica/";
const RECIPE = "/lab/recipes/biscuits/";
const RECIPE_FILE = "src/content/lab/recipes/biscuits/page.yaml";
const ALBUM_FILE = "src/content/studio/albums/antarctica/page.yaml";

/** The panel's canvas, in Astro's toolbar. Run in the page. */
const CANVAS =
  "document.querySelector('astro-dev-toolbar')?.shadowRoot?.querySelector('astro-dev-toolbar-app-canvas[data-app-id=\"site-manager\"]')?.shadowRoot";

/** The focused field in the panel: its name and caret. Run in the page. */
const FOCUSED_FIELD = `(() => {
  const at = ${CANVAS}?.activeElement;
  return at && 'selectionStart' in at ? { name: at.name, start: at.selectionStart, end: at.selectionEnd } : null;
})()`;

/** Whether the site's page shows these words, outside the panel. Run in the page. */
const SHOWS = (words: string): string =>
  `document.querySelector("main")?.textContent?.includes(${JSON.stringify(words)}) ?? false`;

/** Marks this page, to tell when the site has reloaded it. Run in the page. */
const MARK = "window.__notReloaded = true";
const MARKED = "window.__notReloaded === true";

/** What a text box or text area has, named here: these tests type without the browser's types. */
interface TextField {
  readonly value: string;
  setSelectionRange(start: number, end: number): void;
}

/**
 * Puts the caret at the end of a field, the same on every system: End moves it on Linux and
 * Windows, but not on a Mac, where it only scrolls.
 */
const caretAtEnd = (field: Locator): Promise<void> =>
  field.evaluate((el) => {
    const text = el as unknown as TextField;
    text.setSelectionRange(text.value.length, text.value.length);
  });

/**
 * Brings the page's title and summary into view: an entry's own page opens on them, another page
 * shows them under Details.
 */
const toTitle = async (panel: Locator): Promise<void> => {
  const title = panel.getByRole("textbox", { name: "Title" });
  const details = panel.getByRole("button", { name: /^Details/ });
  await details.or(title).first().waitFor({ timeout: 30_000 });
  if (!(await title.isVisible())) await details.click();
};

/** Types into Summary with pauses about as long as the panel waits, then leaves the field. */
const typeThrough = async (page: Page, file: string): Promise<string> => {
  const panel = page.getByRole("region", { name: "Site manager" });
  await toTitle(panel);
  const summary = panel.getByRole("textbox", { name: "Summary" });
  await summary.focus();
  await caretAtEnd(summary);
  const was = await summary.inputValue();
  await page.evaluate(MARK);
  // Each pause writes the words; the page waits while the field has the focus, so no key is lost.
  await page.keyboard.type(" aa", { delay: 40 });
  await page.waitForTimeout(1100);
  await page.keyboard.type(" bb", { delay: 40 });
  await page.waitForTimeout(950);
  await page.keyboard.type(" cc", { delay: 40 });
  await page.waitForTimeout(1200);
  await page.keyboard.type(" dd", { delay: 40 });
  const want = `${was} aa bb cc dd`;
  await expect
    .poll(() => readFileSync(file, "utf8"), { timeout: 15_000 })
    .toContain(`summary: ${want}\n`);
  expect(await summary.inputValue()).toBe(want);
  // The site follows each pause in place: no reload, the focus and caret where they were.
  await expect.poll(() => page.evaluate(SHOWS("aa bb cc dd")), { timeout: 15_000 }).toBe(true);
  expect(await page.evaluate<boolean>(MARKED)).toBe(true);
  expect(await page.evaluate(FOCUSED_FIELD)).toEqual({
    name: "summary",
    start: want.length,
    end: want.length,
  });
  // Leaving the field (here for the page) lets the site follow; the panel comes back as it was.
  await page.locator("main h1").first().click();
  await expect.poll(() => page.evaluate<boolean>(MARKED), { timeout: 15_000 }).toBe(false);
  await expect
    .poll(() => panel.getByRole("textbox", { name: "Summary" }).inputValue(), { timeout: 15_000 })
    .toBe(want);
  // The field was left: the focus isn't put back in it.
  expect(await page.evaluate(FOCUSED_FIELD)).toBeNull();
  return want;
};

/** Reloads the page while Summary has the focus and types as it comes back: the keys are held. */
const typeAcross = async (page: Page, file: string): Promise<string> => {
  const panel = page.getByRole("region", { name: "Site manager" });
  const summary = panel.getByRole("textbox", { name: "Summary" });
  await summary.focus();
  await caretAtEnd(summary);
  const was = await summary.inputValue();
  await Promise.all([page.waitForEvent("domcontentloaded"), page.evaluate("location.reload()")]);
  await page.keyboard.type(" ee", { delay: 40 });
  await expect
    .poll(() => panel.getByRole("textbox", { name: "Summary" }).inputValue(), { timeout: 15_000 })
    .toBe(`${was} ee`);
  await expect
    .poll(() => page.evaluate(FOCUSED_FIELD), { timeout: 10_000 })
    .toEqual({ name: "summary", start: was.length + 3, end: was.length + 3 });
  await expect
    .poll(() => readFileSync(file, "utf8"), { timeout: 15_000 })
    .toContain(`summary: ${was} ee\n`);
  return `${was} ee`;
};

describe("the panel across the site's reloads", { tags: ["sanity"] }, () => {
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
      MANAGE_DRIVER: "",
      MANAGE_LOCAL: settings,
      MANAGE_SITE: site,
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

  /** A page of the site with the panel open on it. */
  const opened = async (address: string): Promise<Page> => {
    if (!browser) throw new Error("no browser");
    const page = await browser.newPage();
    await page.goto(start);
    await page.waitForURL(`${base}/`);
    await page.goto(`${base}${address}`);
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

  test(
    "on a project, every word typed reaches the file, and the page follows the field",
    {
      timeout: 120_000,
    },
    async () => {
      const page = await opened(PROJECT);
      const typed = await typeThrough(page, join(site, PROJECT_FILE));
      const after = await typeAcross(page, join(site, PROJECT_FILE));
      await page.close();
      expect(after).toBe(`${typed} ee`);
    },
  );

  test(
    "on a recipe, which the site reads outside its collections, the page follows too",
    {
      timeout: 120_000,
    },
    async () => {
      const page = await opened(RECIPE);
      const panel = page.getByRole("region", { name: "Site manager" });
      await toTitle(panel);
      const title = panel.getByRole("textbox", { name: "Title" });
      await title.focus();
      await caretAtEnd(title);
      await page.evaluate(MARK);
      // The page's art, drawn from the title and set moving by the site's script, stays as drawn.
      const KEEP_ART =
        'for (const el of document.querySelectorAll("main svg[data-view] *")) Object.assign(el, { kept: true })';
      const ART_KEPT =
        '[...document.querySelectorAll("main svg[data-view] *")].every((el) => el.kept === true)';
      await page.evaluate(KEEP_ART);
      await page.keyboard.type(" Deluxe", { delay: 40 });
      await expect
        .poll(() => page.evaluate(SHOWS("Biscuits Deluxe")), { timeout: 15_000 })
        .toBe(true);
      expect(await page.evaluate<boolean>(MARKED)).toBe(true);
      expect(await page.evaluate<boolean>(ART_KEPT)).toBe(true);
      await page.close();
      expect(readFileSync(join(site, RECIPE_FILE), "utf8")).toContain("title: Biscuits Deluxe\n");
    },
  );

  test("on an album, the same", { timeout: 120_000 }, async () => {
    const page = await opened(ALBUM);
    const typed = await typeThrough(page, join(site, ALBUM_FILE));
    await page.close();
    expect(readFileSync(join(site, ALBUM_FILE), "utf8")).toContain(`summary: ${typed}\n`);
  });

  test(
    "a link to no page costs only its page, whose panel puts it right",
    {
      timeout: 120_000,
    },
    async () => {
      const page = await opened(PROJECT);
      const panel = page.getByRole("region", { name: "Site manager" });
      await toTitle(panel);
      const title = panel.getByRole("textbox", { name: "Title" });
      await title.waitFor();
      const file = join(site, PROJECT_FILE);
      const was = readFileSync(file, "utf8");
      const words = /^ {2}- text: (.*)$/m.exec(was)?.[1] ?? "";
      try {
        writeFileSync(
          file,
          was.replace(words, `See [the plans](/lab/projects/no-such-page/). ${words}`),
        );
        // Reloaded by hand: the site's problem page, with the panel on it; the rest of the site draws.
        await expect
          .poll(async () => (await page.request.get(`${base}${PROJECT}`)).status(), {
            timeout: 15_000,
          })
          .toBe(500);
        expect((await page.request.get(`${base}/lab/projects/`)).status()).toBe(200);
        await page.reload();
        await panel.waitFor({ timeout: 60_000 });
        await expect
          .poll(() => panel.getByRole("status").filter({ hasText: "no-such-page" }).count(), {
            timeout: 15_000,
          })
          .toBeGreaterThan(0);
        // Put right while a field of the panel's has the focus: the page comes back by itself.
        // The panel's first screen is drawn first: the page's rows, or Details again.
        const details = panel.getByRole("button", { name: /^Details/ });
        await details.or(title).first().waitFor({ timeout: 15_000 });
        if (!(await title.isVisible())) await details.click();
        await title.focus();
        writeFileSync(file, was);
        await expect
          .poll(() => page.getByRole("heading", { level: 1 }).textContent(), { timeout: 20_000 })
          .toContain("Coffee table");
      } finally {
        // Put back whatever happened, so the next case starts on a page that draws.
        writeFileSync(file, was);
      }
      await page.close();
    },
  );

  test(
    "a value the site refuses leaves the page and the panel up, saying why, after a reload too",
    {
      timeout: 120_000,
    },
    async () => {
      const page = await opened(PROJECT);
      const panel = page.getByRole("region", { name: "Site manager" });
      await toTitle(panel);
      await panel.getByRole("textbox", { name: "Title" }).waitFor();
      const faults: string[] = [];
      page.on("pageerror", (e) => faults.push(e.message));
      const write = async (value?: readonly string[]): Promise<void> => {
        const read = await page.request.get(
          `${base}/_manage/api/site/page?${new URLSearchParams({ address: PROJECT })}`,
        );
        const { stamp } = (await read.json()) as { stamp: string };
        const wrote = await page.request.put(`${base}/_manage/api/site/page`, {
          data: { address: PROJECT, stamp, edits: [{ path: ["facts", "gear"], value }] },
        });
        expect(wrote.status()).toBe(200);
      };
      await page.evaluate(MARK);
      try {
        await write(["No such saw"]);
        // An entry's screen has statuses of its own: the site's problem is one of them.
        await expect
          .poll(() => panel.getByRole("status").filter({ hasText: "No such saw" }).count(), {
            timeout: 15_000,
          })
          .toBeGreaterThan(0);
        expect(
          await panel.getByRole("status").filter({ hasText: "No such saw" }).first().textContent(),
        ).toContain(`"No such saw" isn't in Toolkit`);
        // Not reloaded onto the error page: the page and the panel are as they were.
        expect(await page.evaluate<boolean>(MARKED)).toBe(true);
        expect(await page.getByRole("heading", { level: 1 }).textContent()).toContain(
          "Coffee table",
        );
        expect(await panel.getByRole("textbox", { name: "Title" }).isVisible()).toBe(true);
        expect(await page.locator("vite-error-overlay").count()).toBe(0);
        // Reloaded by hand, the site can't draw the page: the panel is still there, saying why.
        await page.reload();
        await panel.waitFor({ timeout: 60_000 });
        expect(await page.getByRole("heading", { level: 1 }).count()).toBe(0);
        // An entry's screen has statuses of its own: the site's problem is one of them.
        await expect
          .poll(() => panel.getByRole("status").filter({ hasText: "No such saw" }).count(), {
            timeout: 15_000,
          })
          .toBeGreaterThan(0);
        expect(
          await panel.getByRole("status").filter({ hasText: "No such saw" }).first().textContent(),
        ).toContain(`"No such saw" isn't in Toolkit`);
        // Put right, the page is drawn again.
        await write(undefined);
        await expect
          .poll(() => page.getByRole("heading", { level: 1 }).textContent(), { timeout: 15_000 })
          .toContain("Coffee table");
        await expect
          .poll(() => panel.getByRole("status").filter({ hasText: "Toolkit" }).count())
          .toBe(0);
      } finally {
        // Put back whatever happened, so a later case starts on a page that draws.
        await write(undefined);
      }
      expect(faults).toEqual([]);
      await page.close();
    },
  );
});
