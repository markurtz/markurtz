// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every page in the built sitemap, in light and dark: it answers 200,
// has one h1 and the footer's Accessibility link, and shows no axe violation, console error or
// CSP violation. Home is the smoke test; the rest run on every pull request.
import { axeViolations, expect, pageTable, sitemapPages, test, watchCsp } from "../helpers/e2e";

// Each page stands alone, so the file's tests share out over every worker.
test.describe.configure({ mode: "parallel" });

test(
  "the sitemap lists Lab's projects and recipes, and no old Workshop page",
  { tag: "@sanity" },
  () => {
    const pages = sitemapPages();
    expect(pages).toEqual(expect.arrayContaining(["lab/projects/", "lab/recipes/"]));
    expect(pages.filter((p) => p.startsWith("workshop/"))).toEqual([]);
    // Experiments stays out of search until it has one; journeys.spec.ts checks it instead.
    expect(pages).not.toContain("lab/experiments/");
  },
);

for (const [path, theme] of pageTable()) {
  test(
    `/${path} in ${theme}: no accessibility, console or CSP problem`,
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
