// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A view's own keys: they wait while typing (but for the few taken anyway) and while a dialog is open.
import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { aimedElsewhere, isArrow, useViewKeys } from "../../../../src/page/select/keys.ts";
import { useHoldKeys } from "../../../../src/page/shell/keys.ts";

afterEach(cleanup);

/** An element on the page, with a role when given. */
const add = <K extends keyof HTMLElementTagNameMap>(tag: K, role?: string) => {
  const el = document.body.appendChild(document.createElement(tag));
  if (role) el.setAttribute("role", role);
  return el;
};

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
    const overlay = renderHook(() => useHoldKeys());
    globalThis.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    overlay.unmount();
    const before = new KeyboardEvent("keydown", { key: "x", cancelable: true });
    before.preventDefault();
    globalThis.dispatchEvent(before);
    expect(heard.mock.calls.map(([e]) => e.key)).toEqual(["x", "q", "PageDown"]);
    unmount();
    globalThis.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    expect(heard).toHaveBeenCalledTimes(3);
    field.remove();
  });

  test("a control keeps only the keys it uses; a tile's and the page's are the view's", () => {
    const heard = vi.fn<(e: KeyboardEvent) => boolean>(() => true);
    const { unmount } = renderHook(() => useViewKeys(heard));
    const sync = add("button");
    const tab = add("button", "tab");
    const tile = add("button");
    tile.className = "tile";
    const plain = add("div");
    // A button keeps Enter and Space; arrows on it are the view's.
    fireEvent.keyDown(sync, { key: "Enter" });
    fireEvent.keyDown(sync, { key: " " });
    fireEvent.keyDown(sync, { key: "ArrowRight" });
    // A tab keeps its arrows too; Page Down on it is the view's.
    fireEvent.keyDown(tab, { key: "ArrowLeft" });
    fireEvent.keyDown(tab, { key: "PageDown" });
    // A tile leaves every key to the view, as does anything that isn't a control.
    fireEvent.keyDown(tile, { key: "Enter" });
    fireEvent.keyDown(plain, { key: " " });
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(heard.mock.calls.map(([e]) => [(e.target as HTMLElement).tagName, e.key])).toEqual([
      ["BUTTON", "ArrowRight"],
      ["BUTTON", "PageDown"],
      ["BUTTON", "Enter"],
      ["DIV", " "],
      ["BODY", "ArrowLeft"],
    ]);
    expect(aimedElsewhere(new KeyboardEvent("keydown"))).toBe(false);
    unmount();
    for (const el of [sync, tab, tile, plain]) el.remove();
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
