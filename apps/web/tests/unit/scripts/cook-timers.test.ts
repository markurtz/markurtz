// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A step timer's arithmetic: how long it runs and how the time left reads. The timers at work,
// with the dock that shows them, are in cook.test.ts.
import { describe, expect, test } from "vitest";
import { clock, timerMs } from "../../../src/scripts/cook-timers";

describe("timers", { tags: ["sanity"] }, () => {
  test("a timer's length comes from the end of its range, in its unit", () => {
    expect(timerMs({ from: 10, unit: "minutes" })).toBe(600_000);
    expect(timerMs({ from: 1, to: 2, unit: "hours" })).toBe(7_200_000);
    expect(timerMs({ from: 30, unit: "sec" })).toBe(30_000);
  });

  test("time left reads as a clock, with hours past an hour", () => {
    expect(clock(65_000)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(clock(400)).toBe("0:01");
  });
});
