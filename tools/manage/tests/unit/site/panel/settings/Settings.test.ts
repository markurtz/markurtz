// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Settings: each list of labels with the pages that use each value, renamed, merged, added to and
// taken from; and the weights, by ingredient.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as api from "../../../../../src/site/panel/api.ts";
import { addScreen, type ToolProps } from "../../../../../src/site/panel/registry.ts";
import { Settings } from "../../../../../src/site/panel/settings/Settings.tsx";

vi.mock("../../../../../src/site/panel/api.ts", async (real) => ({
  ...(await real<typeof api>()),
  readLabels: vi.fn<typeof api.readLabels>(),
  readSettings: vi.fn<typeof api.readSettings>(),
  changeLabel: vi.fn<typeof api.changeLabel>(),
  writeSettings: vi.fn<typeof api.writeSettings>(),
}));

const LABELS: api.Labels = {
  stamp: "s1",
  lists: [
    {
      list: "software.kind",
      values: [
        { value: "library", words: "library", pages: ["/a/", "/b/"] },
        { value: "tool", words: "tool", pages: ["/c/"] },
        { value: "app", words: "App", pages: [] },
      ],
    },
  ],
};
const SETTINGS: api.SiteFile = { raw: { labels: {}, weights: { flour: 120 } }, stamp: "s1" };

const go = vi.fn<ToolProps["go"]>();

/** A screen that draws nothing. */
const Screen = () => null;

/** Settings, read, with the software kinds open. */
const open = async (drawn = false) => {
  if (!drawn) render(createElement(Settings, { changed: 0, go }));
  const list = await screen.findByRole("button", { name: /Software kind/ });
  expect(list.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(list);
  expect(list.getAttribute("aria-expanded")).toBe("true");
  return list;
};

beforeEach(() => {
  vi.mocked(api.readLabels).mockResolvedValue(LABELS);
  vi.mocked(api.readSettings).mockResolvedValue(SETTINGS);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
});

/** Settings drawn anew with the open lists kept as given: whether Software kind is open. */
const openWith = async (kept: string): Promise<string | null> => {
  sessionStorage.setItem("manage:open-lists", kept);
  cleanup();
  render(createElement(Settings, { changed: 0, go }));
  return (await screen.findByRole("button", { name: /Software kind/ })).getAttribute(
    "aria-expanded",
  );
};

describe("Settings' labels", { tags: ["smoke"] }, () => {
  test("say they are reading, then show each value with its pages", async () => {
    render(createElement(Settings, { changed: 0, go }));
    expect(screen.getByText("Reading the settings…")).toBeTruthy();
    await open(true);
    expect(screen.getByText("2 pages")).toBeTruthy();
    expect(screen.getByText("1 page")).toBeTruthy();
    expect(screen.getByText("app · No pages")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove: library" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: "Remove: library" }).title).toBe(
      "Still on a page: rename or merge it instead.",
    );
  });

  test("stay open across the site's reload, and closed once closed", async () => {
    const list = await open();
    cleanup();
    render(createElement(Settings, { changed: 0, go }));
    const again = await screen.findByRole("button", { name: /Software kind/ });
    expect(again.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(again);
    cleanup();
    render(createElement(Settings, { changed: 0, go }));
    expect(
      (await screen.findByRole("button", { name: /Software kind/ })).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(list.isConnected).toBe(false);
    // A broken note, or one that isn't a list, opens none.
    expect(await openWith("{")).toBe("false");
    expect(await openWith('"x"')).toBe("false");
  });

  test("rename a value, saying on how many pages, and merge one into a value there", async () => {
    vi.mocked(api.changeLabel).mockResolvedValue({ ok: true, file: { ...LABELS, changed: 1 } });
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Rename: tool" }));
    const box = screen.getByRole("textbox", { name: "Rename: tool" });
    expect(document.activeElement).toBe(box);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveProperty("disabled", true);
    fireEvent.change(box, { target: { value: "utility " } });
    fireEvent.click(save);
    expect(await screen.findByText("Renamed tool to utility, on 1 page.")).toBeTruthy();
    expect(api.changeLabel).toHaveBeenLastCalledWith("s1", "software.kind", {
      from: "tool",
      to: "utility ",
    });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Rename: tool" })).toBeNull());
    vi.mocked(api.changeLabel).mockResolvedValue({ ok: true, file: { ...LABELS, changed: 0 } });
    fireEvent.click(screen.getByRole("button", { name: "Rename: app" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rename: app" }), {
      target: { value: "library" },
    });
    fireEvent.submit(screen.getByRole("textbox", { name: "Rename: app" }));
    expect(await screen.findByText("Merged app into library.")).toBeTruthy();
  });

  test("close a rename on Cancel or Escape, writing nothing", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Rename: tool" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename: tool" }));
    const box = screen.getByRole("textbox", { name: "Rename: tool" });
    fireEvent.keyDown(box, { key: "a" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Rename: tool" })).toBeNull();
    // The focus goes back to the button the box came from, not to the page.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename: tool" }));
    expect(api.changeLabel).not.toHaveBeenCalled();
  });

  test("add a value and take out one no page uses", async () => {
    vi.mocked(api.changeLabel).mockResolvedValue({ ok: true, file: { ...LABELS, changed: 0 } });
    await open();
    const add = screen.getByRole("textbox", { name: "New label, Software kind" });
    fireEvent.change(add, { target: { value: "models" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0] as HTMLElement);
    await waitFor(() => expect(add).toHaveProperty("value", ""));
    expect(api.changeLabel).toHaveBeenLastCalledWith("s1", "software.kind", { add: "models" });
    // What it says is that it is done, not the name of a button.
    expect(screen.getByText("Saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove: app" }));
    await waitFor(() =>
      expect(api.changeLabel).toHaveBeenLastCalledWith("s1", "software.kind", { drop: "app" }),
    );
  });

  test("say why a change was refused, and read again after a clash", async () => {
    vi.mocked(api.changeLabel)
      .mockResolvedValueOnce({ ok: false, clash: false, message: "app is on 1 page" })
      .mockResolvedValueOnce({ ok: false, clash: true, message: "changed" });
    await open();
    const add = screen.getByRole("textbox", { name: "New label, Software kind" });
    fireEvent.change(add, { target: { value: "x" } });
    fireEvent.submit(add);
    expect(await screen.findByText("app is on 1 page")).toBeTruthy();
    expect(add).toHaveProperty("value", "x");
    fireEvent.click(screen.getByRole("button", { name: "Rename: tool" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rename: tool" }), {
      target: { value: "y" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/changed outside the Site manager/)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Rename: tool" })).toBeTruthy();
    await waitFor(() => expect(api.readLabels).toHaveBeenCalledTimes(2));
  });
});

describe("Settings' weights", { tags: ["smoke"] }, () => {
  test("show grams by ingredient, and add and take one out", async () => {
    vi.mocked(api.writeSettings).mockResolvedValue({ ok: true, file: SETTINGS });
    render(createElement(Settings, { changed: 0, go }));
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("rowheader", { name: "flour" })).toBeTruthy();
    const name = screen.getByRole("textbox", { name: "New ingredient" });
    const grams = screen.getByRole("textbox", { name: "Grams in a cup" });
    const add = screen.getAllByRole("button", { name: "Add" }).at(-1) as HTMLElement;
    fireEvent.click(add);
    expect(screen.getByRole("alert").textContent).toBe("Give the ingredient's name.");
    fireEvent.change(name, { target: { value: " Sugar " } });
    fireEvent.click(add);
    expect(screen.getByRole("alert").textContent).toBe("Grams in one cup, above 0, such as 120.");
    // A bad number says why, and its box takes the focus.
    fireEvent.change(grams, { target: { value: "x" } });
    fireEvent.click(add);
    expect(api.writeSettings).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(grams);
    expect(grams.getAttribute("aria-invalid")).toBe("true");
    // One already listed is never written over: it says so, and its row takes the focus.
    fireEvent.change(name, { target: { value: "Flour" } });
    fireEvent.change(grams, { target: { value: "100" } });
    fireEvent.click(add);
    expect(screen.getByRole("alert").textContent).toBe(
      "flour is already here, at 120 g: take it out first to change it.",
    );
    expect(document.activeElement).toBe(within(table).getByRole("rowheader", { name: "flour" }));
    expect(grams.getAttribute("aria-invalid")).toBeNull();
    fireEvent.change(name, { target: { value: " Sugar " } });
    // A thousands comma, or a comma beside a point, is asked again: it would save 1.2.
    for (const thousands of ["1,200", "1,200.5"]) {
      fireEvent.change(grams, { target: { value: thousands } });
      fireEvent.click(add);
      expect(screen.getByRole("alert").textContent).toBe("Grams in one cup, above 0, such as 120.");
    }
    expect(api.writeSettings).not.toHaveBeenCalled();
    fireEvent.change(grams, { target: { value: "200,5" } });
    fireEvent.click(add);
    await waitFor(() =>
      expect(api.writeSettings).toHaveBeenLastCalledWith("s1", [
        { path: ["weights", "sugar"], value: 200.5 },
      ]),
    );
    fireEvent.change(name, { target: { value: " Sugar " } });
    fireEvent.change(grams, { target: { value: "200" } });
    fireEvent.click(add);
    await waitFor(() => expect(name).toHaveProperty("value", ""));
    expect(api.writeSettings).toHaveBeenLastCalledWith("s1", [
      { path: ["weights", "sugar"], value: 200 },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: flour" }));
    await waitFor(() =>
      expect(api.writeSettings).toHaveBeenLastCalledWith("s1", [
        { path: ["weights", "flour"], value: undefined },
      ]),
    );
  });

  test("say why a weight was refused, read again after a clash, and keep what was typed", async () => {
    vi.mocked(api.readSettings).mockResolvedValue({ raw: null, stamp: "s1" });
    vi.mocked(api.writeSettings)
      .mockResolvedValueOnce({ ok: false, clash: false, message: "no place" })
      .mockResolvedValueOnce({ ok: false, clash: true, message: "changed" });
    render(createElement(Settings, { changed: 0, go }));
    const name = await screen.findByRole("textbox", { name: "New ingredient" });
    fireEvent.change(name, { target: { value: "oats" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Grams in a cup" }), {
      target: { value: "90" },
    });
    fireEvent.submit(name);
    expect(await screen.findByText("no place")).toBeTruthy();
    fireEvent.submit(name);
    expect(await screen.findByText(/changed outside the Site manager/)).toBeTruthy();
    expect(name).toHaveProperty("value", "oats");
  });
});

describe("Settings' sections", { tags: ["smoke"] }, () => {
  test("name each list by its form field, and leave out Pictures with nothing in it", async () => {
    vi.mocked(api.readLabels).mockResolvedValue({
      stamp: "s1",
      lists: [
        { list: "software.lang", field: "Languages", values: [] },
        { list: "orgs", field: "Organization", values: [] },
        ...LABELS.lists,
      ],
    });
    render(createElement(Settings, { changed: 0, go }));
    await screen.findByRole("heading", { name: "Site labels" });
    const lists = screen.getAllByRole("button", { expanded: false }).map((b) => b.textContent);
    expect(lists).toEqual(["Software: Languages 0", "Organization 0", "Software kind 3"]);
    const index = screen.getByRole("navigation", { name: "On this page" });
    expect(
      within(index)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Site labels", "Recipes"]);
  });
});

describe("Settings read", { tags: ["smoke"] }, () => {
  test("say why they can't be, read again as the site changes, and nothing once gone", async () => {
    vi.mocked(api.readLabels).mockRejectedValueOnce(new Error("down"));
    const view = render(createElement(Settings, { changed: 0, go }));
    expect(await screen.findByText("down")).toBeTruthy();
    vi.mocked(api.readLabels).mockRejectedValueOnce("odd");
    view.rerender(createElement(Settings, { changed: 1, go }));
    expect(await screen.findByText("odd")).toBeTruthy();
    view.rerender(createElement(Settings, { changed: 2, go }));
    expect(await screen.findByRole("heading", { name: "Site labels" })).toBeTruthy();
    cleanup();
    const late = Promise.withResolvers<api.Labels>();
    vi.mocked(api.readLabels).mockReturnValueOnce(late.promise);
    render(createElement(Settings, { changed: 0, go })).unmount();
    late.resolve(LABELS);
    const fail = Promise.withResolvers<api.Labels>();
    vi.mocked(api.readLabels).mockReturnValueOnce(fail.promise);
    render(createElement(Settings, { changed: 0, go })).unmount();
    fail.reject(new Error("late"));
    await Promise.resolve();
    expect(screen.queryByText("late")).toBeNull();
  });
});

describe("Settings' other screens", { tags: ["smoke"] }, () => {
  test("list after its own, in order, each stepping to its screen", async () => {
    addScreen({ id: "history", name: "History", order: 1, Screen });
    addScreen({
      id: "pages",
      name: "Client pages",
      order: 11,
      menu: false,
      settings: true,
      Screen,
    });
    addScreen({ id: "library", name: "Library", order: 10, menu: false, settings: true, Screen });
    render(createElement(Settings, { changed: 0, go }));
    // Pictures comes first, in the index and on the page.
    const index = await screen.findByRole("navigation", { name: "On this page" });
    expect(
      within(index)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Pictures", "Site labels", "Recipes"]);
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["Pictures", "Site labels", "Recipes"]);
    fireEvent.click(within(index).getByRole("button", { name: "Recipes" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Recipes" }));
    const more = screen.getByRole("region", { name: "Pictures" });
    const rows = within(more).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual(["Library", "Client pages"]);
    fireEvent.click(rows[1] as HTMLElement);
    expect(go).toHaveBeenCalledWith({ name: "tool", tool: "pages" });
  });
});
