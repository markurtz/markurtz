// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Each kind of row's editor, as parts register them.
import { describe, expect, test } from "vitest";
import {
  addFoot,
  addRowCardPart,
  addScreen,
  editorOf,
  editRows,
  footOf,
  menuOf,
  rowCardPartsOf,
  screenOf,
  settingsOf,
} from "../../../../src/site/panel/registry.ts";

/** An editor that draws nothing. */
const Editor = () => null;

describe("row editors", { tags: ["smoke"] }, () => {
  test("a registered kind has its editor; others have none", () => {
    editRows(["text", "note"], Editor);
    expect(editorOf("text")).toBe(Editor);
    expect(editorOf("note")).toBe(Editor);
    expect(editorOf("gear")).toBeUndefined();
  });
});

describe("the head's menu and the foot", { tags: ["smoke"] }, () => {
  test("screens list by order, then name; the same id replaces; feet list by order", () => {
    addScreen({ id: "b", name: "Beta", order: 2, Screen: Editor });
    addScreen({ id: "z", name: "Zed", order: 1, Screen: Editor });
    addScreen({ id: "a", name: "Alpha", order: 2, Screen: Editor });
    addScreen({ id: "b", name: "Bravo", order: 2, Screen: Editor });
    expect(menuOf().map((s) => s.name)).toEqual(["Zed", "Alpha", "Bravo"]);
    expect(screenOf("a")?.name).toBe("Alpha");
    expect(screenOf("none")).toBeUndefined();
    addFoot({ id: "y", order: 2, Part: Editor });
    addFoot({ id: "x", order: 1, Part: Editor });
    expect(footOf().map((f) => f.id)).toEqual(["x", "y"]);
  });
});

describe("the screens Settings lists", { tags: ["smoke"] }, () => {
  test("only those marked, by order then name", () => {
    addScreen({ id: "s2", name: "Tags", order: 6, menu: false, settings: true, Screen: Editor });
    addScreen({ id: "s1", name: "Places", order: 5, menu: false, settings: true, Screen: Editor });
    addScreen({ id: "s3", name: "Faces", order: 6, menu: false, settings: true, Screen: Editor });
    expect(settingsOf().map((s) => s.name)).toEqual(["Places", "Faces", "Tags"]);
    expect(menuOf().some((s) => s.id === "s1")).toBe(false);
  });
});

describe("parts on a row's card", { tags: ["smoke"] }, () => {
  test("list by order, for the kinds of row they name", () => {
    addRowCardPart({ id: "b", order: 2, kinds: ["media"], Part: Editor });
    addRowCardPart({ id: "a", order: 1, kinds: ["media", "place"], Part: Editor });
    expect(rowCardPartsOf("media").map((p) => p.id)).toEqual(["a", "b"]);
    expect(rowCardPartsOf("place").map((p) => p.id)).toEqual(["a"]);
    expect(rowCardPartsOf("text")).toEqual([]);
  });
});
