// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The window against a stand-in server: picking an album, the five views, picking pictures, the
// keys, the filters, the dev switch, the folds, the dock, the tools, news, and editing through the
// selection panel and the one review.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Shell } from "../../../../src/page/shell/Shell.tsx";
import type { Store } from "../../../../src/page/store/store.ts";
import {
  ANT,
  type Call,
  FakeEvents,
  fakeBrowser,
  job,
  albumRoutes,
  type Routes,
  showWith,
  testStore,
  tidyPage,
  TRIP_MEDIA,
} from "../../../helpers/page.ts";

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
  routes = albumRoutes();
  calls = fakeBrowser(routes);
});

afterEach(tidyPage);

/** The window, open on the trip album unless told. */
const open = async (album: string | null = ANT): Promise<Store> => {
  const store = testStore(album ?? undefined);
  showWith(store, createElement(Shell));
  if (album === ANT) await waitFor(() => tile("a.jpg"));
  return store;
};

/** Nothing to do, till a promise gives its resolve. */
const nothing = (): void => undefined;

/** Opens the Tools menu. */
const menu = (): HTMLElement => {
  fireEvent.click(screen.getByRole("button", { name: "Tools" }));
  return screen.getByRole("menu", { name: "Tools" });
};

/** A tile by its name. */
const tile = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(".tile")].find(
    (t) => t.querySelector(".name")?.textContent === name,
  );
  if (!found) throw new Error(`no tile ${name}`);
  return found;
};

/** The names of the pressed tiles. */
const pressed = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".tile[aria-pressed=true]")].map(
    (t) => t.querySelector(".name")?.textContent ?? "",
  );

/** What the count beside the filters says. */
const count = (): string | null | undefined => document.querySelector(".count")?.textContent;

/** How many times the page called a path. */
const read = (path: string): number => calls.filter((c) => c.path === path).length;

const press = (key: string, more: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(globalThis.window, { key, ...more });
};

describe("opening", { tags: ["smoke"] }, () => {
  test("asks for an album first, and picks one from the drop-down by section", async () => {
    const store = await open(null);
    expect(screen.getByText("Pick an album.")).toBeTruthy();
    expect(screen.getByText("markurtz media")).toBeTruthy();
    const picker = screen.getByRole("region", { name: "Albums" });
    expect(await within(picker).findByRole("heading", { name: "Albums" })).toBeTruthy();
    expect(within(picker).getByRole("heading", { name: "Client galleries" })).toBeTruthy();
    expect(within(picker).getByRole("heading", { name: "Local only" })).toBeTruthy();
    expect(within(picker).getByTitle("Needs you")).toBeTruthy();
    // The search box leaves the albums whose name or path has the words.
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "clients/" } });
    expect(within(picker).queryByRole("heading", { name: "Albums" })).toBeNull();
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(within(picker).getByRole("button", { name: /^Antarctica/ }));
    expect(store.get().album).toBe(ANT);
    expect(screen.queryByRole("region", { name: "Albums" })).toBeNull();
    await waitFor(() => tile("a.jpg"));
    expect(calls.find((c) => c.path === "/albums/media")?.query).toEqual({ id: ANT });
  });

  test("shows the album: its cover, kind, status counts and folders", async () => {
    const store = await open();
    const column = screen.getByRole("navigation", { name: "Album" });
    expect(within(column).getByRole("button", { name: "Antarctica" })).toBeTruthy();
    expect(within(column).getByText("Album · Live · 4")).toBeTruthy();
    expect(column.querySelector(".album-cover")?.getAttribute("src")).toBe(
      `/api/albums/thumb?album=${encodeURIComponent(ANT)}&entry=1`,
    );
    // A cover the cloud can't show is hidden, not shown broken.
    fireEvent.error(column.querySelector(".album-cover") as HTMLElement);
    expect((column.querySelector(".album-cover") as HTMLImageElement).hidden).toBe(true);
    expect(within(column).getByText("Offline")).toBeTruthy();
    expect(within(column).getByText("Connected")).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: /^Public/ }));
    expect(store.get().filter.status).toBe("public");
    expect(count()).toBe("2 of 7");
    // The drop-down opens again from the album's name, and closes.
    fireEvent.click(within(column).getByRole("button", { name: "Antarctica" }));
    expect(screen.getByRole("region", { name: "Albums" })).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: "Antarctica" }));
    expect(screen.queryByRole("region", { name: "Albums" })).toBeNull();
  });

  test("says why an album can't be read, has nothing yet, or reads still", async () => {
    let gate = nothing;
    routes["GET /albums/media"] = async () => {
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

  test("an album with no pictures yet, and a loose folder, which has no cloud side", async () => {
    await open("/pics/loose");
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "loose" })).toBeTruthy();
  });

  test("says when the albums can't be listed", async () => {
    routes["GET /albums"] = () => [500, { error: "no records" }];
    await open(null);
    expect(await screen.findByText("no records")).toBeTruthy();
  });
});

describe("the views", { tags: ["smoke"] }, () => {
  test("gallery by day, single, table, map and timeline, by button and by key", async () => {
    const store = await open();
    expect(screen.getByRole("heading", { name: /No time/ })).toBeTruthy();
    expect(tile("IMG_9.jpg").querySelector("img")?.style.backgroundImage).toContain("data:");
    expect(within(tile("b.jpg")).getByText("Changed")).toBeTruthy();
    expect(within(tile("d.jpg")).getByText("New")).toBeTruthy();
    // A day's heading picks its day.
    fireEvent.click(document.querySelector(".day h2 button") as HTMLElement);
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
    // Double clicking a tile opens it alone.
    fireEvent.doubleClick(tile("b.jpg"));
    expect(store.get().view).toBe("single");
    const single = document.querySelector(".single") as HTMLElement;
    expect(within(single).getByText("b.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "The picture after" }));
    expect(within(single).getByText("c.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    expect(within(single).getByText("a.jpg")).toBeTruthy();
    expect(screen.getByRole("button", { name: "The picture before" })).toHaveProperty(
      "disabled",
      true,
    );
    press("3");
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(8);
    fireEvent.click(within(table).getByText("IMG_9.jpg"));
    expect(store.get().selected).toEqual(new Set([`${ANT}#9`]));
    expect(within(table).getByText("Ushuaia")).toBeTruthy();
    expect(within(table).getAllByText("Cloud only")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByRole("region", { name: "Map" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    expect(screen.getByRole("region", { name: "Unknown camera" })).toBeTruthy();
    press("1");
    expect(store.get().view).toBe("gallery");
  });

  test("single shows nothing with nothing shown, and the last picture has no after", async () => {
    const store = await open();
    store.setView("single");
    store.focus(`${ANT}#9`);
    store.setSide("now");
    // On the site now: the pictures not sent yet aren't there.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "The picture after" })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "The picture after" })).toHaveProperty(
      "disabled",
      true,
    );
    act(() => store.setFilter({ words: "nothing has this" }));
    expect(document.querySelector(".single")).toBeNull();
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

describe("picking", { tags: ["smoke"] }, () => {
  test("with clicks: one, toggled, a range; the bar counts and clears", async () => {
    await open();
    expect(screen.getByRole("region", { name: "In view" })).toBeTruthy();
    fireEvent.click(tile("a.jpg"));
    expect(pressed()).toEqual(["a.jpg"]);
    expect(screen.getByText("A penguin")).toBeTruthy();
    expect(screen.queryByRole("toolbar", { name: "Selection" })).toBeNull();
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    expect(pressed()).toEqual(["a.jpg", "c.jpg"]);
    fireEvent.click(tile("c.jpg"), { ctrlKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    fireEvent.click(tile("d.jpg"), { shiftKey: true });
    // A range runs from the last picture picked or toggled.
    expect(pressed()).toEqual(["a.jpg", "c.jpg", "IMG_9.jpg", "d.jpg"]);
    const bar = screen.getByRole("toolbar", { name: "Selection" });
    expect(within(bar).getByText("4 selected")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Clear" }));
    expect(pressed()).toEqual([]);
  });

  test("a picture only the cloud has shows the cloud's facts", async () => {
    await open();
    fireEvent.click(tile("IMG_9.jpg"));
    const panel = screen.getByRole("complementary", { name: "Picked" });
    expect(within(panel).getByText("Ushuaia")).toBeTruthy();
    expect(within(panel).getByText("2024-12-28 12:00:00")).toBeTruthy();
    expect(within(panel).queryByText("country")).toBeNull();
  });

  test("In view picks every picture of one place", async () => {
    await open();
    const view = screen.getByRole("region", { name: "In view" });
    expect(within(view).getByText("7")).toBeTruthy();
    fireEvent.click(within(view).getByRole("button", { name: /^Local only/ }));
    expect(pressed()).toEqual(["c.jpg", "d.jpg", "e.jpg", "f.jpg"]);
  });
});

describe("keys", { tags: ["smoke"] }, () => {
  test("fold the sides, show the shortcuts, find the search box, and Esc clears", async () => {
    const store = await open();
    const shell = document.querySelector(".shell") as HTMLElement;
    press("[");
    expect(shell.dataset["left"]).toBe("rail");
    expect(document.querySelector(".album-rail img")?.getAttribute("alt")).toBe("Antarctica");
    expect(document.querySelector(".album-rail .attention")?.textContent).toBe("1");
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
    press("2");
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
    expect(store.get().view).toBe("gallery");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
  });
});

describe("filters", { tags: ["smoke"] }, () => {
  test("by words, status and missing alt text", async () => {
    await open();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "Ushuaia" },
    });
    expect(count()).toBe("1 of 7");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "local" },
    });
    expect(count()).toBe("2 of 7");
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "" },
    });
    const noAlt = screen.getByRole("button", { name: "No alt text" });
    fireEvent.click(noAlt);
    expect(count()).toBe("5 of 7");
    expect(noAlt.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(noAlt);
    expect(count()).toBe("7");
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
    expect(calls.find((c) => c.path === "/dev")?.body).toEqual({ dev: true });
    await waitFor(() => expect(read("/albums/media")).toBeGreaterThan(albums));
  });
});

describe("the dock", { tags: ["smoke"] }, () => {
  test("counts changes, warnings, jobs and history, each opening its drawer", async () => {
    const store = await open();
    act(() => store.addChange({ id: "c1", title: "Who: add Ana", pictures: ["x"], edit: {} }));
    const dock = document.querySelector(".dock") as HTMLElement;
    const changes = within(dock).getByRole("button", { name: /^Changes/ });
    expect(changes.textContent).toBe("Changes1");
    fireEvent.click(changes);
    const drawer = screen.getByRole("region", { name: "Changes" });
    expect(within(drawer).getByText("Who: add Ana")).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Drop" }));
    expect(store.get().changes).toEqual([]);
    fireEvent.click(changes);
    expect(screen.queryByRole("region", { name: "Changes" })).toBeNull();

    const warnings = within(dock).getByRole("button", { name: /^Warnings/ });
    expect(warnings.textContent).toBe("Warnings5");
    fireEvent.click(warnings);
    const listed = screen.getByRole("region", { name: "Warnings" });
    for (const w of [
      "/drive/trip isn't there: is its drive plugged in?",
      "e.jpg: an export with no original",
      `gone.jpg: ${ANT} has it, no folder here does`,
      "g.jpg and h.jpg may be one picture",
      "z.jpg, c.jpg: the same pixels",
    ])
      expect(within(listed).getByText(w)).toBeTruthy();

    fireEvent.click(within(dock).getByRole("button", { name: /^Jobs/ }));
    expect(screen.getByText("Nothing running.")).toBeTruthy();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "running", "a.jpg") });
      FakeEvents.tell({ type: "job", job: job(2, "failed", "no exiftool") });
    });
    expect(within(dock).getByRole("button", { name: /^Jobs/ }).textContent).toBe("Jobs1");
    expect(screen.getByText("1 of 2 · a.jpg")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Stop" })[0] as HTMLElement);
    await waitFor(() => expect(read("/jobs/1/stop")).toBe(1));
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
    const shown = routes["GET /albums/media"] as Routes[string];
    let free = nothing;
    const gate = new Promise<void>((done) => {
      free = done;
    });
    routes["GET /albums/media"] = async (call) => {
      await gate;
      return shown(call);
    };
    const before = read("/albums/media");
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await waitFor(() => expect(read("/albums/media")).toBe(before + 1));
    act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
    await new Promise((done) => setTimeout(done, 20));
    expect(read("/albums/media")).toBe(before + 1);
    routes["GET /albums/media"] = shown;
    free();
    await waitFor(() => expect(read("/albums/media")).toBe(before + 2));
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

/** The routes an edit takes: its preview, its write, its undo, and the tags. */
const withEdits = (): void => {
  routes["POST /edits"] = ({ body }) => [
    200,
    {
      ...undoPreview("1", (body as { title: string }).title),
      changes: [
        { file: "/pics/trip/a.jpg", field: "alt", from: "A penguin", to: "A seal", key: "k" },
      ],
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

/** Edits the picked picture's alt text and writes it. */
const writeAlt = async (): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "A seal" } });
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  fireEvent.click(await screen.findByRole("button", { name: "Write 1 change" }));
};

describe("editing", { tags: ["smoke"] }, () => {
  test("edits a picture from the panel, reviews the write, and undoes it from its toast", async () => {
    withEdits();
    await open();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "A seal" } });
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    const review = await screen.findByRole("dialog", { name: "Words for a.jpg" });
    // Keys go to the review while it is open.
    press("?");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    fireEvent.click(within(review).getByRole("button", { name: "Write 1 change" }));
    expect(await screen.findByText("Words for a.jpg: wrote 1 file.")).toBeTruthy();
    expect(screen.getByText("In Lightroom, Read Metadata from Files in trip.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const back = await screen.findByRole("dialog", { name: "Undo: Words for a.jpg" });
    fireEvent.click(within(back).getByRole("button", { name: "Write 1 change" }));
    expect(await screen.findByText("Undo: Words for a.jpg: wrote 1 file.")).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Dismiss" })) fireEvent.click(b);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  test("says when a write failed in part, and why an undo failed", async () => {
    withEdits();
    routes["POST /previews/1/write"] = () => [
      200,
      { written: 2, failed: [{ file: "/pics/trip/b.jpg", error: "locked" }], lightroom: [] },
    ];
    await open();
    fireEvent.click(tile("a.jpg"));
    await writeAlt();
    expect(await screen.findByText("Words for a.jpg: wrote 2 files, 1 failed.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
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
      [{ id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags for a.jpg", files: 1 }],
    ];
    routes["POST /log/L2/undo"] = () => [200, undoPreview("U2", "Undo: Tags for a.jpg")];
    await open();
    const dock = document.querySelector(".dock") as HTMLElement;
    fireEvent.click(within(dock).getByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("dialog", { name: "Undo: Tags for a.jpg" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(dock).getByRole("button", { name: /^Jobs/ }));
    const jobs = screen.getByRole("region", { name: "Jobs" });
    fireEvent.click(within(jobs).getByRole("button", { name: "History" }));
    const again = await screen.findByRole("dialog", { name: "History" });
    fireEvent.click(within(again).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
  });

  test("edits many pictures at once, and shows the map's pictures picked", async () => {
    withEdits();
    await open();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).placeholder).toBe(
      "Several values",
    );
    press("4");
    expect(screen.getByRole("region", { name: "Map" })).toBeTruthy();
  });
});

describe("tools", { tags: ["smoke"] }, () => {
  test("the menu opens each tool in a drawer; Tags finds a tag", async () => {
    withEdits();
    routes["GET /faces"] = () => [200, []];
    routes["GET /hosts"] = () => [200, []];
    routes["GET /sheets"] = () => [200, []];
    const store = await open();
    fireEvent.click(within(menu()).getByRole("menuitem", { name: "Tags" }));
    const tags = screen.getByRole("dialog", { name: "Tags" });
    const details = tags.querySelector("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(await within(tags).findByRole("button", { name: "1" }));
    expect(store.get().filter.words).toBe("penguin");
    fireEvent.click(within(tags).getByRole("button", { name: "Close" }));
    for (const name of ["Faces", "Sheets", "Hosts"]) {
      fireEvent.click(within(menu()).getByRole("menuitem", { name }));
      const drawer = screen.getByRole("dialog", { name: new RegExp(name, "i") });
      fireEvent.click(within(drawer).getAllByRole("button", { name: "Close" })[0] as HTMLElement);
      expect(screen.queryByRole("dialog", { name: new RegExp(name, "i") })).toBeNull();
    }
    // Tools close the menu again; a second press closes it unused.
    menu();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("Sheets waits for a folder here", async () => {
    routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        title: "Lee",
        kind: "gallery",
        draft: true,
        count: 0,
        attached: [],
        id: "studio/clients/lee",
      },
    ];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.getByRole("menuitem", { name: "Sheets" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Gallery · Draft · 0")).toBeTruthy();
  });
});
