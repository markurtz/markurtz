// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import {
  chooseFiltered,
  countsOf,
  type Staged,
  ticked,
} from "../../../../../src/site/panel/pictures/stages.ts";
import { WORKSPACE_WORDS as W } from "../../../../../src/site/panel/pictures/words.ts";

const BAR = { pick: "all", view: "grid", sort: "day" } as const;

/** The group Save originals puts an edit in. */
const kind = (edit: Parameters<typeof W.editKind>[0]["edit"]) => W.editKind({ edit });

describe("the stages' sums", { tags: ["smoke"] }, () => {
  test("Choose narrows by its tick filter, stars, a tag, a person, a camera, a folder or a search", () => {
    expect(chooseFiltered(BAR)).toBe(false);
    expect(chooseFiltered({ ...BAR, pick: "ticked" })).toBe(true);
    expect(chooseFiltered({ ...BAR, stars: 0 })).toBe(true);
    for (const key of ["tag", "person", "camera", "folder", "search"] as const)
      expect(chooseFiltered({ ...BAR, [key]: "x" })).toBe(true);
  });

  test("Fill in has the ticked pictures alone", () => {
    const on = { state: { on: true } } as unknown as Staged;
    const off = { state: { on: false } } as unknown as Staged;
    expect(ticked([on, off])).toEqual([on]);
  });

  test("Fill in counts a picture with nothing asked but a guess as a guess", () => {
    const x = {
      picture: { id: "a", where: "local", facts: {} },
      state: { on: true, canTick: true, lives: "here", needs: [] },
    } as unknown as Staged;
    const guesses = new Map([["a", { place: { how: "guess" } }]]) as unknown as Parameters<
      typeof countsOf
    >[1];
    expect(countsOf([x], guesses)).toMatchObject({ guesses: 1, needs: 0 });
  });

  test("Save originals groups its edits by what they change", () => {
    expect(kind({ add: ["what|Seal"] })).toBe("Tags");
    expect(kind({ set: { alt: "Ice" } })).toBe("Words");
    expect(kind({ clear: ["caption"] })).toBe("Words");
    expect(kind({ set: { taken: "2024-12-24 10:00:00" } })).toBe("Times");
    expect(kind({ set: { town: "Ushuaia" } })).toBe("Places");
    expect(kind({})).toBe("Other edits");
  });
});
