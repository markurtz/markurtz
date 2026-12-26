// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dev server (mise run serve) styles its pages. Vite serves styles there as inline style
// elements, which the built pages' CSP would block, so a page from the dev server has no CSP
// (src/lib/config.ts DEV_SERVER). The other browser tests read the built site.
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PORT, devServer, expect, test } from "../helpers/e2e";

/** A project page whose words a test may break for a while. */
const PAGE = new URL("../../src/content/lab/projects/coffee-table/page.yaml", import.meta.url);

/**
 * The page's own words, kept outside the repository while the test has them broken (Playwright
 * empties its own results folder as it starts): a run stopped before it could put them back (a
 * kill, say) leaves them here, and the next run puts them back before anything else. The name
 * holds this checkout's own path, so a copy kept from one checkout never lands in another.
 */
const KEPT = join(
  tmpdir(),
  `markurtz-dev-server-${createHash("sha256").update(fileURLToPath(PAGE)).digest("hex").slice(0, 16)}.page.yaml`,
);

/** Puts back the words a stopped run left broken, if one did. */
const putBack = async (): Promise<void> => {
  const kept = await readFile(KEPT, "utf8").catch(() => undefined);
  if (kept === undefined) return;
  await writeFile(PAGE, kept);
  await rm(KEPT);
};

// Until the server starts there is nothing to stop.
const nothing = (): void => undefined;

test.describe("the dev server", { tag: ["@sanity"] }, () => {
  // It's the same server for every browser, so one browser checks it, and only this file starts it.
  test.skip(({ browserName }) => browserName !== "chromium", "one browser is enough");
  test.describe.configure({ timeout: 120_000 });
  let stop = nothing;
  test.beforeAll(async () => {
    stop = await devServer();
  });
  test.afterAll(async () => {
    stop();
    await putBack();
  });

  test("a page is styled, with no CSP to block Vite's inline styles", async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
    });
    await page.goto(`http://127.0.0.1:${DEV_PORT}/about/`);
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(0);
    // The site's stylesheet hides the skip link until it has focus; unstyled, it sits in the flow.
    await expect.poll(() => page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
    const skip = await page.locator(".skip-link").evaluate((el) => getComputedStyle(el).position);
    expect(skip).not.toBe("static");
    expect(blocked).toEqual([]);
  });

  test("a link to no page costs only the page whose words hold it, until it's fixed", async ({
    request,
  }) => {
    const at = (path: string) => request.get(`http://127.0.0.1:${DEV_PORT}${path}`);
    await putBack();
    const written = await readFile(PAGE, "utf8");
    const broken = written.replace(
      "  - text: ",
      "  - text: See [the plans](/lab/projects/no-such-page/). ",
    );
    // A page with no such line would leave the wait below to run out with nothing said.
    expect(broken).not.toBe(written);
    await writeFile(KEPT, written);
    try {
      await writeFile(PAGE, broken);
      await expect
        .poll(async () => (await at("/lab/projects/coffee-table/")).status(), { timeout: 30_000 })
        .toBe(500);
      const problem = await (await at("/lab/projects/coffee-table/")).text();
      expect(problem).toMatch(/<pre>[^<]*\/lab\/projects\/no-such-page\/ goes to no page/);
      // Drawn through the dev server, as any page is, so its scripts load there too.
      expect(problem).toContain("/@vite/client");
      const others = ["/", "/lab/projects/", "/lab/projects/pet-shelf/", "/about/"];
      const answers = await Promise.all(others.map(async (path) => (await at(path)).status()));
      expect(answers).toEqual(others.map(() => 200));
    } finally {
      await putBack();
    }
    await expect
      .poll(async () => (await at("/lab/projects/coffee-table/")).status(), { timeout: 30_000 })
      .toBe(200);
  });
});
