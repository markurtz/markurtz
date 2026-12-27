// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The words editor on its own: its toolbar's marks, and the held marks under it.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { PageView, Row } from "../../../../../src/site/panel/api.ts";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";
import { WordsEditor } from "../../../../../src/site/panel/structure/editors.tsx";

afterEach(cleanup);

const ROW: Row = { id: "body.0", kind: "text", text: "" };

/** A page of the site's own, with one row. */
const pageOf = (data: unknown, address = "/about/"): PageView =>
  ({
    address,
    folder: address === "/" ? "" : "about",
    kind: address === "/" ? "home" : "about",
    stamp: "s1",
    title: "T",
    summary: "",
    rows: [ROW],
    doc: { body: [data] },
  }) as unknown as PageView;

/** Draws the editor over some words, and gives their box. */
const draw = (words: string): HTMLTextAreaElement => {
  cleanup();
  const props = {
    page: pageOf({ text: words }),
    row: ROW,
    save: () => undefined,
    onTyping: () => undefined,
  };
  render(createElement(WordsEditor, props as unknown as EditorProps));
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Words" });
};

/** Some words with a toolbar mark put on what is selected, and what is selected then. */
const marked = (words: string, start: number, end: number, mark: string) => {
  const box = draw(words);
  box.setSelectionRange(start, end);
  fireEvent.click(screen.getByRole("button", { name: mark }));
  return [box.value, box.selectionStart, box.selectionEnd];
};

describe("the toolbar's marks", { tags: ["sanity"] }, () => {
  test("go round the words selected, or before each line, which stay selected", () => {
    expect(marked("a b", 2, 3, "Bold")).toEqual(["a **b**", 4, 5]);
    expect(marked("a", 0, 1, "Link")).toEqual(["[a](https://)", 1, 2]);
    expect(marked("x\ny", 2, 3, "List")).toEqual(["x\n- y", 2, 5]);
  });

  test("a list made at the very start of the words starts there", () => {
    expect(marked("Milk\nEggs", 0, 9, "List")[0]).toBe("- Milk\n- Eggs");
  });
});

/** Some words once the first button of this name is pressed. */
const pressed = (words: string, name: string): string => {
  const box = draw(words);
  fireEvent.click(screen.getByRole("button", { name }));
  return box.value;
};

describe("held marks", { tags: ["sanity"] }, () => {
  const WORDS = "Built ⟦in 2020⟧ here [confirm the year].";

  test("are each listed, a guess with its Remove", () => {
    draw(WORDS);
    const list = screen
      .getAllByRole("listitem")
      .map((item) => [
        item.querySelector("mark")?.textContent,
        [...item.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")),
      ]);
    expect(list).toEqual([
      ["⟦in 2020⟧", ["Confirm in 2020", "Remove in 2020"]],
      ["[confirm the year]", ["Confirm the year"]],
    ]);
  });

  test("a guess's words are kept or taken out, with one space where it was", () => {
    expect(pressed(WORDS, "Confirm in 2020")).toBe("Built in 2020 here [confirm the year].");
    expect(pressed(WORDS, "Remove in 2020")).toBe("Built here [confirm the year].");
  });

  test("a note to confirm is named by what it asks, by itself where it asks nothing", () => {
    expect(pressed("Built [confirm: 2020 or 2021].", "Confirm 2020 or 2021")).toBe("Built.");
    expect(pressed("Built [confirm].", "Confirm [confirm]")).toBe("Built.");
  });
});
