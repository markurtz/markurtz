// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The table's columns: a kept layout read back checked, moves past hidden columns, and a layout
// that holds when storage refuses it.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import {
  COLUMNS,
  FIRST_LAYOUT,
  isEditable,
  LAYOUT_KEY,
  layoutOf,
  moved,
  useLayout,
} from "../../../../../src/page/views/table/columns.ts";

describe("the layout", { tags: ["smoke"] }, () => {
  test("read back leaves out what it doesn't know and puts back what is missing", () => {
    expect(layoutOf(null)).toBe(FIRST_LAYOUT);
    expect(layoutOf("{")).toBe(FIRST_LAYOUT);
    expect(layoutOf("{}")).toEqual(FIRST_LAYOUT);
    const got = layoutOf(JSON.stringify({ order: ["alt", "nope", "alt"], hidden: ["zone", 3] }));
    expect(got.order[0]).toBe("alt");
    expect(got.order).toHaveLength(COLUMNS.length);
    expect(got.hidden).toEqual(["zone"]);
    expect(isEditable("alt")).toBe(true);
    expect(isEditable("name")).toBe(false);
  });

  test("moves stay inside the table", () => {
    expect(moved(["name", "alt"], "name", -1)).toEqual(["name", "alt"]);
    expect(moved(["name", "alt"], "alt", 1)).toEqual(["name", "alt"]);
    expect(moved(["name", "zone", "alt"], "alt", -1, ["zone"])).toEqual(["alt", "name", "zone"]);
  });

  test("holds for this launch when storage refuses it", () => {
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    } as unknown as Storage;
    const { result } = renderHook(() => useLayout(refusing));
    act(() => result.current.toggle("alt"));
    expect(result.current.shown).not.toContain("alt");
    const { result: none } = renderHook(() => useLayout(null));
    act(() => none.current.toggle("alt"));
    expect(none.current.layout.hidden).toEqual(["alt"]);
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
  });
});
