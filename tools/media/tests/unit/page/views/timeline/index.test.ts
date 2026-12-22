// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The timeline view in the window: moments down the page with a jump line, a column per camera
// (the phone last) and the location history; a dot picks, a moment's heading picks the moment,
// dragging a camera's heading shifts its pictures into Unsaved edits, Time opens the Time tool.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { dragMs, MIN_JUMPS } from "../../../../../src/page/views/timeline/index.tsx";
import { CANON, PHONE, PLACED, placesRoutes, shot } from "../../../../helpers/places.ts";
import { open, useWindow, view, win } from "../../../../helpers/window.ts";

useWindow();

const [a, b, phone] = PLACED.pictures as Picture[];

beforeEach(() => {
  placesRoutes(win.routes);
});

/** Opens the window on the timeline, with the location history read. */
const openTimeline = async () => {
  const store = await open();
  view(5);
  await screen.findByRole("list", { name: "Location history" });
  return store;
};

/** The column headings, in order. */
const heads = (): string[] =>
  [...document.querySelectorAll(".tl-head")].map((h) => h.textContent ?? "");

describe("the timeline view", { tags: ["smoke"] }, () => {
  test("a column per camera, the phone last, then the location history", async () => {
    await openTimeline();
    expect(heads()).toEqual([CANON, "Unknown camera", PHONE, "Location history"]);
    const moments = screen.getAllByRole("region").filter((r) => r.classList.contains("tl-moment"));
    expect(moments).toHaveLength(1);
    const history = screen.getByRole("list", { name: "Location history" });
    expect(within(history).getByText("Ushuaia")).toBeTruthy();
    expect(history.querySelector(".moving")).toBeTruthy();
    expect(within(history).getByText("Somewhere")).toBeTruthy();
    expect(screen.getByText(/the last 3 stays left out/)).toBeTruthy();
    expect(screen.getByText("1 with no time")).toBeTruthy();
    // Fewer than three moments: no jump line.
    expect(screen.queryByRole("navigation", { name: "Jump to a moment" })).toBeNull();
    expect(MIN_JUMPS).toBe(3);
  });

  test("a dot picks, Shift a range, Cmd adds; double click opens it; a heading picks its moment", async () => {
    const store = await openTimeline();
    const canon = screen.getByRole("list", { name: CANON });
    fireEvent.click(within(canon).getByRole("button", { name: "a.jpg" }));
    expect(store.get().selected).toEqual(new Set([a?.id]));
    fireEvent.click(within(canon).getByRole("button", { name: "b.jpg" }), { metaKey: true });
    expect(store.get().selected).toEqual(new Set([a?.id, b?.id]));
    fireEvent.click(screen.getByRole("button", { name: /^Tue, 24 Dec 2024/ }));
    expect(store.get().selected.size).toBe(4);
    fireEvent.doubleClick(within(canon).getByRole("button", { name: "b.jpg" }));
    expect(store.get().view).toBe("single");
    expect(store.get().selected).toEqual(new Set([b?.id]));
  });

  test("dragging a camera's heading shifts every picture it took, into Unsaved edits", async () => {
    const store = await openTimeline();
    const grip = screen.getByRole("button", { name: CANON });
    // A move without a drag does nothing; letting go of nothing does nothing.
    fireEvent.pointerMove(grip, { clientY: 50 });
    fireEvent.pointerUp(grip);
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    expect(grip.textContent).toContain("no shift");
    fireEvent.pointerMove(grip, { clientY: 190 });
    expect(grip.textContent).toContain("+30m");
    const col = screen.getByRole("list", { name: CANON });
    expect(col.style.transform).toBe("translateY(90px)");
    fireEvent.pointerUp(grip);
    expect(store.get().changes.map((c) => c.title)).toEqual([
      "Time +30m: a.jpg",
      "Time +30m: b.jpg",
    ]);
    expect(await screen.findByText(`${CANON} +30m: 2 times in Unsaved edits.`)).toBeTruthy();
    // Shifted, they show as changed.
    await waitFor(() => expect(document.querySelectorAll(".tl-dot.changed")).toHaveLength(2));
    // A drag back to where it started shifts nothing; a cancelled one neither.
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(grip);
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(grip, { clientY: 400 });
    fireEvent.pointerCancel(grip);
    expect(store.get().changes).toHaveLength(2);
    expect(dragMs(-91)).toBe(-1_800_000);
    // Dragged back by as much, the files' times stand: the changes go.
    fireEvent.pointerDown(grip, { clientY: 190, pointerId: 1 });
    fireEvent.pointerMove(grip, { clientY: 100 });
    fireEvent.pointerUp(grip);
    expect(store.get().changes).toEqual([]);
  });

  test("Time opens the Time tool for the pictures picked", async () => {
    const store = await openTimeline();
    const time = screen.getByRole("button", { name: "Time…" });
    expect(time).toHaveProperty("disabled", true);
    act(() => store.select([phone?.id as string]));
    fireEvent.click(time);
    expect(screen.getByRole("dialog", { name: "Time for p.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a jump line for three moments or more, and no history column without a Timeline file", async () => {
    win.routes["GET /places/history"] = () => [
      200,
      { timeline: false, stays: [], zones: [], left: 0 },
    ];
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...PLACED,
        pictures: [
          shot("a.jpg", "2024-12-24 10:00:00"),
          shot("b.jpg", "2024-12-25 10:00:00"),
          shot("c.jpg", "2024-12-26 10:00:00"),
        ],
      },
    ];
    await open();
    view(5);
    const jumps = await screen.findByRole("navigation", { name: "Jump to a moment" });
    expect(within(jumps).getAllByRole("link")).toHaveLength(3);
    expect(heads()).toEqual(["Unknown camera"]);
  });

  test("with no time, says Suggest places and times can find some", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      { ...PLACED, pictures: [shot("n.jpg", undefined)] },
    ];
    await open(null).then((s) => s.openAlbum("studio/albums/antarctica"));
    view(5);
    expect(await screen.findByText(/No capture times here/)).toBeTruthy();
  });
});
