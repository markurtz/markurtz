// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A view's own keys: they wait while typing (but for the few taken anyway) and while a dialog is open.
import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { isArrow, useViewKeys } from "../../../../src/page/select/keys.ts";

afterEach(cleanup);

describe("a view's keys", { tags: ["sanity"] }, () => {
  test("used keys stop the browser's; typing, a dialog and a key used before wait", () => {
    const heard = vi.fn<(e: KeyboardEvent) => boolean>((e) => e.key !== "q");
    const { unmount } = renderHook(() => useViewKeys(heard, ["PageDown"]));
    const used = new KeyboardEvent("keydown", { key: "x", cancelable: true });
    globalThis.dispatchEvent(used);
    expect(used.defaultPrevented).toBe(true);
    const unused = new KeyboardEvent("keydown", { key: "q", cancelable: true });
    globalThis.dispatchEvent(unused);
    expect(unused.defaultPrevented).toBe(false);
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "x" });
    fireEvent.keyDown(field, { key: "PageDown" });
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.open = true;
    globalThis.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    dialog.remove();
    const before = new KeyboardEvent("keydown", { key: "x", cancelable: true });
    before.preventDefault();
    globalThis.dispatchEvent(before);
    expect(heard.mock.calls.map(([e]) => e.key)).toEqual(["x", "q", "PageDown"]);
    unmount();
    globalThis.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    expect(heard).toHaveBeenCalledTimes(3);
    field.remove();
  });

  test("the four arrows", () => {
    expect(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].map(isArrow)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});
