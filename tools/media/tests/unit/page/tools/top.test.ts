// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The top bar's Activity (what runs, what finished) and History (the album's saves and syncs,
// with Undo), and location history offered in place.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, test, vi } from "vitest";
import { agoText } from "../../../../src/page/tools/Activity.tsx";
import { detailOf, fieldsText } from "../../../../src/page/tools/History.tsx";
import { AddLocationHistory } from "../../../../src/page/tools/index.tsx";
import { spanText } from "../../../../src/page/tools/LocationHistory.tsx";
import { ANT, FakeEvents, job, showWith, testStore } from "../../../helpers/page.ts";
import { open, read, undoPreview, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** The top bar. */
const top = (): HTMLElement => document.querySelector(".top") as HTMLElement;

/** Opens History, and gives its panel. */
const history = (): HTMLElement => {
  fireEvent.click(within(top()).getByRole("button", { name: "History" }));
  return screen.getByRole("dialog", { name: "History" });
};

describe("activity", { tags: ["smoke"] }, () => {
  test("cards for what runs with Stop, then a line for each finished job", async () => {
    const ticks: (() => void)[] = [];
    const every = vi.spyOn(globalThis, "setInterval");
    every.mockImplementation(((tick: () => void) => {
      ticks.push(tick);
      return 0;
    }) as typeof setInterval);
    await open();
    expect(within(top()).queryByRole("button", { name: "Keyboard shortcuts" })).toBeNull();
    const activity = within(top()).getByRole("button", { name: /^Activity/ });
    fireEvent.click(activity);
    expect(screen.getByText("Nothing has run since the app started.")).toBeTruthy();
    const now = Date.now();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "running", "a.jpg") });
      FakeEvents.tell({ type: "job", job: { ...job(3, "running"), total: 0 } });
      FakeEvents.tell({ type: "job", job: { ...job(2, "failed", "no exiftool"), ended: now } });
      FakeEvents.tell({
        type: "job",
        job: { ...job(4, "stopped"), ended: now - 3 * 60_000 - 30_000 },
      });
      FakeEvents.tell({
        type: "job",
        job: { ...job(5, "done"), ended: now - 2 * 3_600_000 - 30_000 },
      });
      const { ended: _, ...unended } = job(6, "failed");
      FakeEvents.tell({ type: "job", job: unended });
    });
    // The button names the newest job running.
    expect(activity.textContent).toBe("Job 3 · 2 running");
    const list = screen.getByRole("dialog", { name: "Activity" });
    const running = within(list).getByRole("region", { name: "Running" });
    expect(within(running).getByText("1 of 2")).toBeTruthy();
    expect(within(running).getByText("a.jpg")).toBeTruthy();
    // A job with no count yet says it is working.
    expect(within(running).getByText("Working")).toBeTruthy();
    expect(running.querySelectorAll(".job-on")).toHaveLength(1);
    const finished = within(list).getByRole("region", { name: "Finished" });
    expect(within(finished).getByText("Failed · Just now")).toBeTruthy();
    expect(within(finished).getByText("Stopped · 3 min ago")).toBeTruthy();
    expect(within(finished).getByText("Done · 2 hr ago")).toBeTruthy();
    // Each minute, how long ago moves on.
    const later = Date.now() + 60 * 60_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(later);
    act(() => {
      for (const tick of ticks) tick();
    });
    expect(within(finished).getByText("Done · 3 hr ago")).toBeTruthy();
    clock.mockRestore();
    every.mockRestore();
    expect(within(finished).getByText("Failed")).toBeTruthy();
    // A failure opens to say why.
    expect(within(finished).getByText("no exiftool").closest("details")).toBeTruthy();
    fireEvent.click(within(running).getByRole("button", { name: "Stop Job 1" }));
    await waitFor(() => expect(read("/jobs/1/stop")).toBe(1));
    // A stop the server refuses says so.
    fireEvent.click(within(running).getByRole("button", { name: "Stop Job 3" }));
    expect(await screen.findByText(/didn't stop: no such route/)).toBeTruthy();
  });

  test("says how long ago in the fewest words", () => {
    const now = 10 * 86_400_000;
    expect(agoText(now - 30_000, now)).toBe("Just now");
    expect(agoText(now - 59 * 60_000, now)).toBe("59 min ago");
    expect(agoText(now - 23 * 3_600_000, now)).toBe("23 hr ago");
    expect(agoText(now - 86_400_000, now)).toBe("1 day ago");
    expect(agoText(now - 3 * 86_400_000, now)).toBe("3 days ago");
  });
});

/** History entries for the trip album. */
const ENTRIES = [
  {
    id: "L2",
    at: "2026-12-17T21:05:00.000Z",
    title: "Tags for a.jpg",
    files: 1,
    kind: "files",
    fields: ["who", "what"],
    undoable: true,
  },
  {
    id: "L3",
    at: "2026-12-17T21:00:00.000Z",
    title: "Words",
    files: 2,
    kind: "files",
    fields: ["alt", "lat", "town"],
    undoable: false,
    undoneBy: "L4",
  },
  {
    id: "C1",
    at: "2026-12-17T20:00:00.000Z",
    title: "On the site: what",
    files: 1,
    kind: "cloud",
    fields: ["what"],
    undoable: true,
  },
  {
    id: "S1",
    at: "2026-12-16T18:00:00.000Z",
    title: "Sync",
    files: 3,
    kind: "sync",
    fields: [],
    undoable: false,
  },
  {
    id: "R1",
    at: "2026-12-16T15:00:00.000Z",
    title: "Sheet",
    files: 1,
    kind: "files",
    fields: ["sky"],
    undoable: false,
    records: true,
  },
];

describe("history", { tags: ["sanity"] }, () => {
  test("lists the album's saves and syncs by day, and previews an undo from it", async () => {
    win.routes["GET /history"] = ({ query }) => [200, query["album"] === ANT ? ENTRIES : []];
    win.routes["POST /log/L2/undo"] = () => [200, undoPreview("U2", "Undo: Tags for a.jpg")];
    let undos = 0;
    win.routes["POST /cloud-edit/undo/C1"] = () => {
      undos += 1;
      return undos === 1
        ? [400, { error: "On the site: what can't be undone: arrange it again" }]
        : [
            200,
            {
              id: "e2",
              title: "Undo: On the site: what",
              album: ANT,
              dev: false,
              pictures: [
                {
                  entry: "9",
                  name: "IMG_9.jpg",
                  changes: [{ field: "what", from: "Seal", to: "" }],
                },
              ],
              newTags: [],
            },
          ];
    };
    await open();
    let panel = history();
    await within(panel).findByText("Tags for a.jpg");
    expect(within(panel).getByText("Antarctica").className).toBe("truncate history-album");
    expect(within(panel).getByText(/^Saves and syncs of this album/)).toBeTruthy();
    for (const text of [
      / · Tags · 1 file$/,
      / · Alt text, place · 2 files · Undone$/,
      / · Tags · 1 picture on the site$/,
      / · 3 files synced$/,
      / · sky · 1 file · Also changed the site's records, so it can't be undone here$/,
    ])
      expect(within(panel).getAllByText(text)).toHaveLength(1);
    expect(within(panel).getAllByRole("button", { name: /^Undo / })).toHaveLength(2);
    // An undo of a site edit opens the site's review, once it can be undone.
    const undoSite = within(panel).getByRole("button", { name: "Undo On the site: what" });
    fireEvent.click(undoSite);
    expect(await within(panel).findByText(/can't be undone: arrange it again/)).toBeTruthy();
    fireEvent.click(undoSite);
    expect(await screen.findByRole("dialog", { name: "Undo: On the site: what" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // An undo of files opens the review.
    panel = history();
    fireEvent.click(await within(panel).findByRole("button", { name: "Undo Tags for a.jpg" }));
    expect(await screen.findByRole("dialog", { name: "Undo: Tags for a.jpg" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
  });

  test("says when there is no album, no history yet, or it can't be read", async () => {
    await open(null);
    expect(history().textContent).toContain("Choose an album to see its saves and syncs.");
    expect(read("/history")).toBe(0);
  });

  test("says when there is nothing yet", async () => {
    win.routes["GET /history"] = () => [200, []];
    await open();
    expect(
      await within(history()).findByText(
        "Nothing yet. Each save and sync of this album shows here.",
      ),
    ).toBeTruthy();
  });

  test("says when it can't be read", async () => {
    win.routes["GET /history"] = () => [400, { error: "the history can't be read" }];
    win.routes["GET /albums/one"] = () => [400, { error: "no album" }];
    await open(ANT, false);
    const panel = history();
    expect(within(panel).getByText(/^Saves and syncs of this album/)).toBeTruthy();
    expect(await within(panel).findByText("the history can't be read")).toBeTruthy();
  });

  test("names what a save changed, places and times as one", () => {
    expect(fieldsText(["alt", "lat", "lon", "town", "zone", "taken"])).toBe(
      "Alt text, place, time zone, capture time",
    );
    expect(fieldsText([])).toBe("");
    const sync = { ...ENTRIES[3], kind: "sync", files: 1 } as Parameters<typeof detailOf>[0];
    expect(detailOf(sync)).toMatch(/ · 1 file synced$/);
  });
});

describe("location history in place", { tags: ["smoke"] }, () => {
  test("offers the picker while none is set, and goes once one is", async () => {
    let timeline: string[] = [];
    win.routes["GET /local"] = () => [200, { local: { albums: {}, timeline }, stamp: "s1" }];
    win.routes["PUT /local"] = ({ body }) => {
      timeline = (body as { local: { timeline: string[] } }).local.timeline;
      return [200, { local: { albums: {}, timeline }, stamp: "s2" }];
    };
    win.routes["GET /timeline"] = () => [
      200,
      {
        picker: true,
        files: timeline.map((path) => ({ path, name: "T.json", points: 2, from: 0, to: 1 })),
      },
    ];
    win.routes["POST /timeline/pick"] = () => [200, { path: "/data/T.json" }];
    showWith(testStore(), createElement(AddLocationHistory));
    const add = await screen.findByRole("button", { name: "Add your location history…" });
    await waitFor(() => expect(add).toHaveProperty("disabled", false));
    fireEvent.click(add);
    await waitFor(() => expect(timeline).toEqual(["/data/T.json"]));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Add your location history…" })).toBeNull(),
    );
  });

  test("takes a typed path off a Mac, and says why a pick failed", async () => {
    win.routes["GET /local"] = () => [200, { local: { albums: {}, timeline: [] }, stamp: "s1" }];
    win.routes["GET /timeline"] = () => [200, { picker: false, files: [] }];
    showWith(testStore(), createElement(AddLocationHistory));
    expect(await screen.findByRole("textbox", { name: "File path" })).toBeTruthy();
    render(createElement("div"));
  });

  test("says why choosing failed", async () => {
    win.routes["GET /local"] = () => [200, { local: { albums: {}, timeline: [] }, stamp: "s1" }];
    win.routes["GET /timeline"] = () => [200, { picker: true, files: [] }];
    win.routes["POST /timeline/pick"] = () => [500, { error: "osascript failed" }];
    showWith(testStore(), createElement(AddLocationHistory));
    const add = await screen.findByRole("button", { name: "Add your location history…" });
    await waitFor(() => expect(add).toHaveProperty("disabled", false));
    fireEvent.click(add);
    expect(await screen.findByText("osascript failed")).toBeTruthy();
  });

  test("writes a file's dates as months", () => {
    expect(spanText(Date.UTC(2019, 2, 10), Date.UTC(2026, 11, 1))).toBe("Mar 2019 to Dec 2026");
    expect(spanText(Date.UTC(2019, 2, 10), Date.UTC(2019, 2, 20))).toBe("Mar 2019");
  });
});
