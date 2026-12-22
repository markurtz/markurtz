// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The gallery: rows by day under headings that pick, tiles with their marks, the keys and a box.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { forgetRatios } from "../../../../../src/page/views/gallery/ratios.ts";
import { ANT, change, holdResizes, releaseResizes, TRIP_MEDIA } from "../../../../helpers/page.ts";
import {
  open,
  press,
  pressed,
  read,
  tile,
  useWindow,
  view,
  win,
} from "../../../../helpers/window.ts";

useWindow();
// Shapes seen are kept for the session: each test starts a fresh one.
afterEach(forgetRatios);

/** The rows' area, where a drag draws its box. */
const rows = (): HTMLElement => document.querySelector(".gallery-rows") as HTMLElement;

/** A heading by its words. */
const heading = (words: RegExp): HTMLElement =>
  screen.getAllByRole("heading").find((h) => words.test(h.textContent ?? "")) as HTMLElement;

/** The trip's pictures with scenes: two on the first day, one on the second. */
const withScenes = (): void => {
  const pictures = structuredClone(TRIP_MEDIA.pictures) as Picture[];
  for (const [i, p] of pictures.slice(0, 3).entries())
    p.facts.scene = [i === 2 ? "Trip|Bay" : "Trip|Ice", "Trip|Ship"];
  win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures }];
};

describe("the gallery", { tags: ["smoke"] }, () => {
  test("shows the pictures by day with their marks; a day's heading picks its day", async () => {
    const store = await open();
    expect(heading(/No time/)).toBeTruthy();
    expect(tile("IMG_9.jpg").querySelector("img")?.style.backgroundImage).toContain("data:");
    // Each tile's Sync badge, but for one up to date; how many things it misses; all in words.
    expect(tile("b.jpg").querySelector(".sync-badge")?.textContent).toBe("Edited");
    expect(tile("d.jpg").querySelector(".sync-badge")?.textContent).toBe("New");
    expect(tile("a.jpg").querySelector(".sync-badge")).toBeNull();
    expect(tile("IMG_9.jpg").querySelector(".cloud-mark")).toBeTruthy();
    expect(tile("e.jpg").querySelector(".mark-count")?.textContent).toBe("4");
    expect(tile("e.jpg").querySelector(".vh")?.textContent).toBe(
      "New · Missing: alt text, place, time zone · Missing its pair",
    );
    // A day's heading picks its day; with Shift, another day as well.
    fireEvent.click(within(heading(/Dec 28/)).getByRole("button"));
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
    fireEvent.click(within(heading(/Dec 29/)).getByRole("button"), { shiftKey: true });
    expect(pressed()).toHaveLength(6);
    // Double clicking a tile opens it alone.
    fireEvent.doubleClick(tile("b.jpg"));
    expect(store.get().view).toBe("single");
  });

  test("tiles mark collected edits and waiting suggestions", async () => {
    const store = await open();
    act(() => {
      store.addChange(change("1"));
      store.addChange({
        ...change("2"),
        source: "suggestion",
        targets: [{ ref: { files: ["/pics/trip/b.jpg"] }, was: {} }],
      });
    });
    expect(tile("a.jpg").querySelector(".mark-edit")).toBeTruthy();
    expect(tile("b.jpg").querySelector(".mark-spark")).toBeTruthy();
    expect(tile("c.jpg").querySelector(".mark-edit")).toBeNull();
  });

  test("groups by scene, or not at all; a day names its first scene and how many more", async () => {
    withScenes();
    const store = await open();
    expect(heading(/Dec 28/).textContent).toContain("Ice and 2 more");
    act(() => store.setGrouping("scene"));
    expect(heading(/^Ice/)).toBeTruthy();
    expect(heading(/^Bay/)).toBeTruthy();
    expect(heading(/No scene/)).toBeTruthy();
    act(() => store.setGrouping("none"));
    expect(
      screen.queryAllByRole("heading", { level: 2 }).filter((h) => h.closest(".gallery")),
    ).toEqual([]);
    expect(document.querySelectorAll(".gallery .tile")).toHaveLength(7);
    // By folder: each folder by its last name, its whole path on hover; site-only pictures apart.
    act(() => store.setGrouping("folder"));
    expect(heading(/^trip/)).toBeTruthy();
    expect(within(heading(/^trip/)).getByRole("button").title).toBe(
      "/pics/trip: select the 6 pictures",
    );
    expect(within(heading(/^Site only/)).getByRole("button").title).toBe("Select the 1 picture");
  });

  test("the heading of the group at the top stays in sight, and picks its group", async () => {
    await open();
    const gallery = document.querySelector(".gallery") as HTMLElement;
    expect(gallery.querySelector(".gallery-head.sticky")).toBeNull();
    gallery.scrollTop = 300;
    fireEvent.scroll(gallery);
    const sticky = await waitFor(
      () => gallery.querySelector(".gallery-head.sticky") as HTMLElement,
    );
    expect(sticky.textContent).toMatch(/Dec 28/);
    fireEvent.click(within(sticky).getByRole("button"));
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
  });

  test("a picture's shape, once its thumbnail loads, shapes its tile", async () => {
    await open();
    // The keyboard is on a picture; a shape arriving later doesn't scroll back to it.
    fireEvent.click(tile("b.jpg"));
    const gallery = document.querySelector(".gallery") as HTMLElement;
    const scrolled = vi.mocked(gallery.scrollTo);
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    scrolled.mockClear();
    const cell = tile("a.jpg").parentElement as HTMLElement;
    const before = cell.style.width;
    const img = tile("a.jpg").querySelector("img") as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 300 });
    Object.defineProperty(img, "naturalHeight", { value: 400 });
    fireEvent.load(img);
    await waitFor(() =>
      expect((tile("a.jpg").parentElement as HTMLElement).style.width).not.toBe(before),
    );
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("the gallery's width", { tags: ["sanity"] }, () => {
  test("lays out nothing until it has a width, then scrolls to the picture last open", async () => {
    // As a browser does: no width before layout, and its size reported a moment later.
    holdResizes();
    const wide = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(0);
    const store = await open(ANT, false);
    // Big tiles, so the last row is out of sight, and room to scroll to it.
    act(() => store.setSize(480));
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
    await waitFor(() => expect(read("/albums/media")).toBeGreaterThan(0));
    expect(document.querySelector(".gallery")).toBeTruthy();
    expect(document.querySelectorAll(".gallery .tile")).toHaveLength(0);
    // Sizes go out until the album's pictures are in, each layout of the view reporting its own.
    await waitFor(() => {
      releaseResizes();
      expect(tile("a.jpg")).toBeTruthy();
    });
    // Back from Single on a picture: no scroll until the width is known, then one to it.
    const last = [...document.querySelectorAll(".gallery .tile .name .truncate")].at(
      -1,
    )?.textContent;
    act(() => store.pick(`/pics/trip/${last}`));
    view(2);
    await waitFor(() => expect(document.querySelector(".gallery")).toBeNull());
    vi.mocked(HTMLElement.prototype.scrollTo).mockClear();
    view(1);
    const gallery = (await waitFor(() => document.querySelector(".gallery"))) as HTMLElement;
    expect(document.querySelectorAll(".gallery .tile")).toHaveLength(0);
    const down = (): number[] =>
      vi
        .mocked(gallery.scrollTo)
        .mock.calls.map(([to]) => (to as ScrollToOptions).top ?? 0)
        .filter((top) => top > 0);
    expect(down()).toEqual([]);
    wide.mockReturnValue(800);
    releaseResizes();
    await waitFor(() => expect(down().length).toBeGreaterThan(0));
  });
});

describe("the gallery's keys", { tags: ["sanity"] }, () => {
  test("arrows move and pick, Shift picks as it goes, Enter and Space open the picture", async () => {
    const store = await open();
    // Nothing to open before the keyboard is anywhere.
    press("Enter");
    expect(store.get().view).toBe("gallery");
    press("ArrowRight");
    expect(pressed()).toEqual(["a.jpg"]);
    press("ArrowRight");
    press("ArrowDown");
    expect(pressed()).toEqual(["IMG_9.jpg"]);
    press("ArrowLeft", { shiftKey: true });
    expect(pressed()).toEqual(["c.jpg", "IMG_9.jpg"]);
    // A key aimed at another control is that control's.
    const views = screen.getByRole("button", { name: "Gallery" });
    views.focus();
    fireEvent.keyDown(views, { key: "Enter" });
    expect(store.get().view).toBe("gallery");
    views.blur();
    // Cmd with an arrow is the browser's.
    press("ArrowLeft", { metaKey: true });
    expect(pressed()).toEqual(["c.jpg", "IMG_9.jpg"]);
    press("Enter");
    expect(store.get().view).toBe("single");
    // The picture opened keeps what was picked.
    expect(store.get().selected.size).toBe(2);
    act(() => store.setView("gallery"));
    await waitFor(() => tile("a.jpg"));
    act(() => store.clear());
    press(" ");
    expect(store.get().view).toBe("single");
    expect([...store.get().selected]).toEqual(["/pics/trip/c.jpg"]);
  });

  test("keys wait while typing, and when the keyboard is on no tile shown", async () => {
    const store = await open();
    const search = screen.getByRole("searchbox", { name: "Search names, words, tags and places" });
    search.focus();
    fireEvent.keyDown(search, { key: "ArrowRight" });
    expect(pressed()).toEqual([]);
    act(() => {
      store.focus("/pics/trip/a.jpg");
      store.setFilter({ words: "b.jpg" });
    });
    press("q");
    press("Enter");
    expect(store.get().view).toBe("gallery");
    // With nothing shown, the empty state stands in and an arrow has nowhere to go.
    act(() => store.setFilter({ words: "nothing has this" }));
    press("ArrowRight");
    expect(store.get().focus).toBe("/pics/trip/a.jpg");
  });
});

describe("picking with a box", { tags: ["sanity"] }, () => {
  test("a drag over empty space picks what it covers; with Shift as well; a click clears", async () => {
    await open();
    fireEvent.pointerDown(rows(), { button: 0, clientX: 1, clientY: 60, pointerId: 1 });
    // A press that hardly moves is still a click.
    fireEvent.pointerMove(rows(), { clientX: 2, clientY: 61 });
    expect(document.querySelector(".gallery-box")).toBeNull();
    fireEvent.pointerMove(rows(), { clientX: 700, clientY: 120 });
    expect(document.querySelector(".gallery-box")).toBeTruthy();
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    fireEvent.pointerUp(rows());
    expect(document.querySelector(".gallery-box")).toBeNull();
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    // With Shift, the box adds.
    fireEvent.pointerDown(rows(), {
      button: 0,
      clientX: 1,
      clientY: 250,
      pointerId: 1,
      shiftKey: true,
    });
    fireEvent.pointerMove(rows(), { clientX: 30, clientY: 260 });
    fireEvent.pointerUp(rows());
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
    // A Shift click on empty space keeps them; a plain one clears.
    fireEvent.pointerDown(rows(), {
      button: 0,
      clientX: 790,
      clientY: 250,
      shiftKey: true,
      pointerId: 1,
    });
    fireEvent.pointerUp(rows());
    expect(pressed()).toHaveLength(4);
    fireEvent.pointerDown(rows(), { button: 0, clientX: 790, clientY: 250, pointerId: 1 });
    fireEvent.pointerCancel(rows());
    expect(pressed()).toEqual([]);
  });

  test("a press on a tile, or not with the main button, draws no box", async () => {
    await open();
    fireEvent.pointerDown(rows(), { button: 2, clientX: 1, clientY: 60 });
    fireEvent.pointerMove(rows(), { clientX: 700, clientY: 120 });
    fireEvent.pointerDown(tile("a.jpg"), { button: 0, clientX: 1, clientY: 60 });
    fireEvent.pointerMove(rows(), { clientX: 700, clientY: 120 });
    fireEvent.pointerUp(rows());
    expect(document.querySelector(".gallery-box")).toBeNull();
    expect(pressed()).toEqual([]);
  });
});
