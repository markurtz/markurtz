// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import {
  allLevels,
  isPet,
  isUnder,
  levelsOf,
  publicPath,
  publicPaths,
  tagLeaf,
  tagTop,
  unreleased,
} from "../../src/tags";

describe("tag paths", { tags: ["sanity"] }, () => {
  test("a path's name, top and levels", () => {
    expect(tagLeaf("Animals | Birds|Penguin")).toBe("Penguin");
    expect(tagLeaf("  ")).toBe("");
    expect(tagTop("Ceremony|Vows")).toBe("Ceremony");
    expect(tagTop("")).toBe("");
    expect(levelsOf("A| B ||C")).toEqual(["A", "A|B", "A|B|C"]);
    expect(allLevels(["A|B", "A|C"])).toEqual(["A", "A|B", "A|C"]);
    expect(allLevels(undefined)).toEqual([]);
  });

  test("whether a tag sits under a path", () => {
    expect(isUnder("Animals|Seals|Harbor", "animals|seals")).toBe(true);
    expect(isUnder("Animals|Seals", "Animals|Seals")).toBe(true);
    expect(isUnder("Animals|Sealskin", "Animals|Seals")).toBe(false);
  });

  test("organizing levels never leave the files", () => {
    expect(publicPath("[Clients]|Smith wedding|Ana")).toBe("Smith wedding|Ana");
    expect(publicPath("[Clients]")).toBe("");
    expect(publicPaths(["[A]|B", "B", "[C]"])).toEqual(["B"]);
    expect(publicPaths(undefined)).toEqual([]);
  });
});

describe("model releases", { tags: ["sanity"] }, () => {
  const who = { who: ["Smith family|Ana", "Pets|Rex", "pets"] };

  test("names the people with no release that covers the site", () => {
    expect(isPet("Pets|Rex")).toBe(true);
    expect(isPet("Smith family|Ana")).toBe(false);
    // Lightroom's organizing levels don't hide a pet, nor count as a person.
    expect(isPet("[Animals]|Pets|Rex")).toBe(true);
    expect(isPet("[People]|Smith family|Ana")).toBe(false);
    expect(
      unreleased({ tags: { who: ["[Animals]|Pets|Rex", "[Unsorted]", "[People]|Bo"] } }),
    ).toEqual(["[People]|Bo"]);
    expect(unreleased({ tags: who })).toEqual(["Smith family|Ana"]);
    expect(unreleased({ tags: who, release: "limited" })).toEqual(["Smith family|Ana"]);
    expect(unreleased({ tags: who, release: "none" })).toEqual(["Smith family|Ana"]);
    expect(unreleased({ tags: who, release: "unlimited" })).toEqual([]);
    expect(unreleased({ tags: who, release: "not needed" })).toEqual([]);
    expect(unreleased({})).toEqual([]);
  });
});
