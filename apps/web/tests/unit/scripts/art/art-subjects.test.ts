// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The table of the drawings' scripts: which subjects have one, and loading them.
import { afterEach, describe, expect, test } from "vitest";
import { loadSubjects, withScript } from "../../../../src/scripts/art/art-subjects";

type Table = { SUBJ?: Record<string, string> };

afterEach(() => {
  delete (window as Table).SUBJ;
});

describe("the subjects' scripts", { tags: ["sanity"] }, () => {
  test("only a subject with a script is kept, in the order a page names them", () => {
    expect(withScript(["about", "nowhere", "404", "../art-about"])).toEqual(["about", "404"]);
    expect(withScript([])).toEqual([]);
  });

  test("loading a subject puts its drawing in the page's table, and no other", async () => {
    await loadSubjects(["404", "about"]);
    const table = (window as Table).SUBJ ?? {};
    expect(Object.keys(table).toSorted()).toEqual(["404", "about"]);
    expect(table["404"]).toMatch(/^<g /);
  });

  test("a subject with no script fails the load, so its caller keeps the still", async () => {
    await expect(loadSubjects(["nowhere"])).rejects.toThrow(TypeError);
  });
});
