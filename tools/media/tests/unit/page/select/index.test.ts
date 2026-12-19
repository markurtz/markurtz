// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Picking pictures: clicks, the selection bar, ⌘A, and the finding tools.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { count, open, press, pressed, tile, useWindow } from "../../../helpers/window.ts";

useWindow();

/** The selection bar. */
const bar = (): HTMLElement => screen.getByRole("toolbar", { name: "Selection" });

describe("picking", { tags: ["smoke"] }, () => {
  test("with clicks: one, toggled, a range; the bar counts and clears", async () => {
    await open();
    expect(screen.queryByRole("toolbar", { name: "Selection" })).toBeNull();
    fireEvent.click(tile("a.jpg"));
    expect(pressed()).toEqual(["a.jpg"]);
    expect(within(bar()).getByText("1 selected")).toBeTruthy();
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    expect(pressed()).toEqual(["a.jpg", "c.jpg"]);
    fireEvent.click(tile("c.jpg"), { ctrlKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    fireEvent.click(tile("d.jpg"), { shiftKey: true });
    // A range runs from the last picture picked or toggled.
    expect(pressed()).toEqual(["a.jpg", "c.jpg", "IMG_9.jpg", "d.jpg"]);
    expect(within(bar()).getByText("4 selected")).toBeTruthy();
    fireEvent.click(within(bar()).getByRole("button", { name: "Clear" }));
    expect(pressed()).toEqual([]);
  });

  test("⌘A picks every picture shown; Pick all and Show only these from the bar", async () => {
    const store = await open();
    press("a", { metaKey: true, shiftKey: true });
    press("a");
    expect(pressed()).toEqual([]);
    press("a", { ctrlKey: true });
    expect(pressed()).toHaveLength(7);
    expect(within(bar()).queryByRole("button", { name: /Pick all/ })).toBeNull();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    fireEvent.click(within(bar()).getByRole("button", { name: "Show only these" }));
    expect(count()).toBe("2 of 7");
    expect(within(bar()).queryByRole("button", { name: "Show only these" })).toBeNull();
    // What the filter hides stays picked, and the bar says so.
    act(() => store.setFilter({ only: ["/pics/trip/a.jpg"] }));
    expect(within(bar()).getByText(/1 hidden by the filter/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Only 1 picked/ }));
    expect(count()).toBe("7");
    fireEvent.click(within(bar()).getByRole("button", { name: "Pick all 7" }));
    expect(pressed()).toHaveLength(7);
  });

  test("Tag, Place and Time open their part of the right column, at its first field", async () => {
    const store = await open();
    act(() => store.fold("shell.right", false));
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(within(bar()).getByRole("button", { name: "Place" }));
    expect(store.get().folded["shell.right"]).toBeUndefined();
    await waitFor(() => expect(document.activeElement?.closest("#fold-panel-place")).toBeTruthy());
    expect(document.activeElement?.tagName).not.toBe("BUTTON");
    act(() => store.fold("panel.tags", false));
    fireEvent.click(within(bar()).getByRole("button", { name: "Tag" }));
    fireEvent.click(within(bar()).getByRole("button", { name: "Time" }));
    expect(store.get().folded["panel.tags"]).toBeUndefined();
  });

  test("T, P and K do the same from the keyboard, only with pictures picked and no ⌘", async () => {
    const store = await open();
    act(() => store.fold("shell.right", false));
    press("p");
    expect(store.get().folded["shell.right"]).toBe(true);
    fireEvent.click(tile("a.jpg"));
    act(() => store.fold("panel.time", false));
    press("k", { metaKey: true });
    expect(store.get().folded["panel.time"]).toBe(true);
    press("K");
    expect(store.get().folded["shell.right"]).toBeUndefined();
    expect(store.get().folded["panel.time"]).toBeUndefined();
    act(() => store.fold("panel.tags", false));
    press("t");
    expect(store.get().folded["panel.tags"]).toBeUndefined();
  });
});

describe("finding", { tags: ["smoke"] }, () => {
  test("by words, where, status and missing alt text; Clear filters", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "Ushuaia" },
    });
    expect(count()).toBe("1 of 7");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Where" }), {
      target: { value: "local" },
    });
    expect(count()).toBe("4 of 7");
    fireEvent.change(screen.getByRole("combobox", { name: "Where" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "local" },
    });
    expect(count()).toBe("4 of 7");
    // The first choice says what the side shows; Every status shows every picture.
    expect(screen.getByRole("option", { name: "Going at the next Sync" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "every" },
    });
    expect(count()).toBe("7");
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "" },
    });
    const noAlt = screen.getByRole("button", { name: "No alt text" });
    fireEvent.click(noAlt);
    expect(count()).toBe("5 of 7");
    expect(noAlt.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(noAlt);
    expect(count()).toBe("7");
  });

  test("a tag the filter holds is a chip that takes it out", async () => {
    const store = await open();
    act(() => store.setFilter({ tags: ["what|Ice"] }));
    expect(count()).toBe("1 of 7");
    const chip = screen.getByRole("button", { name: /What: Ice/ });
    expect(chip.getAttribute("title")).toBe("what › Ice");
    fireEvent.click(chip);
    expect(count()).toBe("7");
  });

  test("the order, and in the gallery its groups and size", async () => {
    const store = await open();
    fireEvent.change(screen.getByRole("combobox", { name: "Order" }), { target: { value: "1" } });
    expect(store.get().sort).toEqual({ by: "taken", desc: true });
    fireEvent.change(screen.getByRole("combobox", { name: "Order" }), { target: { value: "2" } });
    expect(store.get().sort).toEqual({ by: "name", desc: false });
    fireEvent.change(screen.getByRole("combobox", { name: "Groups" }), {
      target: { value: "scene" },
    });
    expect(store.get().grouping).toBe("scene");
    fireEvent.change(screen.getByRole("slider", { name: "Picture size" }), {
      target: { value: "300" },
    });
    expect(store.get().size).toBe(300);
    act(() => store.setView("single"));
    expect(screen.queryByRole("combobox", { name: "Groups" })).toBeNull();
    expect(screen.queryByRole("slider", { name: "Picture size" })).toBeNull();
  });
});
