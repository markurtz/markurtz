// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client's gallery: the client portal page, kept out of search and the site map.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";

const FILE = "studio/clients/index.astro";

describe("studio/clients/index.astro", { tags: ["sanity"] }, () => {
  test("is noindex with no canonical, and holds the client portal", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(head).not.toContain('rel="canonical"');
    expect(body).toContain('data-portal="client"');
    // Its note links to the terms the photos carry.
    expect(body).toMatch(/personal use \(<a href="[^"]*studio\/clients\/terms\/">terms<\/a>\)/);
  });
});
