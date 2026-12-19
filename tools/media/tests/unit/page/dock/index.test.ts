// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the dock held, with no bar along the foot: unsaved edits and warnings at the foot of the
// right column, and the cloud's review. Activity and History are the top bar's (tools).
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Change, Picture, Stack } from "../../../../src/page/api.ts";
import { warningsOf } from "../../../../src/page/dock/warnings.ts";
import { ANT, BENCH, change, TRIP_MEDIA } from "../../../helpers/page.ts";
import { open, read, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** The buttons at the foot of the right column. */
const dock = (): HTMLElement => document.querySelector(".pending-buttons") as HTMLElement;

/** Where each part opens from, and its button's name. */
const OPENS: Readonly<Record<string, readonly [() => HTMLElement, string]>> = {
  Changes: [dock, "Unsaved edits"],
  Warnings: [dock, "Warnings"],
};

/** Opens a part by its button. */
const drawer = (name: string): HTMLElement => {
  const [where, button] = OPENS[name] as readonly [() => HTMLElement, string];
  fireEvent.click(within(where()).getByRole("button", { name: new RegExp(`^${button}`) }));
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

/** A trip picture changed for one kind of warning, by its place in the album. */
const warned = (p: Picture, i: number): Picture => {
  if (i === 0)
    return {
      ...p,
      facts: { ...p.facts, who: ["Ana", "Pets|Rex"], release: "unlimited" },
      stack: { ...(p.stack as Stack), disagree: ["taken"] },
    };
  if (i === 1) return { ...p, facts: { ...p.facts, who: ["Ben"], alt: "Ice" } };
  if (i === 2)
    return { ...p, stack: { ...(p.stack as Stack), standings: [{ to: ANT, status: "blocked" }] } };
  return p;
};

describe("the dock's parts", { tags: ["smoke"] }, () => {
  test("count unsaved edits, opening their part", async () => {
    const store = await open();
    expect(document.querySelector(".dock")).toBeNull();
    act(() => store.addChange(change("c1")));
    const changes = within(dock()).getByRole("button", { name: /^Unsaved edits/ });
    expect(changes.textContent).toBe("Unsaved edits1");
    fireEvent.click(changes);
    const listed = screen.getByRole("region", { name: "Changes" });
    expect(within(listed).getByRole("heading", { name: "Who 1" })).toBeTruthy();
    expect(within(listed).getByText("Who: add Ana")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Drop Who: add Ana" }));
    expect(store.get().changes).toEqual([]);
    expect(within(listed).getByText("No changes waiting.")).toBeTruthy();
    fireEvent.click(changes);
    expect(screen.queryByRole("region", { name: "Changes" })).toBeNull();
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
    let listed = drawer("Changes");
    expect(within(listed).getByText("1 change is for pictures only the cloud has.")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Review cloud changes" }));
    expect(
      await within(listed).findByText("these changes change nothing in the cloud"),
    ).toBeTruthy();
    act(() => {
      store.dropChange("bad");
      store.addChange(both("mixed"));
      store.addChange({ ...both("cloud"), targets: [both("cloud").targets[0] as never] });
      // A suggestion not accepted yet is neither sent nor taken out.
      store.addChange({
        ...both("held"),
        source: "suggestion",
        reason: "Timeline",
        targets: [both("held").targets[0] as never],
      });
    });
    listed = screen.getByRole("region", { name: "Changes" });
    expect(within(listed).getByText("2 changes are for pictures only the cloud has.")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Review cloud changes" }));
    const review = await screen.findByRole("dialog", { name: "In the cloud: what for IMG_9.jpg" });
    expect(screen.queryByRole("region", { name: "Changes" })).toBeNull();
    expect(within(review).getByText("1 change to 1 picture in the cloud")).toBeTruthy();
    expect(within(review).getByText("none")).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Write 1 change" }));
    expect(await within(review).findByText(/record changed since the preview/)).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Write 1 change" }));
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
    ).toEqual([
      ["held", 1],
      ["mixed", 1],
    ]);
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
    const listed = drawer("Changes");
    expect(await within(listed).findByRole("heading", { name: "Made in the cloud" })).toBeTruthy();
    expect(within(listed).getByText("1 wait for their folder to be here.")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Write back 1 to files" }));
    expect(store.get().changes[0]).toMatchObject({
      id: "w1",
      reason: "made in the cloud",
      targets: [{ ref: { files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"] } }],
    });
    // Offered, it stays waiting, so Sync keeps holding the picture, till the review writes it.
    expect(
      await within(listed).findByText(/1 in the review above: they stay waiting till it writes/),
    ).toBeTruthy();
    expect(within(listed).queryByRole("button", { name: /Write back/ })).toBeNull();
    expect(drops).toEqual([]);
    // Dropped from the changes, the files' value stands: it leaves the waiting list.
    fireEvent.click(within(listed).getByRole("button", { name: /^Drop / }));
    expect(store.get().changes).toEqual([]);
    await waitFor(() => expect(drops).toEqual([["w1"]]));
    await waitFor(() => expect(within(listed).queryByText(/in the review above/)).toBeNull());
    // A drop the server refuses is said: the edit still waits.
    win.routes["POST /cloud-edit/waiting/drop"] = () => [400, { error: "no history" }];
    act(() => store.addChange(made("w9", "9")));
    fireEvent.click(await within(listed).findByRole("button", { name: /^Drop / }));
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
    const listed = drawer("Changes");
    expect(await within(listed).findByText("the album's history can't be written")).toBeTruthy();
    expect(drops).toBe(1);
    expect(within(listed).queryByRole("button", { name: /Write back/ })).toBeNull();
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
      await within(drawer("Changes")).findByText(/the cloud edits waiting in it are hidden/),
    ).toBeTruthy();
  });

  test("reads the waiting edits of an item with nothing sent yet too", async () => {
    await open(BENCH);
    await waitFor(() => expect(read("/cloud-edit/waiting")).toBe(1));
  });
});

describe("the warnings", { tags: ["sanity"] }, () => {
  test("lists what needs a look by kind, and picks its pictures", async () => {
    // What the settings' move couldn't keep, and the folders that were Local only.
    const moved = [
      "/pics/old: skip-only file",
      "/pics/lone: is attached to no album; attach it to one to sync it",
      `/pics/trip/held: was Local only; its pictures now go to ${ANT} with /pics/trip`,
    ];
    win.routes["GET /history/moved"] = () => [200, { lines: moved }];
    const store = await open();
    await waitFor(() => expect(read("/history/moved")).toBe(1));
    const counter = within(dock()).getByRole("button", { name: /^Warnings/ });
    const lines = warningsOf(TRIP_MEDIA, ANT, moved).flatMap((g) => g.lines);
    await waitFor(() => expect(counter.textContent).toBe(`Warnings${lines.length}`));
    const listed = drawer("Warnings");
    for (const w of [
      ...lines,
      "/drive/trip isn't there: is its drive plugged in?",
      "e.jpg: an export with no original",
      `gone.jpg: ${ANT} has it, no folder here does`,
      "g.jpg and h.jpg may be one picture",
      "z.jpg, c.jpg: the same pixels",
      ...moved,
    ])
      expect(within(listed).getAllByText(w).length).toBeGreaterThan(0);
    const noAlt = warningsOf(TRIP_MEDIA, ANT).find((g) => g.id === "alt");
    fireEvent.click(within(listed).getByRole("button", { name: "Pick the pictures: No alt text" }));
    expect([...store.get().selected]).toEqual(noAlt?.pictures);
    expect(noAlt?.pictures.length).toBeGreaterThan(1);
  });

  test("groups each kind, and leaves out the kinds with nothing", () => {
    expect(warningsOf(undefined, ANT)).toEqual([]);
    const media = { ...TRIP_MEDIA, pictures: TRIP_MEDIA.pictures.map(warned) };
    const groups = warningsOf(media as never, ANT);
    const by = Object.fromEntries(groups.map((g) => [g.id, g]));
    expect(by["blocked"]?.lines).toEqual(["c.jpg"]);
    expect(by["release"]?.lines).toEqual(["b.jpg names Ben"]);
    expect(by["disagree"]?.lines).toEqual(["a.jpg: its files differ on Taken"]);
    expect(by["moved"]).toBeUndefined();
  });

  test("says when nothing needs a look", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: ANT,
        pictures: [],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
      },
    ];
    await open(ANT.replace("antarctica", "none"));
    const listed = drawer("Warnings");
    expect(within(listed).getByText("Nothing needs a look.")).toBeTruthy();
  });
});
