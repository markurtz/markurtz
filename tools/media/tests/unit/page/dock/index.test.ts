// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the dock held, with no bar along the foot: site edits saved through the right column and
// the site's confirmation. Activity and History are the top bar's (tools).
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Change } from "../../../../src/page/api.ts";
import { ANT, BENCH, change } from "../../../helpers/page.ts";
import { open, read, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** The album overview's To review. */
const toReview = (): HTMLElement =>
  screen.getByRole("heading", { name: "To review" }).closest("section") as HTMLElement;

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

describe("the dock's parts", { tags: ["smoke"] }, () => {
  test("no bar along the foot", async () => {
    await open();
    expect(document.querySelector(".dock")).toBeNull();
    expect(document.querySelector(".pending-buttons")).toBeNull();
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
