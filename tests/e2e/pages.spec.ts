// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every page in the built sitemap, in light and dark (browser map rows 1 and 2): it answers 200,
// has one h1 and the footer's Accessibility link, and shows no axe violation, console error or
// CSP violation. Home is the smoke test; the rest run on every pull request.
import { axeViolations, expect, pageTable, test, watchCsp } from "../helpers/e2e";

for (const [path, theme] of pageTable()) {
  test(
    `/${path} in ${theme}: no accessibility, console or CSP problem (test-pass N-092, site-source N-090, 0.1.0 N-066)`,
    { tag: path === "" ? "@smoke" : "@sanity" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      const csp = await watchCsp(page);
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      const response = await page.goto(`./${path}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(
        page
          .getByRole("navigation", { name: "Footer" })
          .getByRole("link", { name: "Accessibility" }),
      ).toHaveCount(1);
      expect(await axeViolations(page)).toEqual([]);
      expect(errors).toEqual([]);
      expect(await csp()).toEqual([]);
    },
  );
}
