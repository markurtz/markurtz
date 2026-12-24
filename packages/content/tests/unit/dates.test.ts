// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { siteOrder } from "../../src/dates.ts";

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
