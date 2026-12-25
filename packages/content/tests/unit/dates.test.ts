// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { LOCAL_TIME, realDay, siteOrder, wallTime } from "../../src/dates.ts";

describe("siteOrder", { tags: ["sanity"] }, () => {
  test("pinned first, then newest, then the later end, the higher priority and the title", () => {
    const list = [
      { id: "old", date: 2001 },
      { id: "pinned-old", date: 1999, pin: true },
      { id: "new", date: 2030 },
      { id: "ended", date: 2020, until: 2022 },
      { id: "going", date: 2020 },
      { id: "b", date: 2010, priority: 1, title: "B" },
      { id: "a", date: 2010, priority: 1, title: "A" },
      { id: "high", date: 2010, priority: 3, title: "Z" },
      { id: "day", date: new Date("2001-06-02") },
    ];
    expect(list.toSorted(siteOrder).map((e) => e.id)).toEqual([
      "pinned-old",
      "new",
      "going",
      "ended",
      "high",
      "a",
      "b",
      "day",
      "old",
    ]);
  });
});

describe("siteOrder with what is missing", { tags: ["sanity"] }, () => {
  test("an entry with no date follows the dated ones, and one with no title orders by its id", () => {
    const list = [{ id: "b" }, { id: "dated", date: 2001 }, { id: "a" }, { title: "Aa" }];
    expect(list.toSorted(siteOrder).map((e) => e.id ?? e.title)).toEqual(["dated", "a", "Aa", "b"]);
  });

  test("a Date that holds no time orders as no date, without throwing", () => {
    const list = [
      { id: "bad", date: new Date("nope") },
      { id: "dated", date: 2001 },
    ];
    expect(list.toSorted(siteOrder).map((e) => e.id)).toEqual(["dated", "bad"]);
  });
});

describe("realDay", { tags: ["smoke"] }, () => {
  test("a day is real when its year, month and day are all the calendar's", () => {
    expect(["2024-02-29", "2023-12-31", "0050-01-01", "2019", "2017-06"].map(realDay)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    // A month past December rolls into the next year with the same day number.
    expect(["2023-02-29", "2024-13-15", "2024-00-10", "2024-04-31"].map(realDay)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(realDay("2024-13-15T10:00")).toBe(false);
  });
});

describe("local times", { tags: ["smoke"] }, () => {
  test("a local time's month, day, hour, minute and second are each in range", () => {
    for (const ok of ["2024-12-28T09:25", "2024-12-28T23:59:59", "2024-01-01T00:00"])
      expect([ok, LOCAL_TIME.test(ok)]).toEqual([ok, true]);
    for (const bad of [
      "2024-13-15T10:00",
      "2024-12-32T10:00",
      "2024-12-28T24:00",
      "2024-12-28T10:60",
      "2024-12-28T10:00:60",
      "2024-13-15T99:99:99",
    ])
      expect([bad, LOCAL_TIME.test(bad)]).toEqual([bad, false]);
  });

  test("a wall time is to the second, its offset dropped", () => {
    expect(wallTime("2024-12-28T09:25")).toBe("2024-12-28T09:25:00");
    expect(wallTime("2024-12-28T09:25:01-03:00")).toBe("2024-12-28T09:25:01");
  });
});
