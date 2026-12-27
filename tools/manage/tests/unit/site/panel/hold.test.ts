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

/** The page's globals, which the hold and the panel share. */
const page = globalThis as Record<string, unknown>;

/** Leaves a field to put back on this page, with the panel open. */
const typedHere = (): void => {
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
  sessionStorage.setItem("manage:open", "true");
  sessionStorage.setItem(FIELD_KEY, JSON.stringify({ ...place, at: Date.now() }));
};

describe("the site's reload, held", { tags: ["smoke"] }, () => {
  test("goes as the site sends it while the panel stays closed, or has no field to put back", () => {
    const { hot, reload } = channel();
    // A page with no channel (a build) has nothing to hold.
    holdReloads(undefined);
    holdReloads(hot);
    expect(reload()).toBe("*");
    expect(takeOwed()).toBe(false);
    sessionStorage.setItem("manage:open", "true");
    expect(reload()).toBe("*");
  });

  test("before the panel starts, is held and owed to it if a field on this page is put back", () => {
    const { hot, reload } = channel();
    typedHere();
    holdReloads(hot);
    expect(reload()).toBe(HELD_PATH);
    expect(page[OWED]).toBe(true);
    expect(takeOwed()).toBe(true);
    expect(takeOwed()).toBe(false);
  });

  test("once the panel has started, is the panel's to hold or let go", () => {
    const { hot, reload } = channel();
    let holds = true;
    page[HOLD_HOOK] = () => holds;
    typedHere();
    holdReloads(hot);
    expect(reload()).toBe(HELD_PATH);
    holds = false;
    expect(reload()).toBe("*");
    expect(takeOwed()).toBe(false);
  });
});

afterEach(() => {
  sessionStorage.clear();
  delete page[HOLD_HOOK];
  delete page[OWED];
});
