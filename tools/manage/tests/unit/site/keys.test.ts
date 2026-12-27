// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The head script that holds keys typed while a page reloads under the panel's typing.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  FIELD_KEY,
  HELD_KEYS,
  HOLD_MS,
  HOLD_SCRIPT,
  STOP_HOLDING,
} from "../../../src/site/keys.ts";

const CARRY_KEY = "manage:keys";

type Page = Record<string, unknown>;
const page = globalThis as unknown as Page;

/** Runs the script as the page's head would. */
const run = (): void => {
  // oxlint-disable-next-line no-new-func -- the script is text for a page's head; this is its page
  new Function(HOLD_SCRIPT)();
};

/** A key press on the page; whether the site would still see it. */
const press = (init: KeyboardEventInit): boolean => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  return document.body.dispatchEvent(e);
};

afterEach(() => {
  (page[STOP_HOLDING] as (() => void) | undefined)?.();
  delete page[HELD_KEYS];
  sessionStorage.clear();
  vi.useRealTimers();
});

describe("the held keys", { tags: ["smoke"] }, () => {
  test("hold nothing unless the panel was typing just now", () => {
    run();
    expect(page[HELD_KEYS]).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ at: Date.now() - HOLD_MS - 1 }));
    run();
    expect(page[HELD_KEYS]).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, "{broken");
    run();
    expect(page[HELD_KEYS]).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ at: "now" }));
    run();
    expect(page[HELD_KEYS]).toBeUndefined();
  });

  test("hold words, Enter and Backspace from the site, never shortcuts, until stopped", () => {
    vi.useFakeTimers();
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ at: Date.now() }));
    run();
    const site = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", site);
    try {
      expect(press({ key: "a" })).toBe(false);
      expect(press({ key: "Enter" })).toBe(false);
      expect(press({ key: "Backspace" })).toBe(false);
      expect(press({ key: "k", metaKey: true })).toBe(true);
      expect(press({ key: "c", ctrlKey: true })).toBe(true);
      expect(press({ key: "e", altKey: true })).toBe(true);
      expect(press({ key: "Shift" })).toBe(true);
      expect(page[HELD_KEYS]).toEqual(["a", "Enter", "Backspace"]);
      expect(site).toHaveBeenCalledTimes(4);
      // Past the hold, the keys are the site's again.
      vi.advanceTimersByTime(HOLD_MS);
      expect(page[STOP_HOLDING]).toBeUndefined();
      expect(press({ key: "b" })).toBe(true);
      expect(page[HELD_KEYS]).toEqual(["a", "Enter", "Backspace"]);
    } finally {
      document.removeEventListener("keydown", site);
    }
  });

  test("carry over to the next page if this one goes before the panel takes them", () => {
    vi.useFakeTimers({ now: 5000 });
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ name: "Summary", at: 4000 }));
    sessionStorage.setItem(CARRY_KEY, JSON.stringify(["x"]));
    run();
    expect(sessionStorage.getItem(CARRY_KEY)).toBeNull();
    press({ key: "y" });
    // The panel had started and put the field aside: the place goes on all the same.
    sessionStorage.removeItem(FIELD_KEY);
    vi.setSystemTime(6000);
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(sessionStorage.getItem(CARRY_KEY) ?? "")).toEqual(["x", "y"]);
    expect(JSON.parse(sessionStorage.getItem(FIELD_KEY) ?? "")).toEqual({
      name: "Summary",
      at: 6000,
    });
    // On the next page, as kept by the panel since.
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ name: "Title", at: 6000 }));
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(sessionStorage.getItem(FIELD_KEY) ?? "")).toEqual({
      name: "Title",
      at: 6000,
    });
    // Once taken, they go with the panel, not over to another page.
    (page[STOP_HOLDING] as () => void)();
    sessionStorage.clear();
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem(CARRY_KEY)).toBeNull();
  });

  test("start empty when what was carried isn't a list", () => {
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ at: Date.now() }));
    sessionStorage.setItem(CARRY_KEY, JSON.stringify("x"));
    run();
    expect(page[HELD_KEYS]).toEqual([]);
  });
});
