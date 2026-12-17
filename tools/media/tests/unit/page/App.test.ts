// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The app's page against a stand-in server: the library, the grid and its keys, filters, the
// inspector, the dev switch, the library editor and the job tray.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../../src/page/App.tsx";
import {
  type Call,
  FakeEvents,
  fakeBrowser,
  job,
  libraryRoutes,
  type Routes,
  show,
  tidyPage,
  TRIP,
} from "../../helpers/page.ts";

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

let routes: Routes;
let calls: Call[];

beforeEach(() => {
  routes = libraryRoutes();
  calls = fakeBrowser(routes);
});

afterEach(tidyPage);

/** The page, open on the trip folder. */
const openTrip = async (): Promise<void> => {
  show(createElement(App));
  fireEvent.click(await screen.findByRole("button", { name: /^trip/ }));
  await waitFor(() => tile("a.jpg"));
};

/** A tile by its file name. */
const tile = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(".tile")].find(
    (t) => t.querySelector(".name")?.textContent === name,
  );
  if (!found) throw new Error(`no tile ${name}`);
  return found;
};

/** What the count beside the filters says. */
const count = (): string | null | undefined => document.querySelector(".count")?.textContent;

/** The file names of the pressed tiles. */
const pressed = (): string[] =>
  screen
    .getAllByRole("button", { pressed: true })
    .filter((b) => b.classList.contains("tile"))
    .map((b) => b.querySelector(".name")?.textContent ?? "");

/** Which tile has the keyboard's focus. */
const focused = (): string | null | undefined =>
  document.querySelector("[data-focus] .name")?.textContent;

/** The library the page saved, each time. */
const puts = (): unknown[] =>
  calls.filter((c) => c.path === "/library" && c.method === "PUT").map((c) => c.body);

/** How many times the page called a path. */
const read = (path: string): number => calls.filter((c) => c.path === path).length;

const press = (key: string, more: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(globalThis.window, { key, ...more });
};

describe("opening", { tags: ["smoke"] }, () => {
  test("shows the library, its items and galleries, and what's wrong", async () => {
    show(createElement(App));
    expect(screen.getByText("Pick a folder of the library.")).toBeTruthy();
    expect(screen.getByText("markurtz media")).toBeTruthy();
    expect(await screen.findByText("/drive isn't there: is its drive plugged in?")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "albums/antarctica" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "clients/lee" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "pics" })).toBeTruthy();
    expect(screen.getByText("Nothing running.")).toBeTruthy();
  });

  test("reads a folder into days of tiles, with what's wrong in it", async () => {
    await openTrip();
    expect(calls.find((c) => c.path === "/folder")?.query).toEqual({ path: "/pics/trip" });
    expect(screen.getByText("No time")).toBeTruthy();
    expect(count()).toBe("6");
    const a = tile("a.jpg");
    expect(within(a).getByText("2")).toBeTruthy();
    expect(within(a).getByText("Public")).toBeTruthy();
    expect(within(tile("b.jpg")).getByText("Changed").title).toBe(
      "studio/albums/antarctica: changed (re-edited)",
    );
    expect(within(tile("e.jpg")).getByLabelText("An export with no original")).toBeTruthy();
    for (const problem of [
      "e.jpg: an export with no original",
      "gone.jpg: studio/albums/antarctica has it, this folder doesn't",
      "g.jpg and h.jpg may be one picture",
      "broken.jpg: exiftool could not read it",
    ])
      expect(screen.getByText(problem)).toBeTruthy();
  });

  test("tells why a folder can't be read", async () => {
    show(createElement(App));
    fireEvent.click(await screen.findByRole("button", { name: /^bad/ }));
    expect(screen.getByLabelText("Reading the folder")).toBeTruthy();
    expect(await screen.findByText("/pics/bad can't be read")).toBeTruthy();
    expect(screen.getByText("This folder can't be read.")).toBeTruthy();
  });
});

describe("picking", { tags: ["smoke"] }, () => {
  test("with clicks: one, toggled, and a range", async () => {
    await openTrip();
    expect(screen.getByText("Nothing picked")).toBeTruthy();
    fireEvent.click(tile("a.jpg"));
    expect(pressed()).toEqual(["a.jpg"]);
    expect(screen.getByText("A penguin")).toBeTruthy();
    expect(screen.getByText("RAW original of the same name")).toBeTruthy();
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    expect(pressed()).toEqual(["a.jpg", "c.jpg"]);
    expect(count()).toBe("6, 2 selected");
    fireEvent.click(tile("c.jpg"), { ctrlKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    // A range runs from the last picture picked.
    fireEvent.click(tile("d.jpg"), { shiftKey: true });
    expect(pressed()).toEqual(["a.jpg", "c.jpg", "d.jpg"]);
    // The focused picture filtered away, the inspector counts the selection.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "a.jpg" },
    });
    expect(count()).toBe("1 of 6, 3 selected");
    expect(screen.getByText("3 selected")).toBeTruthy();
  });

  test("with the keyboard: arrows by row, Shift for a range, ⌘A for the day, Esc to clear", async () => {
    await openTrip();
    press("ArrowDown");
    expect(focused()).toBe("a.jpg");
    press("ArrowRight");
    press("ArrowRight");
    expect(focused()).toBe("c.jpg");
    // The next day's row is shorter: Down lands on its last picture, not past it.
    press("ArrowDown");
    expect(focused()).toBe("e.jpg");
    press("ArrowUp");
    expect(focused()).toBe("b.jpg");
    press("ArrowLeft", { shiftKey: true });
    expect(pressed()).toEqual(["a.jpg", "b.jpg"]);
    press("ArrowDown");
    press("a", { metaKey: true });
    expect(pressed()).toEqual(["d.jpg", "e.jpg"]);
    press("Escape");
    expect(pressed()).toEqual([]);
  });

  test("in the list, a row is one picture", async () => {
    await openTrip();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(within(tile("a.jpg")).getByText(/09:00 Title of a\.jpg/)).toBeTruthy();
    press("ArrowDown");
    press("ArrowDown");
    expect(focused()).toBe("b.jpg");
  });
});

describe("keys", { tags: ["smoke"] }, () => {
  test("open the preview, the shortcuts and the inspector's sections", async () => {
    await openTrip();
    press(" ");
    expect(screen.queryByRole("dialog", { name: "Preview" })).toBeNull();
    fireEvent.click(tile("a.jpg"));
    press(" ");
    expect(screen.getByRole("dialog", { name: "Preview" })).toBeTruthy();
    press(" ");
    expect(screen.queryByRole("dialog", { name: "Preview" })).toBeNull();
    fireEvent.doubleClick(tile("a.jpg"));
    const preview = screen.getByRole("dialog", { name: "Preview" });
    fireEvent(preview, new Event("close"));
    expect(screen.queryByRole("dialog", { name: "Preview" })).toBeNull();

    press("?");
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
    press("ArrowRight");
    expect(focused()).toBe("a.jpg");
    press("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pressed()).toEqual(["a.jpg"]);
    press("?");
    fireEvent(screen.getByRole("dialog", { name: "Keyboard shortcuts" }), new Event("close"));
    expect(screen.queryByRole("dialog")).toBeNull();

    press("t");
    expect(screen.getByRole("heading", { name: "Tags" }).closest("section")?.dataset["open"]).toBe(
      "true",
    );
    press("P");
    expect(screen.getByRole("heading", { name: "Place" }).closest("section")?.dataset["open"]).toBe(
      "true",
    );
    press("t", { metaKey: true });
    expect(screen.getByRole("heading", { name: "Place" }).closest("section")?.dataset["open"]).toBe(
      "true",
    );
    press("x");
  });

  test("/ finds the search box, and Esc leaves it; typing there moves nothing", async () => {
    await openTrip();
    const search = screen.getByRole("searchbox", { name: "Search" });
    press("/");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(focused()).toBeUndefined();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
  });
});

describe("filters", { tags: ["smoke"] }, () => {
  test("by status and by item", async () => {
    await openTrip();
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "local" },
    });
    expect(count()).toBe("2 of 6");
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "" },
    });
    const lee = screen.getByRole("button", { name: "clients/lee" });
    fireEvent.click(lee);
    expect(count()).toBe("1 of 6");
    expect(lee.getAttribute("aria-current")).toBe("true");
    fireEvent.click(lee);
    expect(count()).toBe("6");
    fireEvent.click(screen.getByRole("button", { name: "albums/antarctica" }));
    expect(count()).toBe("4 of 6");
    fireEvent.click(screen.getByRole("button", { name: "Every item" }));
    expect(count()).toBe("6");
    // With nothing left, the arrows have nowhere to go.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "nothing has this" },
    });
    expect(count()).toBe("0 of 6");
    expect(screen.getByText("No picture matches the filters.")).toBeTruthy();
    press("ArrowDown");
    expect(focused()).toBeUndefined();
  });
});

describe("the dev switch", { tags: ["smoke"] }, () => {
  test("switches the app to the dev host, and marks it", async () => {
    const { container } = show(createElement(App));
    const dev = await screen.findByRole("checkbox", { name: "Dev" });
    fireEvent.click(dev);
    await waitFor(() => expect(container.querySelector(".app.dev")).toBeTruthy());
    expect(calls.find((c) => c.path === "/dev")?.body).toEqual({ dev: true });
  });
});

describe("the library editor", { tags: ["smoke"] }, () => {
  test("adds and takes out folders and timelines, typed or picked", async () => {
    show(createElement(App));
    const add = await screen.findByRole("textbox", { name: "Add to the library" });

    fireEvent.change(add, { target: { value: " /trips " } });
    fireEvent.submit(add);
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toEqual({ folders: ["/pics", "/trips"], timeline: [] });
    fireEvent.submit(add);
    expect(puts()).toHaveLength(1);

    fireEvent.click(await screen.findByRole("button", { name: "Take trips out of the library" }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]).toEqual({ folders: ["/pics"], timeline: [] });

    fireEvent.click(screen.getByRole("button", { name: "Choose folders…" }));
    await waitFor(() => expect(puts()).toHaveLength(3));
    // Several at once; one already in the library isn't added twice.
    expect(puts()[2]).toEqual({ folders: ["/pics", "/picked", "/picked/too"], timeline: [] });
    routes["POST /pick-folders"] = () => [200, { paths: ["/pics"] }];
    fireEvent.click(screen.getByRole("button", { name: "Choose folders…" }));
    await waitFor(() => expect(calls.filter((c) => c.path === "/pick-folders")).toHaveLength(2));
    routes["POST /pick-folders"] = () => [200, { paths: [] }];
    fireEvent.click(screen.getByRole("button", { name: "Choose folders…" }));
    await waitFor(() => expect(calls.filter((c) => c.path === "/pick-folders")).toHaveLength(3));
    expect(puts()).toHaveLength(3);
    routes["POST /pick-folders"] = () => [400, { error: "choosing a folder needs macOS" }];
    fireEvent.click(screen.getByRole("button", { name: "Choose folders…" }));
    expect(await screen.findByText("choosing a folder needs macOS")).toBeTruthy();

    const timelines = screen.getByRole("textbox", { name: "Add to the timelines" });
    fireEvent.change(timelines, { target: { value: "/t/Timeline.json" } });
    fireEvent.submit(timelines);
    await waitFor(() => expect(puts()).toHaveLength(4));
    expect(puts()[3]).toEqual({
      folders: ["/pics", "/picked", "/picked/too"],
      timeline: ["/t/Timeline.json"],
    });

    fireEvent.change(add, { target: { value: "/bad" } });
    fireEvent.submit(add);
    expect(await screen.findByText("bad: no such folder")).toBeTruthy();
  });

  test("names a failure with no words of its own", async () => {
    routes["POST /pick-folders"] = () => [500, {}];
    show(createElement(App));
    fireEvent.click(await screen.findByRole("button", { name: "Choose folders…" }));
    expect(await screen.findByText("the media app failed")).toBeTruthy();
  });
});

describe("news", { tags: ["smoke"] }, () => {
  test("keeps the job tray, and rereads what changed", async () => {
    await openTrip();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(2, "failed", "no exiftool") });
      FakeEvents.tell({ type: "job", job: job(3, "stopped", "stopped") });
    });
    expect(screen.getByText("Failed: no exiftool")).toBeTruthy();
    expect(screen.getByText("Stopped: stopped")).toBeTruthy();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "running", "a.jpg") });
      FakeEvents.tell({ type: "job", job: { ...job(4, "running"), total: 0 } });
    });
    // While jobs run, one finished job shows beside them, each running one with its bar.
    const bar = screen.getByRole("progressbar", { name: "Job 1" }) as HTMLProgressElement;
    expect([bar.value, bar.max]).toEqual([1, 2]);
    expect(screen.getByText("1 of 2 · a.jpg")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Job 4" }).hasAttribute("value")).toBe(false);
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.queryAllByText(/^(Failed|Stopped):/)).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Stop" }).at(-1) as HTMLElement);
    await waitFor(() => expect(read("/jobs/1/stop")).toBe(1));
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "done") });
      FakeEvents.tell({ type: "job", job: job(4, "done") });
    });
    expect(screen.getAllByText("Done")).toHaveLength(2);

    const folders = read("/folder");
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip/sub" }));
    await waitFor(() => expect(read("/folder")).toBe(folders + 1));
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/tripping" }));
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await waitFor(() => expect(read("/folder")).toBe(folders + 2));
    const libraries = read("/library");
    act(() => FakeEvents.tell({ type: "library" }));
    await waitFor(() => expect(read("/library")).toBe(libraries + 1));
  });

  test("a folder that changes while it is read is read again after, never started over", async () => {
    await openTrip();
    const shown = routes["GET /folder"] as Routes[string];
    let open = (): void => undefined;
    const gate = new Promise<void>((done) => {
      open = done;
    });
    routes["GET /folder"] = async (call) => {
      await gate;
      return shown(call);
    };
    const folders = read("/folder");
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await waitFor(() => expect(read("/folder")).toBe(folders + 1));
    // Lightroom keeps saving: the read under way goes on, and no other starts beside it.
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip/sub" }));
    await new Promise((done) => setTimeout(done, 20));
    expect(read("/folder")).toBe(folders + 1);
    routes["GET /folder"] = shown;
    open();
    await waitFor(() => expect(read("/folder")).toBe(folders + 2));
    await new Promise((done) => setTimeout(done, 20));
    expect(read("/folder")).toBe(folders + 2);
  });

  test("stops listening when the page goes", () => {
    const { unmount } = show(createElement(App));
    const events = FakeEvents.last as FakeEvents;
    expect(events.url).toBe("/api/events");
    unmount();
    expect(events.closed).toBe(true);
  });
});

/** An undo's preview: the old alt back. */
const undoPreview = (id: string, title: string) => ({
  id,
  title,
  choose: false,
  changes: [{ file: "/pics/trip/a.jpg", field: "alt", from: "A seal", to: "A penguin", key: "k" }],
  guesses: [],
  gaps: [],
  conflicts: [],
  rounds: 0,
  skipped: [],
  held: [],
  pictures: false,
});

/** The trip with a camera and a disagreement on its first picture. */
const withEdits = (): void => {
  routes["GET /folder"] = () => [
    200,
    {
      ...TRIP,
      stacks: TRIP.stacks.map((s, n) =>
        n ? s : Object.assign({}, s, { camera: "Canon EOS R8 #9012", disagree: ["alt", "what"] }),
      ),
    },
  ];
  routes["POST /edits"] = ({ body }) => [
    200,
    {
      id: "1",
      title: (body as { title: string }).title,
      choose: false,
      changes: [
        { file: "/pics/trip/a.jpg", field: "alt", from: "A penguin", to: "A seal", key: "k" },
      ],
      guesses: [],
      gaps: [],
      conflicts: [],
      rounds: 0,
      skipped: [],
      held: [],
      pictures: false,
    },
  ];
  routes["POST /previews/1/write"] = () => [
    200,
    { written: 1, failed: [], lightroom: ["/pics/trip"], log: "L1" },
  ];
  routes["POST /log/L1/undo"] = () => [200, undoPreview("U1", "Undo: Words for a.jpg")];
  routes["POST /previews/U1/write"] = () => [200, { written: 1, failed: [], lightroom: [] }];
  routes["GET /tags"] = () => [
    200,
    { who: [], what: [{ tag: "penguin", pictures: 1 }], scene: [], keywords: [], people: [] },
  ];
};

/** Edits the alt text and writes it. */
const writeAlt = async (): Promise<void> => {
  press("a");
  fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), {
    target: { value: "A seal" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  fireEvent.click(await screen.findByRole("button", { name: "Write 1 change" }));
};

describe("editing", { tags: ["smoke"] }, () => {
  test("edits a picture from the inspector, reviews the write, and rereads the folder", async () => {
    withEdits();
    await openTrip();
    fireEvent.click(tile("a.jpg"));
    expect(screen.getByText(/^Canon EOS R8 #9012 · /)).toBeTruthy();
    expect(screen.getByText("The RAW's Lightroom sidecar says otherwise about alt.")).toBeTruthy();
    expect(screen.getByText("The RAW's Lightroom sidecar says otherwise about what.")).toBeTruthy();
    press("a");
    fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "A seal" } });
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    const review = await screen.findByRole("dialog", { name: "Words for a.jpg" });
    // Keys go to the review while it is open.
    press("?");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    const before = read("/folder");
    fireEvent.click(within(review).getByRole("button", { name: "Write 1 change" }));
    // The review closes, the editor too, and a toast says what the write did.
    expect(await screen.findByText("Words for a.jpg: wrote 1 file.")).toBeTruthy();
    expect(screen.getByText("In Lightroom, Read Metadata from Files in trip.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Alt" })).toBeNull();
    await waitFor(() => expect(read("/folder")).toBeGreaterThan(before));
    // Its Undo previews putting the old values back, then writes them.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const back = await screen.findByRole("dialog", { name: "Undo: Words for a.jpg" });
    expect(read("/log/L1/undo")).toBe(1);
    fireEvent.click(within(back).getByRole("button", { name: "Write 1 change" }));
    expect(await screen.findByText("Undo: Words for a.jpg: wrote 1 file.")).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Dismiss" })) fireEvent.click(b);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
    // A heading's button opens its editor, and closes it again.
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    expect(screen.getByRole("textbox", { name: "Alt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close words" }));
    expect(screen.queryByRole("textbox", { name: "Alt" })).toBeNull();
    press("a");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Alt" })).toBeNull();
  });

  test("says when a write failed in part, and why an undo failed", async () => {
    withEdits();
    routes["POST /previews/1/write"] = () => [
      200,
      { written: 2, failed: [{ file: "/pics/trip/b.jpg", error: "locked" }], lightroom: [] },
    ];
    await openTrip();
    fireEvent.click(tile("a.jpg"));
    await writeAlt();
    expect(await screen.findByText("Words for a.jpg: wrote 2 files, 1 failed.")).toBeTruthy();
    // With nothing logged, there is nothing to undo.
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    // Nor when the write changed the records, which only changing the tags back undoes.
    routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L0", records: true },
    ];
    await writeAlt();
    expect(await screen.findAllByText("Words for a.jpg: wrote 1 file.")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L1" },
    ];
    routes["POST /log/L1/undo"] = () => [400, { error: "that write is already undone" }];
    await writeAlt();
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("that write is already undone")).toBeTruthy();
  });

  test("shows the history, and previews an undo from it", async () => {
    withEdits();
    routes["GET /log"] = () => [
      200,
      [
        {
          id: "L3",
          at: "2026-12-17T21:10:00.000Z",
          title: "Rename what|a",
          files: 3,
          records: true,
        },
        { id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags for a.jpg", files: 1 },
        {
          id: "L1",
          at: "2026-12-16T20:05:00.000Z",
          title: "Words for a.jpg",
          files: 2,
          undoneBy: "L0",
        },
      ],
    ];
    routes["POST /log/L2/undo"] = () => [200, undoPreview("U2", "Undo: Tags for a.jpg")];
    await openTrip();
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    expect(await within(drawer).findByText("Tags for a.jpg")).toBeTruthy();
    expect(within(drawer).getByText(/2 files · undone/)).toBeTruthy();
    expect(
      within(drawer).getByText(/3 files · changed the records too, so no undo here/),
    ).toBeTruthy();
    expect(within(drawer).getAllByRole("heading", { level: 3 })).toHaveLength(2);
    // Keys go to the drawer while it is open.
    press("?");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    expect(within(drawer).getAllByRole("button", { name: "Undo" })).toHaveLength(1);
    fireEvent.click(within(drawer).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("dialog", { name: "Undo: Tags for a.jpg" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "History" })).getByRole("button", {
        name: "Close",
      }),
    );
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
  });

  test("says why an undo can't be previewed, in the history", async () => {
    withEdits();
    routes["GET /log"] = () => [
      200,
      [{ id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags for a.jpg", files: 1 }],
    ];
    routes["POST /log/L2/undo"] = () => [400, { error: "Tags for a.jpg was undone already" }];
    await openTrip();
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Undo" }));
    expect(await within(drawer).findByText("Tags for a.jpg was undone already")).toBeTruthy();
  });

  test("links gear to Toolkit, adds Lightroom's faces as Who, and picks a duplicate", async () => {
    withEdits();
    routes["GET /folder"] = () => [
      200,
      {
        ...TRIP,
        stacks: TRIP.stacks.map((s, n) =>
          n
            ? s
            : Object.assign({}, s, {
                gear: [
                  {
                    kind: "camera",
                    name: "EOS R8",
                    href: "https://markurtz.com/toolkit/#cameras-eos-r8",
                  },
                  { kind: "lens", name: "Odd 50mm" },
                ],
                faces: ["Ana", "Ben"],
              }),
        ),
        duplicates: [
          { fingerprint: "f1", files: ["/pics/trip2/z.jpg", "/pics/trip/c.jpg"] },
          { fingerprint: "f2", files: ["/pics/trip/gone.jpg", "/pics/trip/zz.jpg"] },
        ],
      },
    ];
    await openTrip();
    fireEvent.click(screen.getByRole("button", { name: "z.jpg, c.jpg: the same pixels" }));
    expect(pressed()).toEqual(["c.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "gone.jpg, zz.jpg: the same pixels" }));
    expect(pressed()).toEqual(["c.jpg"]);
    fireEvent.click(tile("a.jpg"));
    const gear = screen.getByRole("list", { name: "Gear" });
    expect(within(gear).getByRole("link", { name: "EOS R8" }).getAttribute("href")).toBe(
      "https://markurtz.com/toolkit/#cameras-eos-r8",
    );
    expect(within(gear).getByText("Odd 50mm").title).toBe(
      "Toolkit doesn't list it yet: a sync adds it",
    );
    expect(screen.getByText("Lightroom's faces name Ana, Ben.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add as Who" }));
    expect(await screen.findByRole("dialog", { name: "Who for a.jpg" })).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({
      title: "Who for a.jpg",
      edits: [{ files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], add: ["who|Ana", "who|Ben"] }],
    });
  });

  test("says why faces couldn't be added", async () => {
    withEdits();
    routes["GET /folder"] = () => [
      200,
      {
        ...TRIP,
        stacks: TRIP.stacks.map((s, n) => (n ? s : Object.assign({}, s, { faces: ["Ana"] }))),
      },
    ];
    routes["POST /edits"] = () => [400, { error: "a.jpg changed" }];
    // Ana goes by two paths already: each is offered, never a new flat one.
    routes["GET /tags"] = () => [
      200,
      {
        who: [
          { tag: "Family|Ana", pictures: 3 },
          { tag: "Friends|Ana", pictures: 1 },
        ],
        what: [],
        scene: [],
        keywords: [],
        people: [],
      },
    ];
    await openTrip();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(await screen.findByRole("button", { name: "Add as Family › Ana" }));
    expect(screen.getByRole("button", { name: "Add as Friends › Ana" })).toBeTruthy();
    expect(await screen.findByText("a.jpg changed")).toBeTruthy();
    expect(calls.findLast((c) => c.path === "/edits")?.body).toMatchObject({
      edits: [expect.objectContaining({ add: ["who|Family|Ana"] })],
    });
  });

  test("edits many pictures at once", async () => {
    withEdits();
    await openTrip();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Alt" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).placeholder).toBe(
      "Several values",
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit tags" }));
    expect(screen.getByRole("combobox", { name: "Add what" })).toBeTruthy();
  });

  test("shows the map and the timeline, finds tags, and filters for missing alt text", async () => {
    withEdits();
    await openTrip();
    const noAlt = screen.getByRole("button", { name: "No alt text" });
    fireEvent.click(noAlt);
    expect(count()).toBe("5 of 6");
    expect(noAlt.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(noAlt);
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByRole("region", { name: "Map" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    expect(screen.getByRole("region", { name: "Unknown camera" })).toBeTruthy();
    const details = screen
      .getByText("Tags", { selector: "summary" })
      .closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(await screen.findByRole("button", { name: "1" }));
    expect((screen.getByRole("searchbox", { name: "Search" }) as HTMLInputElement).value).toBe(
      "penguin",
    );
  });
});
