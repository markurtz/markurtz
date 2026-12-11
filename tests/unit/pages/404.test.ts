// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The 404 page (pages map row 11): its art for the runtime, no art scripts of its own, and a base
// address so its relative links work at any depth.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "404.astro";

describe("404.astro", { tags: ["sanity"] }, () => {
  test("names its art, loads no art script itself, and has a base element", async () => {
    const { head, body } = await renderRoute(FILE);
    expect(body).toContain('data-page-art="404"');
    expect(head).not.toMatch(/art-(field2|page|motion)/);
    expect(head).toMatch(/<base href="[^"]+">/);
  });
});
