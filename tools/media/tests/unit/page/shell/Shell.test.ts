// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The window around the parts: reading the album, picking a view, folding and sizing the sides,
// the keys, the dev switch and news.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { activityText } from "../../../../src/page/tools/Activity.tsx";
import {
  BENCH,
  FakeEvents,
  job,
  picture,
  type Routes,
  stack,
  TRIP_MEDIA,
} from "../../../helpers/page.ts";
import {
  nothing,
  open,
  press,
  pressed,
  read,
  tile,
  useWindow,
  view,
  win,
  count,
} from "../../../helpers/window.ts";

useWindow();

// The map view's MapLibre, which needs WebGL: a stand-in that draws nothing.
vi.mock("maplibre-gl", async () => (await import("../../../helpers/places.ts")).fakeMapLibre());

/** The media of an item with nothing sent yet, a picture per status; none has nowhere to go yet. */
const statusMedia = (statuses: (string | undefined)[]) => ({
  ...TRIP_MEDIA,
  album: BENCH,
  pictures: statuses.map((status, i) =>
    picture(
      stack(`${i}.jpg`, "2024-12-28 09:00:00", {
        standings: status ? [{ to: BENCH, status, why: [] }] : [],
      } as Parameters<typeof stack>[2]),
      "local",
    ),
  ),
});

describe("the window", { tags: ["smoke"] }, () => {
  test("says why an album can't be read, has nothing yet, or reads still", async () => {
    let gate = nothing;
    win.routes["GET /albums/media"] = async () => {
      await new Promise<void>((done) => {
        gate = done;
      });
      return [400, { error: "studio/x can't be read" }];
    };
    await open("studio/x");
    expect(await screen.findByLabelText("Reading the folder")).toBeTruthy();
    gate();
    expect(await screen.findByText("This album can't be read.")).toBeTruthy();
    expect(screen.getByText("studio/x can't be read")).toBeTruthy();
  });

  test("an album with no pictures yet says so", async () => {
    await open(BENCH);
    expect(await screen.findByText("No pictures yet.")).toBeTruthy();
  });

  test("an album opens on every picture, held back or not, from the cloud and each folder", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      statusMedia(["blocked", "not selected", undefined, "ready"]),
    ];
    await open(BENCH);
    await waitFor(() => expect(count()).toBe("4"));
    expect(document.querySelector(".none-going")).toBeNull();
  });

  test("says so when the filters leave nothing, and clears them from there", async () => {
    const store = await open();
    act(() => store.toggleValue("sync", "blocked"));
    await screen.findByText("No pictures match these filters.");
    act(() => store.setView("map"));
    await waitFor(() => expect(screen.queryByText("No pictures match these filters.")).toBeNull());
    act(() => store.setView("gallery"));
    fireEvent.click(
      within(
        screen.getByText("No pictures match these filters.").parentElement as HTMLElement,
      ).getByRole("button", { name: "Clear filters" }),
    );
    await waitFor(() => expect(store.get().filter.values).toEqual({}));
  });

  test("an album that couldn't be checked says why, with Retry; Selection and Sync wait", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, unchecked: { reason: "no bucket" } },
    ];
    const store = await open();
    const banner = await screen.findByRole("region", { name: "Album not checked" });
    expect(banner.textContent).toBe(
      "This album couldn't be checked: no bucket. Pictures only on the site don't show until it can.Retry",
    );
    // Picks of Selection and Sync wait: every picture still shows.
    act(() => store.toggleValue("sync", "blocked"));
    expect(screen.queryByText("No pictures match these filters.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    const pop = screen.getByRole("dialog", { name: "Filter" });
    expect(within(pop).getByRole("group", { name: "Sync" })).toHaveProperty("disabled", true);
    expect(within(pop).getByRole("group", { name: "Selection" })).toHaveProperty("disabled", true);
    expect(within(pop).getByRole("group", { name: "Location" })).toHaveProperty("disabled", false);
    // Why, said once under the groups, short; the banner has the reason.
    expect(within(pop).getAllByText("Not available until the album can be checked.")).toHaveLength(
      1,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    // Retry reads the album again; checked now, the banner goes.
    const reads = read("/albums/media");
    win.routes["GET /albums/media"] = () => [200, TRIP_MEDIA];
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(read("/albums/media")).toBeGreaterThan(reads));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Album not checked" })).toBeNull(),
    );
  });

  test("an album with no record yet says where to make it, with no Retry", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, unchecked: { reason: "it has no record yet", noRecord: true } },
    ];
    await open();
    const banner = await screen.findByRole("region", { name: "Album not checked" });
    expect(banner.textContent).toBe(
      "This album couldn't be checked: it has no record yet. Make it with New in the album list.",
    );
    expect(within(banner).queryByRole("button", { name: "Retry" })).toBeNull();
  });

  test("picks a view by button and by ⌥ and a digit; plain digits are left alone", async () => {
    const store = await open();
    press("3");
    expect(store.get().view).toBe("gallery");
    view(3);
    expect(screen.getByRole("table")).toBeTruthy();
    view(2);
    expect(store.get().view).toBe("single");
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByRole("region", { name: "Map" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    expect(screen.getAllByRole("list", { name: "Unknown camera" }).length).toBeGreaterThan(0);
    view(1);
    view(6);
    press("¡", { altKey: true, metaKey: true, code: "Digit2" });
    expect(store.get().view).toBe("gallery");
  });

  test("has no bar along the foot, and no switch between sides", async () => {
    await open();
    expect(document.querySelector("footer")).toBeNull();
    expect(screen.queryByRole("button", { name: "On the site now" })).toBeNull();
    expect(count()).toBe("7");
  });
});

describe("keys", { tags: ["smoke"] }, () => {
  test("fold the sides, show the shortcuts, find the search box, and Esc clears", async () => {
    const store = await open();
    const shell = document.querySelector(".shell") as HTMLElement;
    press("[");
    expect(shell.dataset["left"]).toBe("rail");
    fireEvent.click(screen.getByRole("button", { name: "Open the album" }));
    expect(shell.dataset["left"]).toBe("open");
    press("]");
    expect(shell.dataset["right"]).toBe("closed");
    expect(screen.queryByRole("region", { name: "In view" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open the details" }));
    fireEvent.click(screen.getByRole("button", { name: "Fold the details" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the details" }));
    fireEvent.click(screen.getByRole("button", { name: "Fold the album" }));
    expect(shell.dataset["left"]).toBe("rail");
    press("[");

    press("?");
    const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    // Keys wait while it is open.
    view(2);
    expect(store.get().view).toBe("gallery");
    fireEvent(help, new Event("close"));

    fireEvent.click(tile("a.jpg"));
    // With a modifier held, the keys are the browser's.
    press("Escape", { metaKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    press("x");
    press("Escape");
    expect(pressed()).toEqual([]);

    const search = screen.getByRole("searchbox", { name: "Search names, words, tags and places" });
    press("/");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "2" });
    fireEvent.keyDown(search, { key: "™", altKey: true, code: "Digit2" });
    expect(store.get().view).toBe("gallery");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
  });
});

/** Sets the window's width, as the browser does when it changes. */
const widen = (width: number): void => {
  Object.defineProperty(globalThis, "innerWidth", { value: width, configurable: true });
  act(() => {
    globalThis.dispatchEvent(new Event("resize"));
  });
};

describe("sizing the sides", { tags: ["smoke"] }, () => {
  test("each side column's edge drags or steps by keys, kept; a double click folds it", async () => {
    const was = globalThis.innerWidth;
    onTestFinished(() => widen(was));
    widen(1600);
    const store = await open();
    const shell = document.querySelector(".shell") as HTMLElement;
    const left = screen.getByRole("separator", { name: "Album column width" });
    const right = screen.getByRole("separator", { name: "Details column width" });
    expect(shell.style.getPropertyValue("--left-width")).toBe("272px");
    left.setPointerCapture = vi.fn<(id: number) => void>();
    fireEvent.pointerDown(left, { clientX: 272, pointerId: 1 });
    fireEvent.pointerMove(left, { clientX: 322, pointerId: 1 });
    expect(store.get().widths.left).toBe(322);
    expect(shell.style.getPropertyValue("--left-width")).toBe("322px");
    fireEvent.pointerUp(left, { pointerId: 1 });
    // A move with the button up does nothing; dragged too far, it stops at its most.
    fireEvent.pointerMove(left, { clientX: 400 });
    expect(store.get().widths.left).toBe(322);
    fireEvent.pointerDown(left, { clientX: 0, pointerId: 2 });
    fireEvent.pointerMove(left, { clientX: 900, pointerId: 2 });
    fireEvent.pointerCancel(left, { pointerId: 2 });
    expect(left.getAttribute("aria-valuenow")).toBe("448");
    // The right column widens leftward.
    fireEvent.keyDown(right, { key: "ArrowLeft" });
    expect(store.get().widths.right).toBe(352);
    fireEvent.keyDown(right, { key: "ArrowRight" });
    fireEvent.keyDown(right, { key: "Enter" });
    expect(store.get().widths.right).toBe(336);
    fireEvent.doubleClick(right);
    expect(shell.dataset["right"]).toBe("closed");
    expect(screen.queryByRole("separator", { name: "Details column width" })).toBeNull();
    // A folded side takes no width of its own; the rail's comes from the page's style.
    expect(shell.style.getPropertyValue("--right-width")).toBe("");
  });

  test("a narrow window keeps the middle its room, and gives the widths back when wider", async () => {
    const was = globalThis.innerWidth;
    onTestFinished(() => widen(was));
    widen(1600);
    const store = await open();
    const shell = document.querySelector(".shell") as HTMLElement;
    act(() => {
      store.setWidth("left", 448);
      store.setWidth("right", 512);
    });
    const shown = (side: string): number =>
      Number.parseInt(shell.style.getPropertyValue(`--${side}-width`), 10);
    expect([shown("left"), shown("right")]).toEqual([448, 512]);
    // The details give way first, down to their least, then the album.
    widen(1100);
    expect([shown("left"), shown("right")]).toEqual([364, 256]);
    expect(
      screen.getByRole("separator", { name: "Album column width" }).getAttribute("aria-valuemax"),
    ).toBe("364");
    // Dragging can't take the middle's room either.
    const left = screen.getByRole("separator", { name: "Album column width" });
    fireEvent.keyDown(left, { key: "ArrowRight" });
    expect(store.get().widths.left).toBe(364);
    // What was dragged comes back with the room.
    act(() => store.setWidth("left", 448));
    widen(1600);
    expect([shown("left"), shown("right")]).toEqual([448, 512]);
  });
});

describe("activity", { tags: ["smoke"] }, () => {
  test("says the first job running and how far, or only its name", () => {
    expect(activityText([])).toBe("Activity");
    expect(activityText([job(1, "done"), { ...job(2, "running"), done: 124, total: 200 }])).toBe(
      "Job 2 62%",
    );
    expect(activityText([{ ...job(3, "running"), total: 0 }])).toBe("Job 3");
  });
});

describe("the dev switch", { tags: ["smoke"] }, () => {
  test("in Settings, switches the app to the dev host, badged, and reads the albums again", async () => {
    await open();
    const albums = read("/albums/media");
    expect(document.querySelector(".dev-badge")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const settings = screen.getByRole("dialog", { name: "Settings" });
    const dev = within(settings).getByRole("radio", { name: "Dev" });
    await waitFor(() => expect(dev).toHaveProperty("disabled", false));
    fireEvent.click(dev);
    await waitFor(() => expect(dev).toHaveProperty("checked", true));
    expect(document.querySelector(".shell.dev")).toBeTruthy();
    expect(document.querySelector(".dev-badge")?.textContent).toBe("Dev");
    expect(win.calls.find((c) => c.path === "/dev")?.body).toEqual({ dev: true });
    await waitFor(() => expect(read("/albums/media")).toBeGreaterThan(albums));
  });
});

describe("old folder settings waiting on a drive", { tags: ["smoke"] }, () => {
  test("names the folders, moves without them once sure, or moves when they are back", async () => {
    let waits: string[] | null = ["/Volumes/Trip"];
    const local = { albums: {}, timeline: [] };
    win.routes["GET /local"] = () => [200, { local, stamp: "s1", waits }];
    win.routes["POST /local/move"] = ({ body }) => {
      if ((body as { without: boolean }).without === false)
        return [400, { error: "these folders aren't here yet" }];
      waits = null;
      return [200, { dropped: ["/Volumes/Trip: wasn't plugged in"], report: "/x/moved.txt" }];
    };
    await open();
    const banner = await screen.findByRole("region", { name: "Old folder settings" });
    expect(banner.textContent).toContain("folder settings are locked until then");
    expect(banner.textContent).toContain("/Volumes/Trip");
    fireEvent.click(screen.getByRole("button", { name: "Move without them…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Move without them…" }));
    expect(screen.getByText("The settings in those folders won't be moved.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Move without them" }));
    expect(await screen.findByText("Moved the folder settings from .env.")).toBeTruthy();
    expect(screen.getByText("1 not kept whole: see Warnings.")).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".unplugged")).toBeNull());
  });

  test("offers the move once every folder is back, and says why one fails", async () => {
    let fails = true;
    win.routes["GET /local"] = () => [
      200,
      { local: { albums: {}, timeline: [] }, stamp: "s1", waits: [] },
    ];
    win.routes["POST /local/move"] = () =>
      fails ? [400, { error: "a folder went again" }] : [200, { dropped: [], report: "/x" }];
    await open();
    expect(await screen.findByText(/Every library folder is here now/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Move them now" }));
    expect(await screen.findByText("a folder went again")).toBeTruthy();
    fails = false;
    fireEvent.click(screen.getByRole("button", { name: "Move them now" }));
    expect(await screen.findByText("Moved the folder settings from .env.")).toBeTruthy();
    expect(win.calls.findLast((c) => c.path === "/local/move")?.body).toEqual({
      without: false,
    });
  });
});

describe("news", { tags: ["smoke"] }, () => {
  test("rereads the albums and the album's media when the library or a folder changes", async () => {
    await open();
    const media = read("/albums/media");
    const albums = read("/albums/one");
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await waitFor(() => expect(read("/albums/media")).toBe(media + 1));
    act(() => FakeEvents.tell({ type: "library" }));
    await waitFor(() => expect(read("/albums/one")).toBe(albums + 2));
  });

  test("an album changing while it is read is read again after, never started over", async () => {
    await open();
    const shown = win.routes["GET /albums/media"] as Routes[string];
    let free = nothing;
    const gate = new Promise<void>((done) => {
      free = done;
    });
    win.routes["GET /albums/media"] = async (call) => {
      await gate;
      return shown(call);
    };
    const before = read("/albums/media");
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await waitFor(() => expect(read("/albums/media")).toBe(before + 1));
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await new Promise((done) => setTimeout(done, 20));
    expect(read("/albums/media")).toBe(before + 1);
    win.routes["GET /albums/media"] = shown;
    free();
    await waitFor(() => expect(read("/albums/media")).toBe(before + 2));
  });
});
