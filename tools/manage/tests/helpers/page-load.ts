// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { vi } from "vitest";

/** What the modules of the page before listen for, taken away as a browser does with its page. */
let left: (() => void)[] = [];

/**
 * Loads the panel's code as a page load does: every module of it afresh, with nothing the page
 * before kept in memory, and none of that page's listeners. What it stored in the browser stays.
 *
 * @param load Imports what the test uses. All of it comes from here, so its parts share one state.
 */
export const pageLoad = async <T>(load: () => Promise<T>): Promise<T> => {
  for (const leave of left) leave();
  left = [];
  vi.resetModules();
  const spies = [document, globalThis].map((target) => {
    const add = target.addEventListener.bind(target);
    return vi
      .spyOn(target, "addEventListener")
      .mockImplementation((type: string, heard: EventListenerOrEventListenerObject) => {
        left.push(() => target.removeEventListener(type, heard));
        add(type, heard);
      });
  });
  try {
    return await load();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
};
