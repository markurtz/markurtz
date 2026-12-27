// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The site's one {name} filler: a slot takes its value, and a slot with no value stays as written
// or is left out.

import { describe, expect, test } from "vitest";
import { fillSlots } from "../../../src/lib/fill";

describe("fillSlots", { tags: ["sanity"] }, () => {
  test("fills every slot that has a value, numbers too", () => {
    expect(fillSlots("{n} of {total} in {place}", { n: 2, total: 10, place: "Egypt" })).toBe(
      "2 of 10 in Egypt",
    );
    expect(fillSlots("{a}{a}", { a: 0 })).toBe("00");
  });

  test("a slot with no value stays as written, or is left out when asked", () => {
    expect(fillSlots("Built at {value} by {who}", { value: "home" })).toBe(
      "Built at home by {who}",
    );
    expect(fillSlots("Built at {value} by {who}", { value: "home" }, true)).toBe(
      "Built at home by ",
    );
  });

  test("text with no slots, and braces that are not slots, are left alone", () => {
    expect(fillSlots("plain", {})).toBe("plain");
    expect(fillSlots("{} { n } {a-b}", { n: 1 }, true)).toBe("{} { n } {a-b}");
  });
});
