// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The shared store: what it starts from, every action, what it keeps, and its hooks.
import { act, render, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { change } from "../../../helpers/page.ts";
import {
  createStore,
  FIRST,
  KEPT,
  NO_FILTER,
  type Store,
  StoreProvider,
  useFold,
  useStore,
} from "../../../../src/page/store/store.ts";

/** A local storage of its own. */
const storage = (start: Record<string, string> = {}): Storage => {
  const items = new Map(Object.entries(start));
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (n) => [...items.keys()][n] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, v),
  };
};

const ORDER = ["a", "b", "c", "d"];

describe("the store", { tags: ["smoke"] }, () => {
  test("starts as a first launch, with nothing kept", () => {
    expect(createStore(null).get()).toEqual(FIRST);
    expect(createStore(storage()).get()).toEqual(FIRST);
    expect(createStore(storage({ [KEPT]: "{not json" })).get()).toEqual(FIRST);
    expect(createStore().get().view).toBe("gallery");
  });

  test("keeps the album, view, size, grouping, folds and widths, and reads them back", () => {
    const kept = storage();
    const store = createStore(kept);
    store.openAlbum("studio/albums/x");
    store.setView("table");
    store.setWidth("left", 300);
    store.setWidth("right", 9999);
    store.setSize(1000);
    store.setGrouping("scene");
    store.fold("album.folders");
    store.addChange(change("c"));
    store.pick("a");
    const again = createStore(kept).get();
    expect(again).toMatchObject({
      album: "studio/albums/x",
      view: "table",
      widths: { left: 300, right: 512 },
      size: 480,
      grouping: "scene",
      folded: { "album.folders": true },
    });
    // The selection, focus and changes aren't kept: the server keeps the changes.
    expect(again.selected.size).toBe(0);
    expect(again.changes).toEqual([]);
    expect(again.focus).toBeUndefined();
    // Anything odd is left out.
    const odd = storage({
      [KEPT]: JSON.stringify({
        album: 3,
        view: "x",
        widths: 1,
        size: "z",
        grouping: "day",
        folded: 1,
        changes: {},
      }),
    });
    expect(createStore(odd).get()).toEqual(FIRST);
    expect(
      createStore(storage({ [KEPT]: JSON.stringify({ grouping: "none" }) })).get().grouping,
    ).toBe("none");
    // A width that isn't a number goes back to the first; one too small, to the least.
    expect(
      createStore(storage({ [KEPT]: JSON.stringify({ widths: { left: "x", right: 10 } }) })).get()
        .widths,
    ).toEqual({ left: 272, right: 256 });
  });

  test("leaves out a kept size it can't show, and changes kept by an older page", () => {
    const kept = storage({
      [KEPT]: JSON.stringify({
        size: 9000,
        changes: [change("ok"), { id: "old", pictures: [] }, null],
      }),
    });
    const store = createStore(kept);
    expect(store.get().size).toBe(480);
    expect(store.get().changes).toEqual([]);
  });

  test("writes only what is kept, when it changes, and works on when storage refuses", () => {
    const kept = storage();
    const write = vi.spyOn(kept, "setItem");
    const store = createStore(kept);
    store.pick("a");
    store.focus("b");
    expect(write).not.toHaveBeenCalled();
    store.setView("map");
    expect(write).toHaveBeenCalledTimes(1);
    write.mockImplementation(() => {
      throw new Error("quota");
    });
    store.setView("table");
    expect(store.get().view).toBe("table");
  });

  test("opening another album starts its selection and filter empty", () => {
    const store = createStore(null);
    store.openAlbum("x");
    store.setFilter({ words: "ice" });
    store.pick("a");
    store.openAlbum("x");
    expect(store.get().filter.words).toBe("ice");
    store.openAlbum("y");
    expect(store.get()).toMatchObject({ album: "y", filter: NO_FILTER });
    expect(store.get().selected.size).toBe(0);
    expect(store.get().focus).toBeUndefined();
    expect(store.get().anchor).toBeUndefined();
    // Closing another album leaves this one open; closing this one closes it.
    store.closeAlbum("x");
    expect(store.get().album).toBe("y");
    store.closeAlbum("y");
    expect(store.get()).not.toHaveProperty("album");
    // A change collected with no album open is kept as it is.
    store.collectChange(change("c1"));
    expect(store.get().changes.at(-1)).not.toHaveProperty("album");
  });

  test("picks one, toggles, ranges from the anchor, and adds", () => {
    const store = createStore(null);
    store.pick("b");
    expect([...store.get().selected]).toEqual(["b"]);
    store.pick("d", "range", ORDER);
    expect([...store.get().selected]).toEqual(["b", "c", "d"]);
    expect(store.get().anchor).toBe("b");
    store.pick("a", "range", ORDER);
    expect([...store.get().selected].toSorted()).toEqual(["a", "b", "c", "d"]);
    store.pick("c", "toggle");
    expect(store.get().selected.has("c")).toBe(false);
    store.pick("c", "toggle");
    expect(store.get().selected.has("c")).toBe(true);
    store.pick("z", "add");
    expect(store.get().selected.has("z")).toBe(true);
    // A range with no order, or from a picture not in it, is the picture alone.
    store.clear();
    store.pick("q", "range");
    expect([...store.get().selected]).toEqual(["q"]);
    store.select(["a", "b"]);
    store.select(["c"], true);
    expect([...store.get().selected]).toEqual(["a", "b", "c"]);
    store.select(["d"]);
    expect([...store.get().selected]).toEqual(["d"]);
    // A range with no anchor runs from the picture itself.
    const fresh = createStore(null);
    fresh.pick("b", "range", ORDER);
    expect([...fresh.get().selected]).toEqual(["b"]);
  });

  test("moves focus, folds, filters, sorts and keeps changes", () => {
    const store = createStore(null);
    store.focus("a");
    expect(store.get().focus).toBe("a");
    store.focus(undefined);
    expect("focus" in store.get()).toBe(false);
    store.fold("k");
    expect(store.get().folded).toEqual({ k: true });
    store.fold("k");
    expect(store.get().folded).toEqual({});
    store.fold("k", false);
    store.fold("k", false);
    expect(store.get().folded).toEqual({ k: true });
    store.fold("k", true);
    expect(store.get().folded).toEqual({});
    store.toggleValue("missing", "alt");
    store.toggleValue("state", "new");
    store.toggleValue("state", "blocked");
    store.setFilter({ words: "x" });
    expect(store.get().filter).toEqual({
      ...NO_FILTER,
      values: { missing: ["alt"], state: ["new", "blocked"] },
      words: "x",
    });
    // Taking a facet's last value out takes the facet out.
    store.toggleValue("missing", "alt");
    store.toggleValue("state", "new");
    expect(store.get().filter.values).toEqual({ state: ["blocked"] });
    store.clearFilter();
    expect(store.get().filter).toEqual(NO_FILTER);
    store.setSort({ by: "name", desc: true });
    expect(store.get().sort).toEqual({ by: "name", desc: true });
    store.setSize(10);
    expect(store.get().size).toBe(80);
    store.setSize(200.4);
    expect(store.get().size).toBe(200);
    store.addChange(change("1", "t"));
    store.addChange(change("1", "again"));
    expect(store.get().changes).toEqual([change("1", "again")]);
    store.addChange(change("2"));
    store.dropChange("1");
    expect(store.get().changes.map((c) => c.id)).toEqual(["2"]);
    // A change made smaller keeps its place before the ones made after it.
    store.addChange(change("3"));
    store.replaceChange(change("2", "smaller"));
    expect(store.get().changes).toEqual([change("2", "smaller"), change("3")]);
    store.replaceChange(change("4"));
    expect(store.get().changes.map((c) => c.id)).toEqual(["2", "3", "4"]);
    store.clearChanges();
    expect(store.get().changes).toEqual([]);
  });

  test("tells listeners, until they stop listening", () => {
    const store = createStore(null);
    const heard = vi.fn<() => void>();
    const stop = store.subscribe(heard);
    store.setView("map");
    stop();
    store.setView("table");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

/** A wrapper giving a hook this store. */
const within = (store: Store) => (props: { readonly children?: ReactNode }) =>
  createElement(StoreProvider, { store }, props.children);

describe("the hooks", { tags: ["smoke"] }, () => {
  test("useStore re-renders on change, and needs a provider", () => {
    const store = createStore(null);
    const { result } = renderHook(() => useStore((s) => s.view), { wrapper: within(store) });
    expect(result.current[0]).toBe("gallery");
    act(() => store.setView("timeline"));
    expect(result.current[0]).toBe("timeline");
    expect(result.current[1]).toBe(store);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(createElement(() => useStore((s) => s.view)[0]))).toThrow(
      "useStore needs a StoreProvider above it",
    );
    vi.restoreAllMocks();
  });

  test("useFold is open until folded", () => {
    const store = createStore(null);
    const { result } = renderHook(() => useFold("x"), { wrapper: within(store) });
    expect(result.current[0]).toBe(true);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });
});
