// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The table: one row a picture; cells edited, filled down and pasted into as collected changes;
// columns chosen and ordered; the rows out as a sheet and back in.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Store } from "../../../../../src/page/store/store.ts";
import { LAYOUT_KEY } from "../../../../../src/page/views/table/columns.ts";
import {
  nothingTakes,
  openKept,
  withChanges,
  useSettledSaves,
} from "../../../../helpers/changes.ts";
import { ANT } from "../../../../helpers/page.ts";
import { press, useWindow, win, withEdits } from "../../../../helpers/window.ts";

useWindow();
useSettledSaves();

beforeEach(() => {
  localStorage.clear();
  withChanges();
});

/** The window on the table. */
const openTable = async (): Promise<Store> => {
  const store = await openKept();
  act(() => store.setView("table"));
  return store;
};

/** The grid. */
const grid = (): HTMLElement => screen.getByRole("table", { name: "Pictures as a table" });

/** A row by its picture's name. */
const row = (name: string): HTMLElement =>
  within(grid()).getByText(name).closest("tr") as HTMLElement;

/** A cell by its picture's name and column. */
const cell = (name: string, column: string): HTMLElement =>
  row(name).querySelector(`td[data-column="${column}"]`) as HTMLElement;

/** The headings shown, in order. */
const headings = (): string[] =>
  within(grid())
    .getAllByRole("columnheader")
    .map((h) => h.textContent ?? "");

/** Pastes text on the grid. */
const paste = (text: string, on: HTMLElement = grid()): void => {
  fireEvent.paste(on, { clipboardData: { getData: () => text } });
};

/** The titles of the changes collected. */
const titles = (store: Store): string[] => store.get().changes.map((c) => c.title);

describe("the rows", { tags: ["smoke"] }, () => {
  test("a picture on its folder's skip list was excluded by hand", async () => {
    const f = nothingTakes("f.jpg");
    const store = await openTable();
    act(() => store.setFilter({ only: [f.id] }));
    expect(cell("f.jpg", "location").textContent).toBe("Mac only");
    expect(cell("f.jpg", "selection").textContent).toBe("Excluded");
    expect(cell("f.jpg", "sync").textContent).toBe("Up to date");
  });

  test("list the pictures, their places and where they are; a click picks one", async () => {
    const store = await openTable();
    expect(within(grid()).getAllByRole("row")).toHaveLength(8);
    fireEvent.click(within(grid()).getByText("IMG_9.jpg"));
    expect(store.get().selected).toEqual(new Set([`${ANT}#9`]));
    expect(within(grid()).getByText("Ushuaia")).toBeTruthy();
    // Where it is, whether the album takes it, what the next Sync does, and its waiting marks.
    expect(within(grid()).queryByText("Public")).toBeNull();
    expect(cell("a.jpg", "thumb").querySelector("img")).toBeTruthy();
    expect(cell("IMG_9.jpg", "location").textContent).toBe("Site only");
    expect(cell("IMG_9.jpg", "selection").textContent).toBe("Included");
    expect(cell("IMG_9.jpg", "sync").textContent).toBe("Up to date");
    expect(cell("f.jpg", "sync").textContent).toBe("New");
    expect(cell("a.jpg", "marks").textContent).toBe("2Missing: place, time zone");
    expect(cell("e.jpg", "marks").querySelector(".mark-count")?.textContent).toBe("4");
    // Tags as chips, each its last part, its whole path in a tip.
    expect(cell("a.jpg", "what").querySelector(".cell-tag")?.textContent).toBe("penguin");
    // A thumbnail that won't load shows the small placeholder.
    fireEvent.error(cell("a.jpg", "thumb").querySelector("img") as HTMLImageElement);
    expect(cell("a.jpg", "thumb").querySelector(".no-preview.small")).toBeTruthy();
  });
});

describe("editing a cell", { tags: ["smoke"] }, () => {
  test("Enter keeps it and moves down; Tab moves right; Escape leaves it", async () => {
    const store = await openTable();
    fireEvent.doubleClick(cell("a.jpg", "alt"));
    const alt = screen.getByRole("textbox", { name: "Alt text of a.jpg" });
    expect((alt as HTMLInputElement).value).toBe("A penguin");
    fireEvent.change(alt, { target: { value: "A seal" } });
    fireEvent.keyDown(alt, { key: "Enter" });
    expect(titles(store)).toEqual(["Alt text: A seal for a.jpg"]);
    expect(store.get().selected).toEqual(new Set(["/pics/trip/b.jpg"]));
    expect(cell("b.jpg", "alt").dataset["cursor"]).toBe("true");
    expect(within(cell("a.jpg", "alt")).getByTitle("Changed")).toBeTruthy();
    fireEvent.keyDown(grid(), { key: "Enter" });
    const b = screen.getByRole("textbox", { name: "Alt text of b.jpg" });
    fireEvent.change(b, { target: { value: "Ice" } });
    fireEvent.keyDown(b, { key: "Tab" });
    expect(cell("b.jpg", "rating").dataset["cursor"]).toBe("true");
    expect(titles(store)).toHaveLength(2);
    fireEvent.keyDown(grid(), { key: "Enter" });
    const rating = screen.getByRole("textbox", { name: "Rating of b.jpg" });
    fireEvent.change(rating, { target: { value: "5" } });
    fireEvent.keyDown(rating, { key: "a" });
    fireEvent.keyDown(rating, { key: "Escape" });
    expect(titles(store)).toHaveLength(2);
    // Leaving the box keeps what was typed; the last row's Enter stays put.
    fireEvent.doubleClick(cell("f.jpg", "who"));
    const who = screen.getByRole("textbox", { name: "Who of f.jpg" });
    fireEvent.change(who, { target: { value: "Ana; Bo" } });
    fireEvent.blur(who);
    expect(titles(store).at(-1)).toBe("Who: Ana; Bo for f.jpg");
    fireEvent.doubleClick(cell("f.jpg", "town"));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Town of f.jpg" }), { key: "Enter" });
    expect(titles(store)).toHaveLength(3);
    // A column that isn't a fact isn't edited.
    fireEvent.doubleClick(cell("f.jpg", "name"));
    expect(screen.queryByRole("textbox", { name: "Name of f.jpg" })).toBeNull();
  });
});

describe("the keys", { tags: ["smoke"] }, () => {
  test("arrows move the cursor and pick, Shift adds the range; edges stay", async () => {
    const store = await openTable();
    fireEvent.keyDown(grid(), { key: "ArrowRight" });
    expect(cell("a.jpg", "thumb").dataset["cursor"]).toBe("true");
    fireEvent.keyDown(grid(), { key: "ArrowLeft" });
    expect(cell("a.jpg", "thumb").dataset["cursor"]).toBe("true");
    fireEvent.keyDown(grid(), { key: "ArrowUp" });
    fireEvent.keyDown(grid(), { key: "ArrowRight" });
    expect(cell("a.jpg", "name").dataset["cursor"]).toBe("true");
    fireEvent.keyDown(grid(), { key: "Enter" });
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.keyDown(grid(), { key: "ArrowDown" });
    expect(store.get().selected).toEqual(new Set(["/pics/trip/b.jpg"]));
    fireEvent.keyDown(grid(), { key: "ArrowDown", shiftKey: true });
    expect(store.get().selected.size).toBe(2);
    fireEvent.keyDown(grid(), { key: "x" });
    // Keys typed in a box inside are the box's.
    const inner = document.createElement("input");
    grid().append(inner);
    fireEvent.keyDown(inner, { key: "ArrowDown" });
    expect(store.get().selected.size).toBe(2);
  });

  test("gives way to the empty state when the filters leave no rows", async () => {
    const store = await openTable();
    act(() => store.setFilter({ words: "nothing has this" }));
    expect(screen.queryByRole("table", { name: "Pictures as a table" })).toBeNull();
    expect(screen.getByText("No pictures match these filters.")).toBeTruthy();
  });
});

describe("filling down and pasting", { tags: ["smoke"] }, () => {
  test("⌘D fills the cursor's column from the first row picked to the rest", async () => {
    const store = await openTable();
    fireEvent.click(cell("a.jpg", "title"));
    fireEvent.click(cell("b.jpg", "title"), { shiftKey: true });
    fireEvent.click(cell("c.jpg", "title"), { shiftKey: true });
    fireEvent.keyDown(grid(), { key: "d", metaKey: true });
    expect(titles(store)).toEqual(["Title: Title of a.jpg for 2 pictures"]);
    fireEvent.click(screen.getByRole("button", { name: "Fill down" }));
    expect(titles(store)).toHaveLength(1);
  });

  test("says what fill down needs", async () => {
    await openTable();
    fireEvent.click(cell("a.jpg", "title"));
    fireEvent.keyDown(grid(), { key: "D", ctrlKey: true });
    expect(
      await screen.findByText("Pick a cell to fill from, then the rows below it to fill."),
    ).toBeTruthy();
  });

  test("a value pastes onto every row picked, a block from the cursor down", async () => {
    const store = await openTable();
    paste("ignored");
    expect(titles(store)).toEqual([]);
    fireEvent.click(cell("a.jpg", "town"));
    fireEvent.click(cell("b.jpg", "town"), { metaKey: true });
    paste("Ushuaia\n");
    expect(titles(store)).toEqual(["Town: Ushuaia for 2 pictures"]);
    act(() => store.clear());
    fireEvent.click(cell("c.jpg", "title"));
    act(() => store.clear());
    paste("Alone");
    expect(titles(store).at(-1)).toBe("Title: Alone for c.jpg");
    paste("T1\tA1\tx\r\nT2\tA2\nT3\nT4\nT5\nT6\nT7\nT8");
    expect(titles(store)).toContain("Alt text: A1 for c.jpg");
    expect(titles(store)).toContain("Title: T2 for IMG_9.jpg");
    const rated = titles(store).length;
    fireEvent.click(cell("c.jpg", "rating"));
    paste("9");
    expect(await screen.findByText('c.jpg: Rating "9" is not 0 to 5 stars.')).toBeTruthy();
    expect(titles(store)).toHaveLength(rated);
    fireEvent.click(cell("c.jpg", "name"));
    const before = titles(store).length;
    paste("Name");
    expect(titles(store)).toHaveLength(before);
    // A paste into a box inside is the box's.
    const inner = document.createElement("input");
    grid().append(inner);
    paste("x", inner);
    expect(titles(store)).toHaveLength(before);
  });
});

describe("the menu", { tags: ["smoke"] }, () => {
  test("shows, hides and orders columns, kept between launches", async () => {
    await openTable();
    const menu = screen.getByRole("list", { name: "Columns" });
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Zone" }));
    expect(headings()).not.toContain("Zone");
    fireEvent.click(within(menu).getByRole("button", { name: "Move Taken later" }));
    // A hidden column is passed over.
    expect(headings().slice(5, 8)).toEqual(["Marks", "Town", "Taken"]);
    fireEvent.click(within(menu).getByRole("button", { name: "Move Name earlier" }));
    expect(headings()[0]).toBe("Name");
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "")).toMatchObject({
      hidden: ["zone"],
    });
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Zone" }));
    expect(headings()).toContain("Zone");
    fireEvent.click(screen.getByRole("button", { name: "Every column" }));
    expect(headings()[0]).toBe("Picture");
  });

  test("exports the rows shown as CSV or YAML", async () => {
    const texts: string[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          blobs.push(blob);
          void blob.text().then((t) => texts.push(t));
          return "blob:x";
        },
        revokeObjectURL: (url: string) => revoked.push(url),
      }),
    );
    const revoked: string[] = [];
    const blobs: Blob[] = [];
    const later = vi.spyOn(globalThis, "setTimeout");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue();
    await openTable();
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    fireEvent.click(screen.getByRole("button", { name: "Export YAML" }));
    await waitFor(() => expect(texts).toHaveLength(2));
    expect(click).toHaveBeenCalledTimes(2);
    // The address outlives the click, for Safari: it goes a minute later.
    expect(revoked).toEqual([]);
    for (const [run, ms] of later.mock.calls) if (ms === 60_000) (run as () => void)();
    expect(revoked).toEqual(["blob:x", "blob:x"]);
    // The CSV says it is UTF-8, twice: in its type, and with a byte-order mark.
    const sheet = blobs.find((b) => b.type.startsWith("text/csv")) as Blob;
    expect(sheet.type).toBe("text/csv;charset=utf-8");
    expect([...new Uint8Array(await sheet.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = texts.find((t) => t.startsWith("file,")) as string;
    expect(csv.split("\r\n")[0]).toBe(
      "file,name,location,selection,sync,taken,zone,town,who,what,scene,title,alt,rating,headline,caption",
    );
    expect(csv).toContain(
      "/pics/trip/a.jpg,a.jpg,Mac and site,Included,Up to date,2024-12-28T09:00:00,,,,penguin",
    );
    expect(csv).toContain("IMG_9.jpg,IMG_9.jpg");
    expect(texts.find((t) => t.startsWith("- file:"))).toContain("name: a.jpg");
  });
});

/** Chooses a file for the import. */
const choose = (name: string, text: string | undefined): void => {
  const input = screen.getByLabelText("Import a sheet");
  fireEvent.change(input, {
    target: { files: text === undefined ? [] : [new File([text], name)] },
  });
};

describe("importing a sheet", { tags: ["smoke"] }, () => {
  test("collects a change for each value that differs, one for the same value on many", async () => {
    const store = await openTable();
    choose(
      "trip.csv",
      "file,name,alt,title,status\n/pics/trip/a.jpg,a.jpg,A seal,Title of a.jpg,Public\n,b.jpg,A seal,x,\nIMG_9.jpg,,Ice,y,\n,nope.jpg,z,,\n",
    );
    expect(
      await screen.findByText("trip.csv: 3 changes collected; 1 row matches no picture here."),
    ).toBeTruthy();
    // IMG_9.jpg has that alt text already.
    expect(titles(store)).toEqual([
      "Alt text: A seal for 2 pictures",
      "Title: x for b.jpg",
      "Title: y for IMG_9.jpg",
    ]);
  });

  test("leaves a fact for a blank cell, clears it for a lone dash, and takes headlines and captions", async () => {
    const store = await openTable();
    choose(
      "trip.csv",
      "name,title,headline,caption\na.jpg, - ,,\nb.jpg,,On the ice,A long caption\nIMG_9.jpg\n",
    );
    expect(await screen.findByText("trip.csv: 3 changes collected.")).toBeTruthy();
    expect(titles(store)).toEqual([
      "Title: clear for a.jpg",
      "Headline: On the ice for b.jpg",
      "Caption: A long caption for b.jpg",
    ]);
  });

  test("reads YAML, and says when a file can't be read", async () => {
    const store = await openTable();
    choose("trip.yaml", "- name: a.jpg\n  who: [Ana, Bo]\n  rating: 4\n");
    expect(await screen.findByText("trip.yaml: 2 changes collected.")).toBeTruthy();
    expect(titles(store)).toEqual(["Who: Ana; Bo for a.jpg", "Rating: 4 for a.jpg"]);
    choose("trip.yaml", "- name: a.jpg\n  rating: 3\n");
    expect(await screen.findByText("trip.yaml: 1 change collected.")).toBeTruthy();
    choose("trip.txt", "x");
    expect(await screen.findByText("trip.txt: a sheet is a .csv or .yaml file")).toBeTruthy();
    choose("bad.yml", "just: text");
    expect(await screen.findByText("bad.yml: the sheet isn't a list of rows")).toBeTruthy();
    choose("none.csv", undefined);
    choose("two.csv", "name,alt\nnope.jpg,x\nnone.jpg,y\n");
    expect(
      await screen.findByText("two.csv: 0 changes collected; 2 rows match no picture here."),
    ).toBeTruthy();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Edits a.jpg's alt text in the table and reviews the changes. */
const reviewAlt = async (): Promise<void> => {
  fireEvent.doubleClick(cell("a.jpg", "alt"));
  const alt = screen.getByRole("textbox", { name: "Alt text of a.jpg" });
  fireEvent.change(alt, { target: { value: "A seal" } });
  fireEvent.keyDown(alt, { key: "Enter" });
  fireEvent.click(
    within(document.querySelector(".table-bar") as HTMLElement).getByRole("button", {
      name: "Save edits…",
    }),
  );
};

describe("writing the changes", { tags: ["smoke"] }, () => {
  test("reviews them, writes them, and undoes the write from its toast", async () => {
    withEdits();
    await openTable();
    await reviewAlt();
    const review = await screen.findByRole("dialog", { name: "Edits to 1 picture" });
    // Keys go to the review while it is open.
    press("?");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    fireEvent.click(within(review).getByRole("button", { name: "Save 1 edit" }));
    expect(await screen.findByText("Edits to 1 picture: wrote 1 file.")).toBeTruthy();
    expect(screen.getByText("In Lightroom, Read Metadata from Files in trip.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const back = await screen.findByRole("dialog", { name: "Undo: Words for a.jpg" });
    fireEvent.click(within(back).getByRole("button", { name: "Save 1 edit" }));
    expect(await screen.findByText("Undo: Words for a.jpg: wrote 1 file.")).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Dismiss" })) fireEvent.click(b);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  test("says when a write failed in part, and why an undo failed", async () => {
    withEdits();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 2, failed: [{ file: "/pics/trip/b.jpg", error: "locked" }], lightroom: [] },
    ];
    await openTable();
    await reviewAlt();
    fireEvent.click(await screen.findByRole("button", { name: "Save 1 edit" }));
    expect(await screen.findByText("Edits to 1 picture: wrote 2 files, 1 failed.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L0", records: true },
    ];
    fireEvent.click(
      within(document.querySelector(".table-bar") as HTMLElement).getByRole("button", {
        name: "Save edits…",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Save 1 edit" }));
    expect(await screen.findAllByText("Edits to 1 picture: wrote 1 file.")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L1" },
    ];
    win.routes["POST /log/L1/undo"] = () => [400, { error: "that write is already undone" }];
    fireEvent.click(
      within(document.querySelector(".table-bar") as HTMLElement).getByRole("button", {
        name: "Save edits…",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Save 1 edit" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("that write is already undone")).toBeTruthy();
  });
});
