// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

import { afterEach, describe, expect, test } from "vitest";
import { FIELD_KEY } from "../../../../src/site/keys.ts";
import { HOLD_HOOK, holdReloads, takeOwed } from "../../../../src/site/panel/hold.ts";

const OWED = "__manageOwed";

const HELD_PATH = "/_manage/held.html";

/** Vite's channel in the page, with the one listener the hold adds. */
const channel = () => {
  let heard: ((payload: { path?: string }) => void) | undefined;
  return {
    hot: {
      on: (_event: "vite:beforeFullReload", h: (payload: { path?: string }) => void) => {
        heard = h;
      },
    },
    reload: () => {
      const payload: { path?: string } = { path: "*" };
      heard?.(payload);
      return payload.path;
    },
  };
};

describe("the site's reload, held", { tags: ["smoke"] }, () => {
  test("goes as the site sends it while the panel stays closed", () => {
    const { hot, reload } = channel();
    const page: Record<string, unknown> = {};
    holdReloads(undefined, page, () => true);
    holdReloads(hot, page, () => false);
    expect(reload()).toBe("*");
    expect(takeOwed(page)).toBe(false);
  });

  test("before the panel starts, is held and owed to it if the panel will open", () => {
    const { hot, reload } = channel();
    const page: Record<string, unknown> = {};
    holdReloads(hot, page, () => true);
    expect(reload()).toBe(HELD_PATH);
    expect(page[OWED]).toBe(true);
    expect(takeOwed(page)).toBe(true);
    expect(takeOwed(page)).toBe(false);
  });

  test("once the panel has started, is the panel's to hold or let go", () => {
    const { hot, reload } = channel();
    let holds = true;
    const page: Record<string, unknown> = { [HOLD_HOOK]: () => holds };
    holdReloads(hot, page, () => false);
    expect(reload()).toBe(HELD_PATH);
    holds = false;
    expect(reload()).toBe("*");
    expect(takeOwed(page)).toBe(false);
  });

  test("by default, before the panel starts, only for a field it will put back on this page", () => {
    const { hot, reload } = channel();
    const page: Record<string, unknown> = {};
    holdReloads(hot, page);
    expect(reload()).toBe("*");
    sessionStorage.setItem("manage:open", "true");
    expect(reload()).toBe("*");
    const place = {
      address: location.pathname,
      name: "Summary",
      nth: 0,
      index: 0,
      value: "",
      start: 0,
      end: 0,
      lines: true,
      scroll: 0,
    };
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ ...place, at: Date.now() }));
    expect(reload()).toBe(HELD_PATH);
    expect(takeOwed(page)).toBe(true);
  });
});

afterEach(() => {
  sessionStorage.clear();
});
