// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A home row: one card per key, in order.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("HomeRow", { tags: ["sanity"] }, () => {
  test("lists a card for each key", async () => {
    const row = (await mountSample("HomeRow.astro")).querySelector("ul.hm-row") as HTMLElement;
    expect(row.querySelectorAll(":scope > li > .hm-c")).toHaveLength(3);
  });
});
