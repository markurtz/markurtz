// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Page edits: each edit to a layout, laying a list of them again over a page that changed, and
// the ids new sections and blocks get.
import { describe, expect, test } from "vitest";
import {
  applyEdit,
  blocksOf,
  EMPTY,
  type Editable,
  freeId,
  replay,
  slugOf,
} from "../../../../src/app/page/edits.ts";

/** A page with one section and three blocks, one of them tied to the section. */
const PAGE: Editable = {
  flow: "time",
  top: { layout: "behind", covers: [1] },
  intro: "Hello.",
  sections: [
    { id: "sea", title: "At sea", rule: { scene: ["Sea"] } },
    { id: "ice", rule: { what: ["Ice"] } },
  ],
  blocks: [
    { id: "note-1", type: "note", text: "Cold.", at: { before: 2 } },
    { id: "sea-text", type: "text", text: "Waves.", at: { start: "sea" } },
    {
      id: "sea-map",
      type: "place",
      places: { section: "sea" },
      look: "map-card",
      at: { end: "sea" },
    },
  ],
};

/** A layout's blocks, by id in order. */
const ids = (l: Editable): string[] => l.blocks.map((b) => b.id);

describe("page edits", { tags: ["smoke"] }, () => {
  test("change the top, its layout and covers, and take them away", () => {
    const set = applyEdit(PAGE, { op: "top", title: "Covers", covers: [3, 1] });
    expect(set.top).toEqual({ layout: "behind", covers: [3, 1] });
    const plain = applyEdit(set, { op: "top", title: "Plain", layout: "plain" });
    expect(plain.top).toEqual({ layout: "plain", covers: [3, 1] });
    const none = applyEdit(plain, { op: "top", title: "None", layout: null, covers: null });
    expect(none).not.toHaveProperty("top");
    expect(applyEdit(EMPTY, { op: "top", title: "Side", layout: "side" }).top).toEqual({
      layout: "side",
    });
  });

  test("change and take away the intro", () => {
    expect(applyEdit(PAGE, { op: "intro", title: "Intro", text: "Hi." }).intro).toBe("Hi.");
    expect(applyEdit(PAGE, { op: "intro", title: "No intro", text: null })).not.toHaveProperty(
      "intro",
    );
  });

  test("add, change, move and remove sections; a section's blocks go with it", () => {
    const added = applyEdit(PAGE, {
      op: "add-section",
      title: "Add",
      section: { id: "land", rule: { places: ["Ushuaia"] } },
      index: 0,
    });
    expect(added.sections.map((s) => s.id)).toEqual(["land", "sea", "ice"]);
    const last = applyEdit(PAGE, {
      op: "add-section",
      title: "Add",
      section: { id: "land", rule: { places: ["Ushuaia"] } },
    });
    expect(last.sections.map((s) => s.id)).toEqual(["sea", "ice", "land"]);
    expect(() =>
      applyEdit(PAGE, { op: "add-section", title: "Again", section: { id: "note-1" } }),
    ).toThrow('the page has a "note-1" already');
    const changed = applyEdit(PAGE, {
      op: "section",
      title: "Rename",
      id: "sea",
      set: { title: null, text: "Two days." },
    });
    expect(changed.sections[0]).toEqual({ id: "sea", text: "Two days.", rule: { scene: ["Sea"] } });
    expect(() => applyEdit(PAGE, { op: "section", title: "X", id: "nope", set: {} })).toThrow(
      'the page has no "nope" now',
    );
    const moved = applyEdit(PAGE, { op: "move-section", title: "Move", id: "ice", index: 0 });
    expect(moved.sections.map((s) => s.id)).toEqual(["ice", "sea"]);
    const far = applyEdit(PAGE, { op: "move-section", title: "Move", id: "sea", index: 9 });
    expect(far.sections.map((s) => s.id)).toEqual(["ice", "sea"]);
    expect(blocksOf(PAGE, "sea").map((b) => b.id)).toEqual(["sea-text", "sea-map"]);
    const gone = applyEdit(PAGE, { op: "remove-section", title: "Remove", id: "sea" });
    expect(gone.sections.map((s) => s.id)).toEqual(["ice"]);
    expect(gone.blocks.map((b) => b.id)).toEqual(["note-1"]);
  });

  test("add, change, move and remove blocks", () => {
    const added = applyEdit(PAGE, {
      op: "add-block",
      title: "Add",
      block: { id: "note-2", type: "note", text: "Hi.", at: { after: 1 } },
      index: 1,
    });
    expect(added.blocks.map((b) => b.id)).toEqual(["note-1", "note-2", "sea-text", "sea-map"]);
    const end = applyEdit(PAGE, {
      op: "add-block",
      title: "Add",
      block: { id: "note-2", type: "note", text: "Hi.", at: { after: 1 } },
    });
    expect(end.blocks.at(-1)?.id).toBe("note-2");
    const wide = applyEdit(PAGE, { op: "block", title: "W", id: "note-1", set: { width: 2 } });
    expect(wide.blocks[0]).toMatchObject({ width: 2 });
    const back = applyEdit(wide, { op: "block", title: "W", id: "note-1", set: { width: null } });
    expect(back.blocks[0]).not.toHaveProperty("width");
    const moved = applyEdit(PAGE, { op: "move-block", title: "Move", id: "sea-map", index: 0 });
    expect(moved.blocks.map((b) => b.id)).toEqual(["sea-map", "note-1", "sea-text"]);
    const low = applyEdit(PAGE, { op: "move-block", title: "Move", id: "note-1", index: -3 });
    expect(low.blocks.map((b) => b.id)).toEqual(["note-1", "sea-text", "sea-map"]);
    const gone = applyEdit(PAGE, { op: "remove-block", title: "Remove", id: "note-1" });
    expect(gone.blocks.map((b) => b.id)).toEqual(["sea-text", "sea-map"]);
  });

  test("edits laid again over a page that changed: what no longer fits is named", () => {
    const edits = [
      { op: "intro", title: "Intro", text: "New." },
      { op: "section", title: "Retitle ice", id: "ice", set: { title: "Ice" } },
    ] as const;
    expect(replay(PAGE, edits)).toEqual({
      layout: {
        ...PAGE,
        intro: "New.",
        sections: [PAGE.sections[0], { ...PAGE.sections[1], title: "Ice" }],
      },
      skipped: [],
    });
    const changed = { ...PAGE, sections: PAGE.sections.slice(0, 1) };
    const again = replay(changed, edits);
    expect(again.layout.intro).toBe("New.");
    expect(again.skipped).toEqual([{ edit: edits[1], why: 'the page has no "ice" now' }]);
  });

  test("new ids: a name's words, else a stem and the first number free", () => {
    expect(slugOf("Día at Sea, with the Penguins!")).toBe("dia-at-sea-with");
    expect(freeId(PAGE, "section", "At sea")).toBe("at-sea");
    expect(freeId(PAGE, "section", "Sea")).toBe("sea-1");
    expect(freeId(PAGE, "note")).toBe("note-2");
    expect(freeId(EMPTY, "note")).toBe("note-1");
    // A layout's own names (day-4, lead, rest) never become ids.
    expect(freeId(PAGE, "section", "Day 4")).toBe("day-4-1");
    expect(freeId(PAGE, "section", "rest")).toBe("rest-1");
    expect(freeId(PAGE, "section", "Day")).toBe("day");
    expect(freeId({ ...EMPTY, sections: [{ id: "day" }] }, "section", "Day")).toBe("section-1");
  });

  test("a written page keeps the blocks with no place ahead of those in a section", () => {
    const written: Editable = {
      flow: "written",
      sections: [{ id: "sea", title: "At sea" }],
      blocks: [
        { id: "hello", type: "text", text: "Hello." },
        { id: "waves", type: "text", text: "Waves.", at: { start: "sea" } },
      ],
    };
    const added = applyEdit(written, {
      op: "add-block",
      title: "Add",
      block: { id: "more", type: "note", text: "More." },
    });
    expect(ids(added)).toEqual(["hello", "more", "waves"]);
    const out = applyEdit(added, { op: "block", title: "Lead", id: "waves", set: { at: null } });
    expect(ids(out)).toEqual(["hello", "more", "waves"]);
    const into = applyEdit(added, {
      op: "block",
      title: "Into",
      id: "hello",
      set: { at: { end: "sea" } },
    });
    expect(ids(into)).toEqual(["more", "hello", "waves"]);
    // A block dragged into a section moves, then takes the section as its place.
    const dragged = applyEdit(
      applyEdit(added, { op: "move-block", title: "Down", id: "hello", index: 2 }),
      { op: "block", title: "Down", id: "hello", set: { at: { end: "sea" } } },
    );
    expect(ids(dragged)).toEqual(["more", "waves", "hello"]);
    // A page laid out by time keeps the order it is given.
    const timed = applyEdit(PAGE, {
      op: "add-block",
      title: "Add",
      block: { id: "end", type: "note", text: "End." },
    });
    expect(ids(timed).at(-1)).toBe("end");
  });
});
