// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's own state: Back and what it keeps across a reload.
import { afterEach, describe, expect, test } from "vitest";
import {
  backOf,
  keepOpen,
  keepPlace,
  readOpen,
  readPlace,
} from "../../../../src/site/panel/state.ts";

const RELOAD_MS = 10_000;

/** Keeps a place as it is written, whole or not. */
const keep = (v: unknown): void => sessionStorage.setItem("manage:place", JSON.stringify(v));

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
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
    // A broken note is read as closed.
    sessionStorage.setItem("manage:open", "{");
    expect(readOpen()).toBe(false);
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
