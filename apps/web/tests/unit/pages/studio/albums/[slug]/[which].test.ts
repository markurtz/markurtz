// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo or film page: a photo page previews its own photo, and a film page
// exists only once its film is uploaded.
import { describe, expect, test } from "vitest";
import { hasRoute, renderRoute } from "../../../../../helpers/pages";

const FILE = "studio/albums/[slug]/[which].astro";

describe("studio/albums/[slug]/[which].astro", { tags: ["sanity"] }, () => {
  test("a photo page previews its own photo", async () => {
    const { head } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(head).toMatch(/og:image" content="[^"]+\/media\/og\/[a-z0-9-]+\.jpg"/);
  });

  test("a photo page says when it was taken, under its place", async () => {
    const { html } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(html).toMatch(/class="muted item-meta item-details"[^]*?Dec 28, 2024/);
  });

  test("a film still to come has no page, so nothing points at a missing MP4", async () => {
    expect(await hasRoute(FILE, { slug: "antarctica", which: "film" })).toBe(false);
  });
});
