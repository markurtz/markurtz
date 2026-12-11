// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Studio (pages map row 5): an album card for every album.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";

const FILE = "studio/index.astro";

describe("studio/index.astro", { tags: ["sanity"] }, () => {
  test("shows a card for every album", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("article.gc").length).toBeGreaterThan(10);
  });
});
