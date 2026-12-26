// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The one HTML escaper: every character that could end text or an attribute early, and nothing
// for a missing value.
import { describe, expect, test } from "vitest";
import { esc } from "../../../src/lib/escape";

describe("esc", { tags: ["smoke"] }, () => {
  test("escapes the five HTML characters and leaves the rest", () => {
    expect(esc(`<a href="x">Tom & Jerry's</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;",
    );
    expect(esc("plain")).toBe("plain");
  });

  test("a missing value is empty, and a number is its text", () => {
    expect([esc(undefined), esc(null), esc(3)]).toEqual(["", "", "3"]);
  });
});
