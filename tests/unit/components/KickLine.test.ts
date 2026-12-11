// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The one-part line on pages with no page header.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("KickLine", { tags: ["sanity"] }, () => {
  test("shows its words as plain text, not a navigation landmark, since nothing in it is a link", async () => {
    const root = await mountSample("KickLine.astro");
    expect(root.querySelector("nav")).toBeNull();
    expect(root.querySelector(".ph-trail")?.textContent?.trim()).toBe("Studio · 2024");
  });
});
