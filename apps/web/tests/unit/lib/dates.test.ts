// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Dates as pages show them: a day is the one written, wherever the reader is.
import { describe, expect, test } from "vitest";
import { shortDay } from "../../../src/lib/dates";

describe("shortDay", { tags: ["sanity"] }, () => {
  test("reads a date, or a time on it, as its own calendar day", () => {
    expect(shortDay("2026-06-14")).toBe("Jun 14, 2026");
    expect(shortDay("2026-06-14T23:59:00Z")).toBe("Jun 14, 2026");
    expect(shortDay("2024-12-28T00:30:00-08:00")).toBe("Dec 28, 2024");
  });
});
