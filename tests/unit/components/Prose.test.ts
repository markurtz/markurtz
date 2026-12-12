// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A page's prose from src/content/pages/<lang>/, and a clear error for a page with none.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";
import Prose from "../../../src/components/Prose.astro";

describe("Prose", { tags: ["sanity"] }, () => {
  test("renders the page's Markdown", async () => {
    const body = await mountSample("Prose.astro");
    expect(body.querySelector("p")).not.toBeNull();
  });

  test("a page with no file says which file is missing", async () => {
    await expect(renderComponent(Prose, { page: "nowhere" })).rejects.toThrow(
      "src/content/pages/en/nowhere.md",
    );
  });
});
