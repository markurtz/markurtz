// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A photo or film page (pages map row 8): a photo page previews its own photo, and a film page
// exists only once its film is uploaded.
import { describe, expect, test } from "vitest";
import { hasRoute, renderRoute } from "../../../../support/pages";

const FILE = "studio/[slug]/[which].astro";

describe("studio/[slug]/[which].astro", { tags: ["sanity"] }, () => {
  test("a photo page previews its own photo", async () => {
    const { head } = await renderRoute(FILE, { slug: "antarctica", which: "1" });
    expect(head).toMatch(/og:image" content="[^"]+\/media\/og\/[a-z0-9-]+\.jpg"/);
  });

  test("a film still to come has no page, so nothing points at a missing MP4", async () => {
    expect(await hasRoute(FILE, { slug: "antarctica", which: "film" })).toBe(false);
  });
});
