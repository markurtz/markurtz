// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One of the site's own pages' prose, and a clear error for a page that isn't one.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";
import Prose from "../../../src/components/Prose.astro";

describe("Prose", { tags: ["sanity"] }, () => {
  test("renders the page's Markdown", async () => {
    const body = await mountSample("Prose.astro");
    expect(body.querySelector("p")).not.toBeNull();
  });

  test("a page that isn't one of the site's own says so", async () => {
    await expect(renderComponent(Prose, { page: "nowhere" })).rejects.toThrow(
      `"nowhere" is none of the site's own pages`,
    );
  });
});
