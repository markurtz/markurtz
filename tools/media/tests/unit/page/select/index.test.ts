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
    fireEvent.click(screen.getByRole("button", { name: "Remove 1 selected" }));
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
  test("by words; by states and what is missing, each with its count; Clear filters", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "Ushuaia" },
    });
    expect(count()).toBe("1 of 7");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(count()).toBe("7");
    const filter = screen.getByRole("button", { name: "Filter" });
    fireEvent.click(filter);
    const pop = screen.getByRole("dialog", { name: "Filter" });
    const value = (name: string) =>
      within(pop).getByRole("checkbox", { name: new RegExp(`^${name}\\s*\\d`) });
    // Location, Selection and Sync side by side, then the kind of change, each value counted.
    for (const group of ["Location", "Selection", "Sync", "Change", "Missing", "Problems"])
      expect(within(pop).getByRole("group", { name: group })).toBeTruthy();
    expect(value("Site only").closest("label")?.textContent).toBe("Site only1");
    // Its meaning shows in a tip as the keys reach it.
    act(() => value("Site only").focus());
    const meaning = { name: "Drive unplugged, or only ever uploaded." };
    expect(screen.getByRole("tooltip", meaning)).toBeTruthy();
    act(() => value("Site only").blur());
    expect(screen.queryByRole("tooltip", meaning)).toBeNull();
    fireEvent.click(value("Site only"));
    expect(count()).toBe("1 of 7");
    expect(filter.textContent).toBe("Filter1");
    // Within a facet, any value; the counts say what each would add.
    const both = Number(value("Mac and site").closest("label")?.textContent?.slice(12));
    fireEvent.click(value("Mac and site"));
    const either = `${1 + both} of 7`;
    expect(count()).toBe(either);
    // Across facets, every one: Site only or Mac and site, and missing alt text.
    fireEvent.click(value("Alt text"));
    expect(count()).toBe(
      `${Number(value("Alt text").closest("label")?.textContent?.slice(8))} of 7`,
    );
    // Each value picked is a chip that takes it out.
    const chips = document.querySelector(".filter-chips") as HTMLElement;
    fireEvent.click(within(chips).getByRole("button", { name: "Remove Missing: Alt text" }));
    expect(count()).toBe(either);
    fireEvent.click(within(pop).getByRole("button", { name: "Clear filters" }));
    expect(count()).toBe("7");
    expect(within(pop).getByRole("button", { name: "Clear filters" })).toHaveProperty(
      "disabled",
      true,
    );
    // Esc closes it, and focus goes back to the button.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
    expect(document.activeElement).toBe(filter);
  });

  test("a tag the filter holds is a chip that takes it out", async () => {
    const store = await open();
    act(() => store.setFilter({ tags: ["what|Ice"] }));
    expect(count()).toBe("1 of 7");
    fireEvent.click(screen.getByRole("button", { name: "Remove what › Ice" }));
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
