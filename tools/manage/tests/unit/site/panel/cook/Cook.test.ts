// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Cooklang row: typed and colored, written after a pause, Add weight for cups the metric
// switch can't weigh, and Import for a pasted recipe.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as api from "../../../../../src/site/panel/api.ts";
import { Cook } from "../../../../../src/site/panel/cook/Cook.tsx";
import { CookCard, stepsOf } from "../../../../../src/site/panel/cook/CookCard.tsx";
import { countsOf } from "../../../../../src/site/panel/cook/cooklang.ts";
import { type Dock, DockContext } from "../../../../../src/site/panel/kit/dock.ts";
import type { Row } from "../../../../../src/site/panel/api.ts";
import type { Screen } from "../../../../../src/site/panel/state.ts";
import { PAUSE_MS } from "../../../../../src/site/panel/fields/typed.tsx";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";

vi.mock("../../../../../src/site/panel/api.ts", async (real) => ({
  ...(await real<typeof api>()),
  readCook: vi.fn<typeof api.readCook>(),
  readSettings: vi.fn<typeof api.readSettings>(),
  writeCook: vi.fn<typeof api.writeCook>(),
  writeSettings: vi.fn<typeof api.writeSettings>(),
}));

const TEXT = "Mix @flour{2%cups} with @milk{1%cup} in a #bowl{}.\n";
const FILE: api.CookFile = {
  address: "/lab/recipes/biscuits/",
  file: "lab/recipes/biscuits/recipe.cook",
  which: "recipe",
  text: TEXT,
  stamp: "c1",
};
const SETTINGS: api.SiteFile = { raw: { labels: {}, weights: { flour: 120 } }, stamp: "s1" };

const PAGE: api.PageView = {
  address: FILE.address,
  folder: "lab/recipes/biscuits",
  file: "lab/recipes/biscuits/page.yaml",
  stamp: "p1",
  title: "Biscuits",
  summary: "",
  kind: "recipe",
  doc: { title: "Biscuits" },
  rows: [{ id: "cook", kind: "cook", text: "recipe" }],
};

const props = (): EditorProps => ({
  page: PAGE,
  row: PAGE.rows[0] as EditorProps["row"],
  save: vi.fn<EditorProps["save"]>(),
  typing: undefined,
  onTyping: vi.fn<EditorProps["onTyping"]>(),
});

/** The recipe's box, once read. */
const box = () => screen.findByLabelText<HTMLTextAreaElement>("Recipe in Cooklang");

beforeEach(() => {
  vi.mocked(api.readCook).mockResolvedValue(FILE);
  vi.mocked(api.readSettings).mockResolvedValue(SETTINGS);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("the Cooklang row", { tags: ["smoke"] }, () => {
  test("says it is reading, then shows the recipe colored by part", async () => {
    const view = render(createElement(Cook, props()));
    expect(screen.getByText("Reading the recipe…")).toBeTruthy();
    expect((await box()).value).toBe(TEXT);
    const colored = [...view.container.querySelectorAll("pre.cook-colors span")].map(
      (s) => `${s.className}:${s.textContent}`,
    );
    expect(colored).toEqual([
      "cook-ingredient:@flour{2%cups}",
      "cook-ingredient:@milk{1%cup}",
      "cook-cookware:#bowl{}",
    ]);
  });

  test("keeps the colors under the words as the box scrolls", async () => {
    const view = render(createElement(Cook, props()));
    const text = await box();
    text.scrollTop = 40;
    fireEvent.scroll(text);
    expect((view.container.querySelector("pre.cook-colors") as HTMLElement).scrollTop).toBe(40);
  });

  test("writes after a pause, over the version the last write left, and says why one failed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.writeCook)
      .mockResolvedValueOnce({ ok: true, file: { ...FILE, text: "Bake.\n", stamp: "c2" } })
      .mockResolvedValueOnce({
        ok: false,
        clash: true,
        message: "x",
        file: { ...FILE, stamp: "c3" },
      })
      .mockResolvedValueOnce({ ok: false, clash: false, message: "disk full" });
    render(createElement(Cook, props()));
    const text = await box();
    fireEvent.change(text, { target: { value: "Bake." } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    await waitFor(() =>
      expect(api.writeCook).toHaveBeenLastCalledWith(FILE.address, "c1", "Bake."),
    );
    fireEvent.change(text, { target: { value: "Bake well." } });
    fireEvent.blur(text);
    expect((await screen.findByRole("alert")).textContent).toMatch(/changed outside/);
    expect(api.writeCook).toHaveBeenLastCalledWith(FILE.address, "c2", "Bake well.");
    expect(text.value).toBe("Bake well.");
    fireEvent.change(text, { target: { value: "Bake better." } });
    fireEvent.blur(text);
    expect(await screen.findByText("disk full")).toBeTruthy();
    expect(api.writeCook).toHaveBeenLastCalledWith(FILE.address, "c3", "Bake better.");
    // The same words again write nothing.
    fireEvent.change(text, { target: { value: TEXT } });
    fireEvent.blur(text);
    await Promise.resolve();
    expect(api.writeCook).toHaveBeenCalledTimes(3);
  });

  test("says why the recipe can't be read, and reads nothing once gone", async () => {
    vi.mocked(api.readCook).mockRejectedValue(new Error("no file"));
    render(createElement(Cook, props()));
    expect(await screen.findByText("no file")).toBeTruthy();
    cleanup();
    vi.mocked(api.readCook).mockRejectedValue("odd");
    render(createElement(Cook, props()));
    expect(await screen.findByText("odd")).toBeTruthy();
    cleanup();
    const fail = Promise.withResolvers<api.CookFile>();
    vi.mocked(api.readCook).mockReturnValue(fail.promise);
    render(createElement(Cook, props())).unmount();
    fail.reject(new Error("late"));
    cleanup();
    const done = Promise.withResolvers<api.CookFile>();
    vi.mocked(api.readCook).mockReturnValue(done.promise);
    render(createElement(Cook, props())).unmount();
    done.resolve(FILE);
    await Promise.resolve();
    expect(screen.queryByText("late")).toBeNull();
  });

  test("a guide is named so, with no weights or import", async () => {
    vi.mocked(api.readCook).mockResolvedValue({
      ...FILE,
      which: "guide",
      text: "Cut @oak{1%cup}.",
    });
    render(createElement(Cook, props()));
    expect(await screen.findByLabelText("Guide in Cooklang")).toBeTruthy();
    expect(screen.queryByText("Can't weigh in metric")).toBeNull();
    expect(screen.queryByRole("button", { name: "Import a recipe" })).toBeNull();
  });
});

describe("Add weight", { tags: ["smoke"] }, () => {
  test("lists the cups with no grams, and writes the grams given into site.yaml", async () => {
    vi.mocked(api.writeSettings)
      .mockResolvedValueOnce({
        ok: false,
        clash: true,
        message: "site.yaml changed",
        file: { ...SETTINGS, stamp: "s2" },
      })
      .mockResolvedValueOnce({ ok: false, clash: false, message: "no place" })
      .mockResolvedValueOnce({
        ok: true,
        file: { raw: { weights: { flour: 120, milk: 240 } }, stamp: "s3" },
      });
    render(createElement(Cook, props()));
    await box();
    expect(screen.getByText("milk")).toBeTruthy();
    expect(screen.queryByText("flour")).toBeNull();
    const add = screen.getByRole("button", { name: "Add weight" });
    fireEvent.click(add);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Give the grams in one cup, such as 120.",
    );
    const grams = screen.getByLabelText<HTMLInputElement>("Grams in a cup of milk");
    fireEvent.change(grams, { target: { value: "-1" } });
    fireEvent.click(add);
    expect(api.writeSettings).not.toHaveBeenCalled();
    fireEvent.change(grams, { target: { value: "240" } });
    fireEvent.click(add);
    expect(await screen.findByText("site.yaml changed")).toBeTruthy();
    expect(api.writeSettings).toHaveBeenLastCalledWith("s1", [
      { path: ["weights", "milk"], value: 240 },
    ]);
    fireEvent.click(add);
    expect(await screen.findByText("no place")).toBeTruthy();
    expect(api.writeSettings).toHaveBeenLastCalledWith("s2", expect.anything());
    fireEvent.click(add);
    await waitFor(() => expect(screen.queryByText("Can't weigh in metric")).toBeNull());
  });

  test("writes a weight under the name in lower case, as Settings keeps them", async () => {
    vi.mocked(api.readCook).mockResolvedValue({ ...FILE, text: "Mix @Whole Milk{1%cup}." });
    vi.mocked(api.writeSettings).mockResolvedValue({ ok: false, clash: false, message: "no" });
    render(createElement(Cook, props()));
    await box();
    fireEvent.change(screen.getByLabelText("Grams in a cup of Whole Milk"), {
      target: { value: "240" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    await screen.findByText("no");
    expect(api.writeSettings).toHaveBeenLastCalledWith("s1", [
      { path: ["weights", "whole milk"], value: 240 },
    ]);
  });

  test("shows nothing when every cup is weighed, or the settings have no weights", async () => {
    vi.mocked(api.readSettings).mockResolvedValue({ raw: null, stamp: "s1" });
    vi.mocked(api.readCook).mockResolvedValue({ ...FILE, text: "Mix @salt{1%tsp}." });
    render(createElement(Cook, props()));
    await box();
    expect(screen.queryByText("Can't weigh in metric")).toBeNull();
  });
});

describe("Import", { tags: ["smoke"] }, () => {
  test("turns a pasted recipe into Cooklang, previewed, and writes it in place of the recipe", async () => {
    vi.mocked(api.writeCook).mockResolvedValue({
      ok: true,
      file: { ...FILE, text: "x", stamp: "c2" },
    });
    render(createElement(Cook, props()));
    await box();
    fireEvent.click(screen.getByRole("button", { name: "Import a recipe" }));
    const use = screen.getByRole("button", { name: "Replace the recipe with this" });
    expect(use).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Paste a recipe"), {
      target: { value: "Ingredients\n2 cups flour\nSteps\nMix the flour." },
    });
    expect(screen.getByText("As Cooklang")).toBeTruthy();
    fireEvent.click(use);
    await waitFor(() =>
      expect(api.writeCook).toHaveBeenCalledWith(FILE.address, "c1", "Mix the @flour{2%cups}.\n"),
    );
    expect(screen.queryByLabelText("Paste a recipe")).toBeNull();
  });

  test("keeps the recipe's facts at the top in place of the import's", async () => {
    const facts = "---\nservings: 8\ncuisine: American\n---\n\n";
    vi.mocked(api.readCook).mockResolvedValue({ ...FILE, text: `${facts}${TEXT}` });
    vi.mocked(api.writeCook).mockResolvedValue({ ok: true, file: { ...FILE, stamp: "c2" } });
    render(createElement(Cook, props()));
    await box();
    fireEvent.click(screen.getByRole("button", { name: "Import a recipe" }));
    fireEvent.change(screen.getByLabelText("Paste a recipe"), {
      target: { value: "Serves 4\nIngredients\n2 cups flour\nSteps\nMix the flour." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Replace the recipe with this" }));
    await waitFor(() =>
      expect(api.writeCook).toHaveBeenCalledWith(
        FILE.address,
        "c1",
        `${facts}Mix the @flour{2%cups}.\n`,
      ),
    );
  });

  test("says Use this for an empty recipe, and closes on Cancel", async () => {
    vi.mocked(api.readCook).mockResolvedValue({ ...FILE, text: "" });
    render(createElement(Cook, props()));
    await box();
    fireEvent.click(screen.getByRole("button", { name: "Import a recipe" }));
    expect(screen.getByRole("button", { name: "Use this" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Import a recipe" })).toBeTruthy();
  });
});

const card = (dock: Dock) => {
  const go = vi.fn<(screen: Screen) => void>();
  render(
    createElement(
      DockContext,
      { value: dock },
      createElement(CookCard, { page: PAGE, row: PAGE.rows[0] as Row, go }),
    ),
  );
  return go;
};

describe("the recipe's card", { tags: ["smoke"] }, () => {
  test("says when a later read fails, and shows the recipe again when one works", async () => {
    vi.mocked(api.readCook).mockResolvedValue(FILE);
    const go = vi.fn<(screen: Screen) => void>();
    const drawn = (stamp: string) =>
      createElement(
        DockContext,
        { value: "panel" as Dock },
        createElement(CookCard, { page: { ...PAGE, stamp }, row: PAGE.rows[0] as Row, go }),
      );
    const view = render(drawn("s1"));
    await screen.findByRole("button");
    vi.mocked(api.readCook).mockRejectedValue(new Error("The tool stopped"));
    view.rerender(drawn("s2"));
    expect((await screen.findByRole("alert")).textContent).toBe("The tool stopped");
    vi.mocked(api.readCook).mockResolvedValue(FILE);
    view.rerender(drawn("s3"));
    await screen.findByRole("button");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("counts its ingredients and steps; past its facts, each tip and heading left out", () => {
    const text =
      "---\nservings: 4\n---\n\n= Dough\nMix @flour{2%cups} and @salt.\n> Cold butter.\n\nBake in a #pan{} with more @flour.\n";
    expect(countsOf(text)).toEqual({ ingredients: 2, steps: 2 });
    expect(stepsOf(text)).toBe(
      "= Dough\nMix @flour{2%cups} and @salt.\n> Cold butter.\n\nBake in a #pan{} with more @flour.\n",
    );
    expect(countsOf("")).toEqual({ ingredients: 0, steps: 0 });
  });

  test("at Panel it says what it holds; wider it shows the text; either opens the editor", async () => {
    const go = card("panel");
    const row = await screen.findByRole("button", { name: /recipe\.cook/ });
    expect(row.textContent).toContain("2 ingredients · 1 step");
    fireEvent.click(row);
    expect(go).toHaveBeenCalledWith({ name: "row", row: "cook" });
    cleanup();
    const wide = card("wide");
    fireEvent.click(await screen.findByRole("button", { name: "recipe.cook" }));
    expect(wide).toHaveBeenCalledWith({ name: "row", row: "cook" });
    expect(screen.getByText(/2 ingredients/)).toBeTruthy();
  });

  test("an empty recipe says so; one that can't be read says why", async () => {
    vi.mocked(api.readCook).mockResolvedValue({ ...FILE, text: "" });
    card("wide");
    expect((await screen.findByRole("button", { name: /recipe\.cook/ })).textContent).toContain(
      "Empty",
    );
    cleanup();
    vi.mocked(api.readCook).mockRejectedValue(new Error("gone"));
    card("panel");
    expect(await screen.findByText("gone")).toBeTruthy();
  });
});
