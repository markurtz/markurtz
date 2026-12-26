// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import {
  chooseFiltered,
  countsOf,
  folderOf,
  passesChoose,
  type Staged,
  ticked,
} from "../../../../../src/site/panel/pictures/stages.ts";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { folderWords } from "../../../../../src/site/panel/pictures/Bar.tsx";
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

/** A picture with this file and these What tags. */
const filed = (file: string, what: readonly string[] = []): Picture =>
  ({
    id: file,
    where: "local",
    facts: { who: [], what, scene: [], keywords: [] },
    stack: { files: [{ file, name: file }] },
  }) as unknown as Picture;

describe("folders and searches", { tags: ["sanity"] }, () => {
  test("a picture's folder is its file's; a file with no folder in its path has none", () => {
    expect(folderOf(filed("/f/day/a.jpg"))).toBe("/f/day");
    expect(folderOf(filed("/a.jpg"))).toBe("/");
    expect(folderOf(filed("a.jpg"))).toBeUndefined();
    expect(folderOf({ id: "x", facts: {} } as unknown as Picture)).toBeUndefined();
  });

  test("two folders with one name are told apart by the folder each is in", () => {
    const all = ["/DriveA/Day1", "/DriveB/Day1", "/DriveB/Day2", "/Day1"];
    expect(folderWords("/DriveA/Day1", all)).toBe("DriveA/Day1");
    expect(folderWords("/DriveB/Day1", all)).toBe("DriveB/Day1");
    expect(folderWords("/DriveB/Day2", all)).toBe("Day2");
    // Nothing above it to say: its own name.
    expect(folderWords("/Day1", all)).toBe("Day1");
    expect(folderWords("/", ["/"])).toBe("/");
  });

  test("a search finds a tag by any level of its path, not its last name alone", () => {
    const x = {
      picture: filed("/f/a.jpg", ["Animals|Penguin"]),
      state: { on: true },
    } as unknown as Staged;
    expect(passesChoose(x, { ...BAR, search: "animals" })).toBe(true);
    expect(passesChoose(x, { ...BAR, search: "animals penguin" })).toBe(true);
    expect(passesChoose(x, { ...BAR, search: "seal" })).toBe(false);
  });
});
