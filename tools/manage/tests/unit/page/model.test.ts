// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page's small shared helpers: labels, days and folder names.
import { describe, expect, test } from "vitest";
import { dayText, label, lastName } from "../../../src/page/model.ts";

describe("words and days", { tags: ["smoke"] }, () => {
  test("words have labels, days headings", () => {
    expect(label("not selected")).toBe("Not selected");
    expect(lastName("/pics/trip")).toBe("trip");
    expect(lastName("/")).toBe("/");
    expect(dayText("")).toBe("No time");
    expect(dayText("2024-12-28")).toContain("2024");
  });
});
