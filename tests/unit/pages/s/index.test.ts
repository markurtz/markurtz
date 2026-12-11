// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The page a share link opens, kept out of search and the site map.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";

const FILE = "s/index.astro";

describe("s/index.astro", { tags: ["sanity"] }, () => {
  test("is noindex with no canonical, and holds the share portal", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(head).not.toContain('rel="canonical"');
    expect(body).toContain('data-portal="share"');
  });
});
