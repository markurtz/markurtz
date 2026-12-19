// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Picking pictures: clicks, the selection bar, ⌘A, and the finding tools.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import { TRIP_MEDIA } from "../../../helpers/page.ts";
import { count, open, press, pressed, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** The View menu, open. */
const viewPop = (): HTMLElement => screen.getByRole("dialog", { name: "View" });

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

  test("⌘A selects every picture shown; Select all and Filter to selection from the bar", async () => {
    const store = await open();
    press("a", { metaKey: true, shiftKey: true });
    press("a");
    expect(pressed()).toEqual([]);
    press("a", { ctrlKey: true });
    expect(pressed()).toHaveLength(7);
    expect(within(bar()).queryByRole("button", { name: /Select all/ })).toBeNull();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    fireEvent.click(within(bar()).getByRole("button", { name: "Filter to selection" }));
    expect(count()).toBe("2 of 7");
    expect(within(bar()).queryByRole("button", { name: "Filter to selection" })).toBeNull();
    // What the filter hides stays picked, and the bar says so.
    act(() => store.setFilter({ only: ["/pics/trip/a.jpg"] }));
    expect(within(bar()).getByText(/1 hidden by the filter/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove 1 selected" }));
    expect(count()).toBe("7");
    fireEvent.click(within(bar()).getByRole("button", { name: "Select all 7" }));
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
    const search = screen.getByRole("searchbox", { name: "Search names, words, tags and places" });
    fireEvent.change(search, { target: { value: "Ushuaia" } });
    expect(count()).toBe("1 of 7");
    // Words alone are in the box: no chips line for them.
    expect(document.querySelector(".filter-chips")).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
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
    // Change counts Pending and Blocked alike, and says so.
    expect(within(pop).getByText("Counts Pending and Blocked pictures.")).toBeTruthy();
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
    act(() => store.setFilter({ tags: ["what|Ice"] }));
    fireEvent.click(
      within(document.querySelector(".filter-chips") as HTMLElement).getByRole("button", {
        name: "Clear filters",
      }),
    );
    expect(count()).toBe("7");
  });

  test("the View menu: the order, and in the gallery its groups and size", async () => {
    const store = await open();
    const view = screen.getByRole("button", { name: "View" });
    fireEvent.click(view);
    fireEvent.click(within(viewPop()).getByRole("radio", { name: "Newest first" }));
    expect(store.get().sort).toEqual({ by: "taken", desc: true });
    fireEvent.click(within(viewPop()).getByRole("radio", { name: "Name, A to Z" }));
    expect(store.get().sort).toEqual({ by: "name", desc: false });
    fireEvent.click(within(viewPop()).getByRole("radio", { name: "By folder" }));
    expect(store.get().grouping).toBe("folder");
    fireEvent.change(within(viewPop()).getByRole("slider", { name: "Picture size" }), {
      target: { value: "300" },
    });
    expect(store.get().size).toBe(300);
    act(() => store.setView("single"));
    expect(within(viewPop()).queryByRole("radio", { name: "By day" })).toBeNull();
    expect(within(viewPop()).queryByRole("slider", { name: "Picture size" })).toBeNull();
    expect(within(viewPop()).getByRole("radio", { name: "Name, A to Z" })).toHaveProperty(
      "checked",
      true,
    );
  });

  test("the quick filters: one at a time, each with its count, All for none", async () => {
    const store = await open();
    const quick = document.querySelector(".quick-filters") as HTMLElement;
    const chip = (name: string) =>
      within(quick).getByRole("button", { name: new RegExp(`^${name}`) });
    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").textContent).toBe("All7");
    expect(chip("Changes at next Sync").textContent).toBe("Changes at next SyncNext Sync5");
    fireEvent.click(chip("Changes at next Sync"));
    expect(count()).toBe("5 of 7");
    expect(store.get().filter.values["quick"]).toEqual(["next"]);
    // Quick filters show pressed, not as chips.
    expect(document.querySelector(".filter-chips")).toBeNull();
    fireEvent.click(chip("Needs attention"));
    expect(store.get().filter.values["quick"]).toEqual(["attention"]);
    fireEvent.click(chip("Needs attention"));
    expect(store.get().filter.values["quick"]).toBeUndefined();
    // One with nothing to show is marked, so a narrow middle folds it away; on, it stays.
    expect(chip("Suggestions").closest(".quick")?.hasAttribute("data-empty")).toBe(true);
    fireEvent.click(chip("Unsaved edits"));
    expect(count()).toBe("0 of 7");
    expect(chip("Unsaved edits").closest(".quick")?.hasAttribute("data-empty")).toBe(false);
    fireEvent.click(chip("All"));
    expect(count()).toBe("7");
    // Its meaning shows in a tip as the keys reach it.
    act(() => chip("Suggestions").focus());
    expect(screen.getByRole("tooltip", { name: /accept or dismiss/ })).toBeTruthy();
  });

  test("what the pictures are: the album's own values, a long list cut short, a date range", async () => {
    const store = await open();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const pop = screen.getByRole("dialog", { name: "Filter" });
    expect(within(pop).getByText("About the picture")).toBeTruthy();
    fireEvent.click(within(pop).getByRole("checkbox", { name: /^trip/ }));
    expect(count()).toBe("6 of 7");
    expect(screen.getByRole("button", { name: "Remove Folder: /pics/trip" })).toBeTruthy();
    fireEvent.change(within(pop).getByLabelText("From"), { target: { value: "2024-12-29" } });
    expect(count()).toBe("2 of 7");
    fireEvent.change(within(pop).getByLabelText("To"), { target: { value: "2024-12-29" } });
    expect(store.get().filter.values["date"]).toEqual(["from:2024-12-29", "to:2024-12-29"]);
    fireEvent.change(within(pop).getByLabelText("From"), { target: { value: "" } });
    fireEvent.change(within(pop).getByLabelText("To"), { target: { value: "" } });
    expect(store.get().filter.values["date"]).toBeUndefined();
    expect(within(pop).queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  test("a long list of the album's values shows six, then all on asking", async () => {
    // Twelve cameras: each picture with files, twice over.
    const many = structuredClone(TRIP_MEDIA.pictures) as Picture[];
    const twice = structuredClone(TRIP_MEDIA.pictures) as Picture[];
    for (const [i, p] of many.entries()) {
      if (p.stack) Object.assign(p.stack, { camera: `Camera ${i}` });
      const again = twice[i] as Picture;
      Object.assign(again, { id: `${p.id}+` });
      if (again.stack) Object.assign(again.stack, { camera: `Camera ${i} II` });
    }
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: [...many, ...twice] }];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const pop = screen.getByRole("dialog", { name: "Filter" });
    const cameras = (): number =>
      within(pop).getAllByRole("checkbox", { name: /^Camera \d/ }).length;
    expect(cameras()).toBe(6);
    fireEvent.click(within(pop).getByRole("button", { name: "Show all 12" }));
    expect(cameras()).toBe(12);
    fireEvent.click(within(pop).getByRole("button", { name: "Show fewer" }));
    expect(cameras()).toBe(6);
  });
});
