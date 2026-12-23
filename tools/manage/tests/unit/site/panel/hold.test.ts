// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import {
  HELD_PATH,
  HOLD_HOOK,
  holdReloads,
  OWED,
  takeOwed,
} from "../../../../src/site/panel/hold.ts";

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
});
