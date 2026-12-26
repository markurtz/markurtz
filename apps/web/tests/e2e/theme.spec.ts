// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The theme script in every page's head (THEME_SCRIPT in src/lib/layout.ts), run by the browser
// under the page's CSP: for each stored setting and each system preference, the page starts in the
// right theme before its own scripts run, and blocked storage leaves the system preference in
// charge.
import { expect, test, watchCsp } from "../helpers/e2e";

/** Where the theme button keeps its choice (src/scripts/theme.ts). */
const KEY = "theme";

/** How light a CSS color is, from 0 (black) to 1 (white), by its average channel. */
const lightness = (color: string): number => {
  const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return (r + g + b) / 3 / 255;
};

/** Below this a background reads as dark, above it as light. */
const MIDDLE = 0.5;

/** Each stored value, and the theme it sets on the root (nothing means the system decides). */
const STORED: [string | null, string | null][] = [
  [null, null],
  ["system", null],
  ["light", "light"],
  ["dark", "dark"],
  ["sepia", null],
];

test.describe("the theme script", { tag: "@sanity" }, () => {
  for (const [stored, set] of STORED)
    for (const system of ["light", "dark"] as const)
      test(`stored ${stored ?? "nothing"} with a ${system} system starts ${set ?? system}`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: system });
        const csp = await watchCsp(page);
        await page.addInitScript(
          ({ key, value }) => {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
            // What the head script left on the root, before any module script runs.
            document.addEventListener("readystatechange", () => {
              if (document.readyState === "interactive")
                (window as unknown as { early: string | null }).early =
                  document.documentElement.getAttribute("data-theme");
            });
          },
          { key: KEY, value: stored },
        );
        await page.goto("./about/");
        expect(await page.evaluate(() => (window as unknown as { early: unknown }).early)).toBe(
          set,
        );
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const dark = (set ?? system) === "dark";
        expect(lightness(bg) < MIDDLE).toBe(dark);
        expect(await csp()).toEqual([]);
      });

  test("with storage blocked, the page follows the system and shows no error", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    });
    await page.goto("./about/");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightness(bg)).toBeLessThan(MIDDLE);
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const)
    test(`with motion ${reducedMotion}, the page-top still ${reducedMotion === "reduce" ? "shows" : "waits for the drawing"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      // Hold the art runtime so it never arrives: the still is then what the head script and CSS
      // leave. A runtime that fails to load shows the still, so aborting it would race the check.
      let held = 0;
      const gate = { open: (): void => undefined };
      const opened = new Promise<void>((done) => {
        gate.open = done;
      });
      await page.route(/\/_astro\/art-[^/]*\.js/, async (route) => {
        held += 1;
        await opened;
        await route.abort();
      });
      try {
        await page.goto("./about/");
        const still = page.locator(".ph-art > img");
        // With motion on the runtime is asked for, which shows that the hold above still names it.
        if (reducedMotion === "no-preference") await expect.poll(() => held).toBeGreaterThan(0);
        await expect(still).toBeAttached();
        await expect(page.locator(".ph-art > svg")).toHaveCount(0);
        await expect(still).toHaveCSS(
          "visibility",
          reducedMotion === "reduce" ? "visible" : "hidden",
        );
      } finally {
        gate.open();
        await page.unrouteAll({ behavior: "ignoreErrors" });
      }
    });
});
