// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The overlays: an empty state, and toasts that keep the last few and go by themselves.
import { act, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Empty } from "../../../../src/page/shared/Empty.tsx";
import { TOAST_MS, useToasts } from "../../../../src/page/shared/Overlays.tsx";
import { show, tidyPage } from "../../../helpers/page.ts";

afterEach(() => {
  vi.useRealTimers();
  tidyPage();
});

describe("overlays", { tags: ["smoke"] }, () => {
  test("an empty state may say only what", () => {
    show(createElement(Empty, { title: "Nothing here." }));
    expect(screen.getByText("Nothing here.").nextElementSibling).toBeNull();
  });

  test("toasts keep the last three, and each goes in time", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts());
    act(() => {
      for (const text of ["one", "two", "three", "four"]) result.current.push({ text });
    });
    expect(result.current.toasts.map((t) => t.text)).toEqual(["two", "three", "four"]);
    act(() => vi.advanceTimersByTime(TOAST_MS));
    expect(result.current.toasts).toEqual([]);
  });
});
