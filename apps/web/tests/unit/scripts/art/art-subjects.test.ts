// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The table of the drawings' scripts: which subjects have one, and loading them.
import { afterEach, describe, expect, test } from "vitest";
import type { Drawing } from "../../../../src/scripts/art/art-draw";
import { loadSubjects, withScript } from "../../../../src/scripts/art/art-subjects";

type Table = { ART_DRAWINGS?: Record<string, Drawing> };

afterEach(() => {
  delete (window as Table).ART_DRAWINGS;
});

describe("the subjects' scripts", { tags: ["sanity"] }, () => {
  test("only a subject with a script is kept, in the order a page names them", () => {
    expect(withScript(["about", "nowhere", "404", "../art-about"])).toEqual(["about", "404"]);
    expect(withScript([])).toEqual([]);
  });

  test("loading a subject puts its drawing in the page's table, and no other", async () => {
    await loadSubjects(["404", "about"]);
    const table = (window as Table).ART_DRAWINGS ?? {};
    expect(Object.keys(table).toSorted()).toEqual(["404", "about"]);
    expect(table["404"]?.svg).toMatch(/^<g /);
    expect(table["404"]?.motif).toBe("dashdot");
  });

  test("a subject with no script fails the load, so its caller keeps the still", async () => {
    await expect(loadSubjects(["nowhere"])).rejects.toThrow(TypeError);
  });
});
