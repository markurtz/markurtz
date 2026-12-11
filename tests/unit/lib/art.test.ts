// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Which art each page's hero shows.
import { describe, expect, test } from "vitest";
import { ART_KEYS, DEFAULT_ART, heroArt } from "../../../src/lib/art";

describe("heroArt", { tags: ["sanity"] }, () => {
  test("a page's own art wins, then its path's, then the default", () => {
    expect(heroArt("professional/", "custom")).toBe("custom");
    expect(ART_KEYS.has(heroArt("professional/"))).toBe(true);
    expect(heroArt("no/such/page/")).toBe(DEFAULT_ART);
  });
});
