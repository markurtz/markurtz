// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The window around the parts: reading the album, picking a view, the side switch, folding the
// sides, the keys, the dev switch and news.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import {
  BENCH,
  FakeEvents,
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
vi.mock("maplibre-gl", () => ({
  Map: class {
    on(): void {}
    getSource(): undefined {}
    remove(): void {}
  },
  Marker: vi.fn<() => void>(),
  LngLatBounds: vi.fn<() => void>(),
}));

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
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
  });

  test("says why none of an album's pictures go at the next Sync, reason by reason", async () => {
    const media = statusMedia(["blocked", "blocked", "not selected", undefined, "blocked"]);
    const raw = media.pictures.map((p, i) =>
      i < 2 && p.stack
        ? {
            ...p,
            stack: {
              ...p.stack,
              standings: [
                {
                  to: BENCH,
                  status: "blocked",
                  why: ["needs an export from Lightroom (Sync never sends a RAW)"],
                },
              ],
            },
          }
        : p,
    );
    win.routes["GET /albums/media"] = () => [200, { ...media, pictures: raw }];
    const store = await open(BENCH);
    expect(
      await screen.findByText("None of the 5 pictures here goes at the next Sync."),
    ).toBeTruthy();
    const lines = [...document.querySelectorAll(".none-going li")].map((li) =>
      li.textContent?.replace(" Show them", ""),
    );
    expect(lines).toEqual([
      "2 are blocked: needs an export from Lightroom (Sync never sends a RAW).",
      "1 is blocked.",
      "1 isn't picked by the album's rule.",
      "1 has no place to go yet: see Warnings.",
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Show them: 1 isn't picked by the album's rule." }),
    );
    expect(store.get().filter.only).toEqual([raw[2]?.id]);
    store.clearFilter();
    fireEvent.click(
      await screen.findByRole("button", { name: /^Show them: 2 are blocked: needs an export/ }),
    );
    expect(store.get().filter.only).toEqual([raw[0]?.id, raw[1]?.id]);
    expect(document.querySelectorAll(".tile")).toHaveLength(2);
  });

  test("with one picture, none blocked or unpicked, says it has no place to go", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        album: BENCH,
        pictures: [picture(stack("a.jpg", "2024-12-28 09:00:00"), "local")],
      },
    ];
    await open(BENCH);
    expect(
      await screen.findByText("None of the 1 picture here goes at the next Sync."),
    ).toBeTruthy();
    expect(document.querySelector(".none-going li")?.textContent).toBe(
      "1 has no place to go yet: see Warnings. Show them",
    );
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

  test("the side switch shows the album after the next Sync, or on the site now", async () => {
    await open();
    expect(count()).toBe("7");
    fireEvent.click(screen.getByRole("button", { name: "On the site now" }));
    expect(count()).toBe("3 of 7");
    fireEvent.click(screen.getByRole("button", { name: "After sync" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
    fireEvent(screen.getByRole("dialog", { name: "Keyboard shortcuts" }), new Event("close"));

    fireEvent.click(tile("a.jpg"));
    // With a modifier held, the keys are the browser's.
    press("Escape", { metaKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    press("x");
    press("Escape");
    expect(pressed()).toEqual([]);

    const search = screen.getByRole("searchbox", { name: "Search" });
    press("/");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "2" });
    fireEvent.keyDown(search, { key: "™", altKey: true, code: "Digit2" });
    expect(store.get().view).toBe("gallery");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
  });
});

describe("the dev switch", { tags: ["smoke"] }, () => {
  test("switches the app to the dev host, and reads the albums again", async () => {
    await open();
    const albums = read("/albums/media");
    const dev = await screen.findByRole("checkbox", { name: "Dev" });
    fireEvent.click(dev);
    await waitFor(() => expect((dev as HTMLInputElement).checked).toBe(true));
    expect(document.querySelector(".shell.dev")).toBeTruthy();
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
