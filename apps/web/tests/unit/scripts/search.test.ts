// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which keys open the search. What the dialog then does is in search-dialog.test.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { initSearch } from "../../../src/scripts/search";
import { pressKey } from "../../helpers/stand-ins";

/** Whether a key press on a page with the search asks for the dialog. */
const opens = (key: string, mods: KeyboardEventInit = {}): boolean => {
  document.body.innerHTML = `<button data-search-open hidden></button><dialog data-search-dialog></dialog>`;
  const load = vi.fn<() => Promise<{ initDialog: () => undefined }>>(async () => ({
    initDialog: () => undefined,
  }));
  initSearch(load);
  const { defaultPrevented } = pressKey(window, key, mods);
  // The browser's own shortcut on the same keys gives way only when the dialog opens.
  expect(load).toHaveBeenCalledTimes(defaultPrevented ? 1 : 0);
  return defaultPrevented;
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the search shortcut", { tags: ["sanity"] }, () => {
  test.each([
    ["Ctrl K", "k", { ctrlKey: true }],
    ["Cmd K", "k", { metaKey: true }],
    ["Ctrl K with Caps Lock", "K", { ctrlKey: true }],
  ])("%s opens search", (_, key, mods) => {
    expect(opens(key, mods)).toBe(true);
  });

  test.each([
    ["a bare k", "k", {}],
    ["a slash", "/", {}],
    ["Ctrl Shift K", "K", { ctrlKey: true, shiftKey: true }],
    ["Ctrl Alt K", "k", { ctrlKey: true, altKey: true }],
    ["Ctrl J", "j", { ctrlKey: true }],
  ])("%s does not", (_, key, mods) => {
    expect(opens(key, mods)).toBe(false);
  });
});
