// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page's small shared helpers: status groups, labels, days, and where the arrow keys go.
import { describe, expect, test } from "vitest";
import { dayText, groupOf, label, lastName, moved } from "../../../src/page/model.ts";

describe("words and days", { tags: ["smoke"] }, () => {
  test("statuses have groups, words labels, days headings", () => {
    expect(groupOf("draft")).toBe("online");
    expect(label("not selected")).toBe("Not selected");
    expect(lastName("/pics/trip")).toBe("trip");
    expect(lastName("/")).toBe("/");
    expect(dayText("")).toBe("No time");
    expect(dayText("2024-12-28")).toContain("2024");
  });

  test("arrows move through rows, keeping the column they can", () => {
    const rows = [["a", "b", "c"], ["d", "e"], ["f"]];
    expect(moved(rows, undefined, "ArrowDown")).toBe("a");
    expect(moved([], undefined, "ArrowDown")).toBeUndefined();
    expect(moved(rows, "c", "ArrowDown")).toBe("e");
    expect(moved(rows, "e", "ArrowDown")).toBe("f");
    expect(moved(rows, "f", "ArrowDown")).toBe("f");
    expect(moved(rows, "e", "ArrowUp")).toBe("b");
    expect(moved(rows, "a", "ArrowUp")).toBe("a");
    expect(moved(rows, "c", "ArrowRight")).toBe("d");
    expect(moved(rows, "f", "ArrowRight")).toBe("f");
    expect(moved(rows, "a", "ArrowLeft")).toBe("a");
    expect(moved(rows, "d", "ArrowLeft")).toBe("c");
  });
});
