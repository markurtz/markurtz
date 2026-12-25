// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Days and clock times: the patterns hold each part to its range, and a day is one the calendar has.
import { describe, expect, test } from "vitest";
import { HM, realDay, SS, YMD } from "../../src/time";

const whole = (source: string): RegExp => new RegExp(`^${source}$`);

describe("days and clock times", { tags: ["sanity"] }, () => {
  test("a day's pattern takes months 01 to 12 and days 01 to 31", () => {
    expect(["2024-01-01", "2024-12-31", "0050-06-15"].filter((d) => !whole(YMD).test(d))).toEqual(
      [],
    );
    expect(
      ["2024-00-10", "2024-13-10", "2024-06-00", "2024-06-32", "24-06-10", "2024-6-1"].filter((d) =>
        whole(YMD).test(d),
      ),
    ).toEqual([]);
  });

  test("a clock time's pattern takes hours 00 to 23, and minutes and seconds 00 to 59", () => {
    expect(["00:00", "09:30", "23:59"].filter((t) => !whole(HM).test(t))).toEqual([]);
    expect(["24:00", "12:60", "9:30", "12:5"].filter((t) => whole(HM).test(t))).toEqual([]);
    expect(["00", "59"].filter((s) => !whole(SS).test(s))).toEqual([]);
    expect(["60", "5"].filter((s) => whole(SS).test(s))).toEqual([]);
  });

  test("a real day is one the calendar has, in its own year", () => {
    expect(realDay("2024-02-29")).toBe(true);
    expect(realDay("2023-02-29")).toBe(false);
    expect(realDay("2023-02-30T10:00:00")).toBe(false);
    expect(realDay("2024-04-31")).toBe(false);
    expect(realDay("2024-12-31T23:59:59-03:00")).toBe(true);
    // A year below 100 is itself, not one of the 1900s: 0096 is a leap year, 1900 is not.
    expect(realDay("0096-02-29")).toBe(true);
    expect(realDay("1900-02-29")).toBe(false);
  });

  test("a year or a month alone always is", () => {
    expect(realDay("2024")).toBe(true);
    expect(realDay("2024-02")).toBe(true);
  });
});
