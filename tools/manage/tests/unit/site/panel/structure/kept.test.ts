// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A screen's state kept across the site's reload: by its key, and with nowhere to keep it.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  keep,
  keepFocus,
  readKept,
  useKept,
} from "../../../../../src/site/panel/structure/kept.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("a screen's kept state", { tags: ["sanity"] }, () => {
  test("drawn again under another key, it is that key's value", () => {
    keep("row:b", "second");
    const { result, rerender } = renderHook(({ k }) => useKept(k, "none"), {
      initialProps: { k: "row:a" },
    });
    act(() => result.current[1]("first"));
    expect(result.current[0]).toBe("first");
    rerender({ k: "row:b" });
    expect(result.current[0]).toBe("second");
    rerender({ k: "row:c" });
    expect(result.current[0]).toBe("none");
    rerender({ k: "row:a" });
    expect(result.current[0]).toBe("first");
  });

  test("with nowhere to keep it, the screen still holds what was set", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const { result } = renderHook(() => useKept("row:a", "none"));
    expect(() => act(() => result.current[1]("first"))).not.toThrow();
    expect(result.current[0]).toBe("first");
    expect(() => keep("row:b", 1)).not.toThrow();
    expect(() => keepFocus("Title")).not.toThrow();
    expect(readKept("row:b", 0)).toBe(0);
  });
});
