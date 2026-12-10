// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The expired-link page: kept out of search, with no canonical.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../support/pages";

const FILE = "link-expired.astro";

describe("link-expired.astro", { tags: ["sanity"] }, () => {
  test("is noindex with no canonical, and draws its art", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(head).not.toContain('rel="canonical"');
    expect(body).toContain('data-page-art="link-expired"');
  });
});
