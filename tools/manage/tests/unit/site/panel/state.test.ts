// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's own state: its width in range, Back, and what it keeps across a reload.
import { afterEach, describe, expect, test } from "vitest";
import {
  backOf,
  keepOpen,
  keepPlace,
  keepSize,
  maxWidth,
  MIN_WIDTH,
  readOpen,
  readPlace,
  readSize,
  RELOAD_MS,
  shownWidth,
  START_WIDTH,
} from "../../../../src/site/panel/state.ts";

/** Keeps a place as it is written, whole or not. */
const keep = (v: unknown): void => sessionStorage.setItem("manage:place", JSON.stringify(v));

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("the panel's width", { tags: ["smoke"] }, () => {
  test("stays between its narrowest and what leaves the site room; wide is about half the window", () => {
    expect(maxWidth(1440)).toBe(1200);
    expect(maxWidth(400)).toBe(MIN_WIDTH);
    expect(shownWidth({ width: 400, wide: false }, 1440)).toBe(400);
    expect(shownWidth({ width: 100, wide: false }, 1440)).toBe(MIN_WIDTH);
    expect(shownWidth({ width: 5000, wide: false }, 1440)).toBe(1200);
    expect(shownWidth({ width: 400, wide: true }, 1440)).toBe(720);
    expect(shownWidth({ width: 900, wide: true }, 1440)).toBe(900);
  });

  test("is kept between launches; a broken or missing one starts over", () => {
    expect(readSize()).toEqual({ width: START_WIDTH, wide: false });
    keepSize({ width: 512, wide: true });
    expect(readSize()).toEqual({ width: 512, wide: true });
    localStorage.setItem("manage:panel", "{");
    expect(readSize()).toEqual({ width: START_WIDTH, wide: false });
    localStorage.setItem("manage:panel", JSON.stringify({ width: 10 }));
    expect(readSize()).toEqual({ width: MIN_WIDTH, wide: false });
    localStorage.setItem("manage:panel", "[]");
    expect(readSize()).toEqual({ width: START_WIDTH, wide: false });
  });
});

describe("Back and what a reload keeps", { tags: ["smoke"] }, () => {
  test("Back from a row or Search is the page's list; the list has none", () => {
    expect(backOf({ name: "row", row: "details" })).toEqual({ name: "page" });
    expect(backOf({ name: "search" })).toEqual({ name: "page" });
    expect(backOf({ name: "page" })).toBeUndefined();
  });

  test("open or closed is kept for the next page", () => {
    expect(readOpen()).toBe(false);
    keepOpen(true);
    expect(readOpen()).toBe(true);
  });

  test("the screen and field are kept for the same page only", () => {
    expect(readPlace("/a/")).toEqual({ address: "/a/", screen: { name: "page" } });
    keepPlace({
      address: "/a/",
      screen: { name: "row", row: "details" },
      typing: { field: "title", start: 1, end: 2, unsaved: "Ti", kept: 1000 },
    });
    // Unsaved words carry over the reload just after, not to a later visit.
    expect(readPlace("/a/", sessionStorage, 1000 + RELOAD_MS)).toEqual({
      address: "/a/",
      screen: { name: "row", row: "details" },
      typing: { field: "title", start: 1, end: 2, unsaved: "Ti", kept: 1000 },
    });
    expect(readPlace("/a/", sessionStorage, 1001 + RELOAD_MS)).toEqual({
      address: "/a/",
      screen: { name: "row", row: "details" },
      typing: { field: "title", start: 1, end: 2 },
    });
    keepPlace({
      address: "/a/",
      screen: { name: "row", row: "details" },
      typing: { field: "title", start: 1, end: 2, unsaved: "Ti" },
    });
    expect(readPlace("/a/").typing).toEqual({ field: "title", start: 1, end: 2 });
    expect(readPlace("/b/")).toEqual({ address: "/b/", screen: { name: "page" } });
    keepPlace({
      address: "/a/",
      screen: { name: "search" },
      typing: { field: "x", start: 0, end: 0 },
    });
    expect(readPlace("/a/")).toEqual({
      address: "/a/",
      screen: { name: "search" },
      typing: { field: "x", start: 0, end: 0 },
    });
  });

  test("a kept place that isn't whole is read as the page's list, or without its field", () => {
    keep({ address: "/a/", screen: { name: "row" } });
    expect(readPlace("/a/").screen).toEqual({ name: "page" });
    keep({ address: "/a/", screen: { name: "elsewhere" } });
    expect(readPlace("/a/").screen).toEqual({ name: "page" });
    keep({ address: "/a/", screen: "page" });
    expect(readPlace("/a/").screen).toEqual({ name: "page" });
    keep({ address: "/a/", screen: { name: "page" }, typing: { field: "t", start: "0", end: 1 } });
    expect(readPlace("/a/")).toEqual({ address: "/a/", screen: { name: "page" } });
    keep({ address: "/a/", screen: { name: "page" }, typing: { field: 1 } });
    expect(readPlace("/a/")).toEqual({ address: "/a/", screen: { name: "page" } });
    keep(null);
    expect(readPlace("/a/").screen).toEqual({ name: "page" });
  });
});
