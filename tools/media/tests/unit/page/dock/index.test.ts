// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the dock held, with no bar along the foot: unsaved edits and warnings at the foot of the
// right column, Activity and History in the top bar, and the cloud's review.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Change } from "../../../../src/page/api.ts";
import { ANT, BENCH, change, FakeEvents, job } from "../../../helpers/page.ts";
import { open, read, tile, undoPreview, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** The album overview's To review. */
const toReview = (): HTMLElement =>
  screen.getByRole("heading", { name: "To review" }).closest("section") as HTMLElement;

/** The top bar. */
const top = (): HTMLElement => document.querySelector(".top") as HTMLElement;

/** Opens a part of the top bar by its button. */
const drawer = (name: "History" | "Activity"): HTMLElement => {
  fireEvent.click(within(top()).getByRole("button", { name: new RegExp(`^${name}`) }));
  return screen.getByRole("region", { name });
};

/** A change for the picture only the cloud has, and one picture here. */
const both = (id: string): Change => ({
  ...change(id, "What: add Ice"),
  add: ["what|Ice"],
  targets: [
    { ref: { files: [], cloud: { album: ANT, entry: "9" } }, was: { what: [] } },
    { ref: { files: ["/pics/trip/a.jpg"] }, was: { what: [] } },
  ],
});

/** A cloud edit's preview. */
const cloudPreview = (id: string, title: string, more: object = {}) => ({
  id,
  title,
  album: ANT,
  dev: false,
  pictures: [{ entry: "9", name: "IMG_9.jpg", changes: [{ field: "what", from: "", to: "Ice" }] }],
  newTags: [],
  ...more,
});

/** A cloud edit waiting for its picture's files. */
const made = (id: string, entry: string): Change => ({
  ...change(id, "Caption for a.jpg"),
  add: [],
  set: { caption: "Sea ice" },
  reason: "made in the cloud",
  targets: [{ ref: { files: [], cloud: { album: ANT, entry } }, was: { caption: "" } }],
});

/** Undoes the cloud edit from the History drawer, writes it, and waits for what it says. */
const undoInCloud = async (said: string): Promise<void> => {
  const listed = drawer("History");
  fireEvent.click(
    (await within(listed).findAllByRole("button", { name: "Undo" }))[1] as HTMLElement,
  );
  const again = await screen.findByRole("dialog", { name: "Undo: In the cloud: what" });
  fireEvent.click(within(again).getByRole("button", { name: "Save 1 edit" }));
  expect(await screen.findByText(said)).toBeTruthy();
};

describe("the dock's parts", { tags: ["smoke"] }, () => {
  test("no bar along the foot; Activity says what runs", async () => {
    await open();
    expect(document.querySelector(".dock")).toBeNull();
    expect(document.querySelector(".pending-buttons")).toBeNull();
    const activity = within(top()).getByRole("button", { name: /^Activity/ });
    fireEvent.click(activity);
    expect(screen.getByText("Nothing running.")).toBeTruthy();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "running", "a.jpg") });
      FakeEvents.tell({ type: "job", job: { ...job(3, "running"), total: 0 } });
      FakeEvents.tell({ type: "job", job: job(2, "failed", "no exiftool") });
      FakeEvents.tell({ type: "job", job: job(4, "stopped") });
      FakeEvents.tell({ type: "job", job: job(5, "done") });
    });
    // The button names the newest job running.
    expect(activity.textContent).toBe("Job 3");
    const jobs = screen.getByRole("region", { name: "Activity" });
    expect(within(jobs).getByText("1 of 2")).toBeTruthy();
    expect(within(jobs).getByText("a.jpg")).toBeTruthy();
    expect(within(jobs).getByText("Working")).toBeTruthy();
    expect(within(jobs).getByText("Failed: no exiftool")).toBeTruthy();
    expect(within(jobs).getByText("Stopped")).toBeTruthy();
    expect(within(jobs).getByText("Done")).toBeTruthy();
    const first = within(jobs).getByText("1 of 2").closest("li") as HTMLElement;
    fireEvent.click(within(first).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(read("/jobs/1/stop")).toBe(1));
    // A stop the server refuses says so.
    const other = within(jobs).getByText("Working").closest("li") as HTMLElement;
    fireEvent.click(within(other).getByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/didn't stop: no such route/)).toBeTruthy();
  });
});

describe("the changes", { tags: ["sanity"] }, () => {
  test("sends the changes only the cloud can take to the cloud's review", async () => {
    let ran = 0;
    win.routes["POST /cloud-edit/preview"] = ({ body }) =>
      (body as { changes: Change[] }).changes[0]?.id === "bad"
        ? [400, { error: "these changes change nothing in the cloud" }]
        : [200, cloudPreview("e1", "In the cloud: what for IMG_9.jpg")];
    win.routes["POST /cloud-edit/e1/run"] = () => {
      ran += 1;
      return ran === 1
        ? [400, { error: "studio/albums/antarctica's record changed since the preview" }]
        : [
            200,
            {
              title: "In the cloud: what for IMG_9.jpg",
              written: 1,
              stamped: 2,
              failed: ["9-640.webp: it isn't on the host"],
              unstamped: ["9"],
              log: "C1",
            },
          ];
    };
    const store = await open();
    act(() => {
      store.addChange({ ...both("bad"), targets: [both("bad").targets[0] as never] });
    });
    fireEvent.click(within(toReview()).getByRole("button", { name: "Save all edits…" }));
    expect(await screen.findByText("these changes change nothing in the cloud")).toBeTruthy();
    act(() => {
      store.dropChange("bad");
      store.addChange({ ...both("cloud"), targets: [both("cloud").targets[0] as never] });
      // A suggestion not accepted yet is neither sent nor taken out.
      store.addChange({
        ...both("held"),
        source: "suggestion",
        reason: "Timeline",
        targets: [both("held").targets[0] as never],
      });
    });
    fireEvent.click(within(toReview()).getByRole("button", { name: "Save all edits…" }));
    const review = await screen.findByRole("dialog", { name: "In the cloud: what for IMG_9.jpg" });
    expect(within(review).getByText("1 edit to 1 picture on the site")).toBeTruthy();
    expect(within(review).getByRole("columnheader", { name: "After" })).toBeTruthy();
    expect(within(review).getByText("Not set")).toBeTruthy();
    expect(within(review).getByText(/You can undo it from History\./)).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Save 1 edit" }));
    expect(await within(review).findByText(/record changed since the preview/)).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Save 1 edit" }));
    expect(
      await screen.findByText(
        "In the cloud: what for IMG_9.jpg: 1 picture changed, 2 web copies stamped.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Not stamped: 9-640.webp: it isn't on the host")).toBeTruthy();
    // The copies not stamped can be stamped again from the toast, as often as it takes.
    let stamps = 0;
    win.routes["POST /cloud-edit/stamp"] = ({ body }) => {
      stamps += 1;
      return stamps === 2
        ? [400, { error: "the media host can't be reached" }]
        : [
            200,
            {
              title: `Stamp again: ${(body as { album: string }).album}`,
              written: 0,
              stamped: 0,
              failed: ["9-640.webp: it isn't on the host"],
              unstamped: ["9"],
            },
          ];
    };
    fireEvent.click(screen.getByRole("button", { name: "Stamp again" }));
    expect(await screen.findByText(`Stamp again: ${ANT}: 0 pictures changed.`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stamp again" }));
    expect(await screen.findByText("the media host can't be reached")).toBeTruthy();
    expect(win.calls.find((c) => c.path === "/cloud-edit/stamp")?.body).toEqual({
      album: ANT,
      entries: ["9"],
    });
    // The cloud's part leaves the list: a change only the cloud had goes whole.
    expect(
      store
        .get()
        .changes.map((c) => [c.id, c.targets.length])
        .toSorted(),
    ).toEqual([["held", 1]]);
    expect(screen.queryByRole("dialog", { name: /In the cloud/ })).toBeNull();
  });

  test("offers the cloud's edits back, keeping them waiting till written or dropped", async () => {
    const drops: string[][] = [];
    win.routes["GET /cloud-edit/waiting"] = () => [
      200,
      drops.length ? [made("w2", "9")] : [made("w1", "a"), made("w2", "9")],
    ];
    win.routes["POST /cloud-edit/waiting/drop"] = ({ body }) => {
      drops.push((body as { ids: string[] }).ids);
      return [200, { dropped: (body as { ids: string[] }).ids.length }];
    };
    const store = await open();
    expect(await within(toReview()).findByText("Site edits not in files")).toBeTruthy();
    expect(within(toReview()).getByText("1 wait for their folder to be connected.")).toBeTruthy();
    fireEvent.click(within(toReview()).getByRole("button", { name: "Copy site edits to files" }));
    expect(store.get().changes[0]).toMatchObject({
      id: "w1",
      reason: "made in the cloud",
      targets: [{ ref: { files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"] } }],
    });
    // Copied, it stays waiting, so Sync keeps holding the picture, till it is saved.
    expect(
      await within(toReview()).findByText("1 copied to Unsaved edits: they wait until saved."),
    ).toBeTruthy();
    expect(within(toReview()).queryByRole("button", { name: /Copy site edits/ })).toBeNull();
    expect(drops).toEqual([]);
    // Undone, the files' value stands: it leaves the waiting list.
    fireEvent.click(tile("a.jpg"));
    const panel = screen.getByRole("complementary", { name: "Selected" });
    fireEvent.click(within(panel).getByRole("button", { name: "Undo caption edit" }));
    expect(store.get().changes).toEqual([]);
    await waitFor(() => expect(drops).toEqual([["w1"]]));
    act(() => store.clear());
    await waitFor(() => expect(within(toReview()).queryByText(/copied to Unsaved/)).toBeNull());
    // A drop the server refuses is said: the edit still waits.
    win.routes["POST /cloud-edit/waiting/drop"] = () => [400, { error: "no history" }];
    act(() => store.addChange(made("w9", "9")));
    fireEvent.click(tile("IMG_9.jpg"));
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Selected" })).getByRole("button", {
        name: "Undo caption edit",
      }),
    );
    expect(await screen.findByText(/still waits to be written back: no history/)).toBeTruthy();
  });

  test("lets an edit go once the files hold it, and says when it can't", async () => {
    let drops = 0;
    win.routes["GET /cloud-edit/waiting"] = () => [
      200,
      [{ ...made("w3", "a"), set: { title: "Title of a.jpg" } }],
    ];
    win.routes["POST /cloud-edit/waiting/drop"] = () => {
      drops += 1;
      return [400, { error: "the album's history can't be written" }];
    };
    await open();
    expect(
      await within(toReview()).findByText("the album's history can't be written"),
    ).toBeTruthy();
    expect(drops).toBe(1);
    expect(within(toReview()).queryByRole("button", { name: /Copy site edits/ })).toBeNull();
  });

  test("an edit the files hold leaves the waiting list", async () => {
    let waiting = [{ ...made("w4", "a"), set: { title: "Title of a.jpg" } }];
    win.routes["GET /cloud-edit/waiting"] = () => [200, waiting];
    win.routes["POST /cloud-edit/waiting/drop"] = ({ body }) => {
      expect(body).toMatchObject({ ids: ["w4"] });
      waiting = [];
      return [200, { dropped: 1 }];
    };
    await open();
    // Dropped, the list is read again, and now has nothing.
    await waitFor(() => expect(read("/cloud-edit/waiting")).toBe(2));
  });

  test("says when the waiting edits can't be read", async () => {
    win.routes["GET /cloud-edit/waiting"] = () => [
      400,
      { error: "the waiting file can't be read, so the cloud edits waiting in it are hidden" },
    ];
    await open();
    expect(
      await within(toReview()).findByText(/the cloud edits waiting in it are hidden/),
    ).toBeTruthy();
  });

  test("reads the waiting edits of an item with nothing sent yet too", async () => {
    await open(BENCH);
    await waitFor(() => expect(read("/cloud-edit/waiting")).toBe(1));
  });
});

describe("the history", { tags: ["sanity"] }, () => {
  test("shows the album's writes and syncs, and previews an undo from it", async () => {
    win.routes["GET /history"] = ({ query }) => [
      200,
      query["album"] === ANT
        ? [
            {
              id: "L2",
              at: "2026-12-17T21:05:00.000Z",
              title: "Tags for a.jpg",
              files: 1,
              kind: "files",
              undoable: true,
            },
            {
              id: "L3",
              at: "2026-12-17T21:00:00.000Z",
              title: "Words",
              files: 2,
              kind: "files",
              undoable: false,
              undoneBy: "L4",
            },
            {
              id: "C1",
              at: "2026-12-17T20:00:00.000Z",
              title: "In the cloud: what",
              files: 1,
              kind: "cloud",
              undoable: true,
            },
            {
              id: "C2",
              at: "2026-12-17T19:00:00.000Z",
              title: "Order of Antarctica",
              files: 0,
              kind: "cloud",
              undoable: false,
            },
            {
              id: "C3",
              at: "2026-12-17T18:00:00.000Z",
              title: "In the cloud: two",
              files: 2,
              kind: "cloud",
              undoable: false,
            },
            {
              id: "S1",
              at: "2026-12-16T18:00:00.000Z",
              title: "Sync",
              files: 3,
              kind: "sync",
              undoable: false,
            },
            {
              id: "S2",
              at: "2026-12-16T17:00:00.000Z",
              title: "Sync again",
              files: 1,
              kind: "sync",
              undoable: false,
            },
            {
              id: "S3",
              at: "2026-12-16T16:00:00.000Z",
              title: "Sync none",
              files: 0,
              kind: "sync",
              undoable: false,
            },
            {
              id: "R1",
              at: "2026-12-16T15:00:00.000Z",
              title: "Sheet",
              files: 1,
              kind: "files",
              undoable: false,
              records: true,
            },
          ]
        : [],
    ];
    win.routes["POST /log/L2/undo"] = () => [200, undoPreview("U2", "Undo: Tags for a.jpg")];
    let undos = 0;
    win.routes["POST /cloud-edit/undo/C1"] = () => {
      undos += 1;
      return undos === 1
        ? [400, { error: "In the cloud: what can't be undone: arrange it again" }]
        : [
            200,
            cloudPreview("e2", "Undo: In the cloud: what", {
              dev: true,
              newTags: ["what|Ice"],
              pictures: [
                {
                  entry: "9",
                  name: "IMG_9.jpg",
                  changes: [{ field: "what", from: "Seal", to: "", since: true }],
                },
              ],
            }),
          ];
    };
    await open();
    let listed = drawer("History");
    await within(listed).findByText("Tags for a.jpg");
    for (const text of [
      / · 1 file$/,
      / · 2 files · undone$/,
      / · 1 picture in the cloud$/,
      / · in the cloud$/,
      / · 2 pictures in the cloud$/,
      / · 3 files · sync$/,
      / · 1 file · sync$/,
      / · sync$/,
      /changed the records too, so no undo here$/,
    ])
      expect(within(listed).getAllByText(text).length).toBeGreaterThan(0);
    expect(within(listed).getAllByText(/ · sync$/)).toHaveLength(3);
    expect(within(listed).getAllByRole("button", { name: "Undo" })).toHaveLength(2);
    // A cloud undo opens the cloud's review.
    fireEvent.click(within(listed).getAllByRole("button", { name: "Undo" })[1] as HTMLElement);
    expect(await within(listed).findByText(/can't be undone: arrange it again/)).toBeTruthy();
    fireEvent.click(within(listed).getAllByRole("button", { name: "Undo" })[1] as HTMLElement);
    const cloud = await screen.findByRole("dialog", { name: "Undo: In the cloud: what" });
    expect(within(cloud).getByText("Dev").className).toBe("chip dev");
    expect(within(cloud).getByText("New tags for the site: what|Ice.")).toBeTruthy();
    // A fact changed since the edit is marked, and the review says what putting it back does.
    expect(within(cloud).getByText("changed since")).toBeTruthy();
    expect(within(cloud).getByText(/putting them back drops the later change/)).toBeTruthy();
    fireEvent.click(within(cloud).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: /Undo/ })).toBeNull();
    // Written, it says what changed: here no web copy needed a stamp.
    let ran = 0;
    win.routes["POST /cloud-edit/e2/run"] = () => {
      ran += 1;
      return [
        200,
        { title: "Undone", written: ran + 1, stamped: ran - 1, failed: [], unstamped: [] },
      ];
    };
    await undoInCloud("Undone: 2 pictures changed.");
    await undoInCloud("Undone: 3 pictures changed, 1 web copy stamped.");
    // An undo of files opens the review.
    listed = drawer("History");
    fireEvent.click(
      (await within(listed).findAllByRole("button", { name: "Undo" }))[0] as HTMLElement,
    );
    expect(await screen.findByRole("dialog", { name: "Undo: Tags for a.jpg" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "History" })).toBeNull();
  });

  test("says when there is no album", async () => {
    await open(null);
    expect(drawer("History").textContent).toContain("Pick an album to see its history.");
    expect(read("/history")).toBe(0);
  });

  test("says when there is no history yet", async () => {
    win.routes["GET /history"] = () => [200, []];
    await open();
    expect(
      await within(drawer("History")).findByText(
        "No changes yet. Every write and sync of this album shows here.",
      ),
    ).toBeTruthy();
  });

  test("says when the history can't be read", async () => {
    win.routes["GET /history"] = () => [400, { error: "the history can't be read" }];
    await open();
    expect(await within(drawer("History")).findByText("the history can't be read")).toBeTruthy();
  });
});
