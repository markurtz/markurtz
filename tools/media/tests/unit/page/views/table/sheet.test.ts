// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The table as a sheet: CSV and YAML out and back in, quoted fields and all.
import { describe, expect, test } from "vitest";
import { kindOf, readSheet, toCsv, toYaml } from "../../../../../src/page/views/table/sheet.ts";

describe("a sheet", { tags: ["smoke"] }, () => {
  test("goes out as CSV and comes back, quotes, commas and line breaks kept", () => {
    const rows = [
      { name: "a.jpg", alt: 'A "big" seal, asleep' },
      { name: "b.jpg", alt: "two\nlines" },
      { name: " c.jpg" },
    ];
    const csv = toCsv(["name", "alt"], rows);
    expect(csv.split("\r\n")[0]).toBe("name,alt");
    expect(readSheet(csv, "csv")).toEqual([...rows.slice(0, 2), { name: " c.jpg", alt: "" }]);
    expect(readSheet("name,alt\r\nx.jpg,1\nlast,", "csv")).toEqual([
      { name: "x.jpg", alt: "1" },
      { name: "last", alt: "" },
    ]);
    expect(readSheet("name,alt\nshort", "csv")).toEqual([{ name: "short", alt: "" }]);
    expect(() => readSheet("\n\n", "csv")).toThrow("the sheet is empty");
  });

  test("goes out as YAML and comes back, lists as tags", () => {
    const yaml = toYaml(["name", "who"], [{ name: "a.jpg", who: "Ana; Bo" }, { name: "b.jpg" }]);
    expect(readSheet(yaml, "yaml")).toEqual([
      { name: "a.jpg", who: "Ana; Bo" },
      { name: "b.jpg", who: "" },
    ]);
    expect(
      readSheet("- name: a.jpg\n  who: [Ana, Bo]\n  rating: 4\n  alt: null\n", "yaml"),
    ).toEqual([{ name: "a.jpg", who: "Ana; Bo", rating: "4", alt: "" }]);
    expect(() => readSheet("- 3\n", "yaml")).toThrow("isn't a list of rows");
    expect(kindOf("a.CSV")).toBe("csv");
    expect(kindOf("a.yml")).toBe("yaml");
    expect(kindOf("a.yaml")).toBe("yaml");
    expect(kindOf("a.txt")).toBeUndefined();
  });
});
