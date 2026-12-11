// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Research (pages map row 5): a hosted paper links to its file on the site, relatively.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";

const FILE = "professional/research.astro";

describe("professional/research.astro", { tags: ["sanity"] }, () => {
  test("a hosted paper links its file relatively", async () => {
    expect((await renderRoute(FILE)).body).toMatch(
      /<a href="(?:\.\.\/)+papers\/bluetooth-occupancy-dynamics-2016\.pdf">/,
    );
  });

  test("lists every paper", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll(".rail article.rc").length).toBeGreaterThan(5);
  });
});
