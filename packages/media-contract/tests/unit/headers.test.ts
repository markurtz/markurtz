// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The headers the site's files and the client Worker's answers send alike.
import { describe, expect, test } from "vitest";
import { HSTS } from "../../src/headers.ts";

describe("HSTS", { tags: ["smoke"] }, () => {
  test("is a year, subdomains included, and not preloaded", () => {
    const parts = HSTS.split("; ");
    expect(parts).toEqual(["max-age=31536000", "includeSubDomains"]);
    expect(Number(parts[0]?.split("=")[1])).toBe(365 * 24 * 60 * 60);
  });
});
