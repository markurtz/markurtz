// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Dates as pages show them: a day is the one written, wherever the reader is.
import { describe, expect, test } from "vitest";
import { shortDay, spanText } from "../../../src/lib/dates";

describe("shortDay", { tags: ["sanity"] }, () => {
  test("reads a date, or a time on it, as its own calendar day", () => {
    expect(shortDay("2026-06-14")).toBe("Jun 14, 2026");
    expect(shortDay("2026-06-14T23:59:00Z")).toBe("Jun 14, 2026");
    expect(shortDay("2024-12-28T00:30:00-08:00")).toBe("Dec 28, 2024");
  });
});

describe("spanText", { tags: ["sanity"] }, () => {
  test("a year, month or day alone is written out", () => {
    expect([spanText("2019"), spanText("2017-06"), spanText("2018-05-04")]).toEqual([
      "2019",
      "June 2017",
      "May 4, 2018",
    ]);
    expect(spanText("2018-05-04", "2018-05-04")).toBe("May 4, 2018");
  });

  test("a span says what its ends share once", () => {
    expect(spanText("2024-12-20", "2024-12-22")).toBe("Dec 20–22, 2024");
    expect(spanText("2026-08-31", "2026-09-07")).toBe("Aug 31–Sep 7, 2026");
    expect(spanText("2024-12-23", "2025-01-03")).toBe("Dec 23, 2024–Jan 3, 2025");
    expect(spanText("2024-06", "2024-06")).toBe("June 2024");
    expect(spanText("2024-06", "2024-08")).toBe("Jun–Aug 2024");
    expect(spanText("2024-06-01", "2024-08")).toBe("Jun–Aug 2024");
    expect(spanText("2019", "2021")).toBe("2019–2021");
    expect(spanText("2024", "2024-03")).toBe("2024–Mar 2024");
  });
});
