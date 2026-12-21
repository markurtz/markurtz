// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client photo terms: what a client may and may not do, each under its heading.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";

const FILE = "studio/clients/terms.astro";

describe("studio/clients/terms.astro", { tags: ["sanity"] }, () => {
  test("sets out the terms under their headings", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("h1")?.textContent).toContain("Photo terms");
    expect([...doc.querySelectorAll("main h2")].map((h) => h.textContent?.trim())).toEqual([
      "You can",
      "Please don't",
      "The fine print",
      "Something else in mind?",
    ]);
  });
});
