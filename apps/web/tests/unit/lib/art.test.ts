// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Which art each page's hero shows.
import { describe, expect, test } from "vitest";
import { heroArt } from "../../../src/lib/art";

describe("heroArt", { tags: ["sanity"] }, () => {
  test("a page's own art wins, then its path's, then the default", () => {
    expect(heroArt("professional/", "custom")).toBe("custom");
    expect(heroArt("professional/")).not.toBe("home");
    expect(heroArt("no/such/page/")).toBe("home");
  });
});
