// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A step timer's arithmetic: how long it runs and how the time left reads. The timers at work,
// with the dock that shows them, are in cook.test.ts.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { readTimers } from "../../../src/scripts/cook-store";
import { clock, prepTimer, wire } from "../../../src/scripts/cook-timers";

/** How long the timer of a button with this amount runs once pressed, in milliseconds. */
const runsFor = (amount: { from: string; to?: string; unit: string }): number => {
  const b = document.createElement("button");
  b.className = "rc-timer";
  Object.assign(b.dataset, amount);
  prepTimer(b, "cake-t0", "Cake");
  document.body.replaceChildren(b);
  wire();
  localStorage.clear();
  b.click();
  return (readTimers()["cake-t0"]?.end ?? 0) - Date.now();
};

describe("timers", { tags: ["sanity"] }, () => {
  test("a timer's length comes from the end of its range, in its unit", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
      localStorage.clear();
    });
    expect(runsFor({ from: "10", unit: "minutes" })).toBe(600_000);
    expect(runsFor({ from: "1", to: "2", unit: "hours" })).toBe(7_200_000);
    expect(runsFor({ from: "30", unit: "sec" })).toBe(30_000);
  });

  test("time left reads as a clock, with hours past an hour", () => {
    expect(clock(65_000)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(clock(400)).toBe("0:01");
  });
});
