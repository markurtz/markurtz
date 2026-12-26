// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The 404 page: its art for the runtime, no art scripts of its own, and links
// from the site's root, so they work at any depth with no base element, which would send the skip
// link to the home page.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "404.astro";

describe("404.astro", { tags: ["sanity"] }, () => {
  test("names its art and loads no art script itself", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(body).toContain('data-page-art="404"');
    expect(head).not.toMatch(/art-(field2|page|motion)/);
  });

  test("has no base element; its skip link stays on the page and its links start at the root", async () => {
    const { head, body } = await renderRoute(FILE);
    const base = import.meta.env.BASE_URL;
    expect(head).not.toMatch(/<base\b/);
    expect(body).toContain('class="skip-link" href="#main"');
    const hrefs = [...`${head}${body}`.matchAll(/\shref="([^"]*)"/g)].map((m) => m[1] as string);
    const local = hrefs.filter((h) => !/^(https?:|#|mailto:)/.test(h));
    expect(local.length).toBeGreaterThan(5);
    expect(local.filter((h) => !h.startsWith(base))).toEqual([]);
  });

  test("its search box waits for the script that runs the search, and goes to no other page", async () => {
    const { doc } = await renderRoute(FILE);
    const box = doc.querySelector("form[data-search-from]") as HTMLFormElement;
    expect(box.hidden).toBe(true);
    expect(box.hasAttribute("action")).toBe(false);
    expect(box.querySelector('input[name="q"]')).not.toBeNull();
  });
});
