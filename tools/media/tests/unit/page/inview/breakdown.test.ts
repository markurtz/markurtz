// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the pictures in view hold, counted, and what needs a look.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import { needsOf, partsOf } from "../../../../src/page/inview/breakdown.ts";
import { ANT, change, TRIP_MEDIA } from "../../../helpers/page.ts";

/** The trip's pictures, some tagged and placed, one with files that disagree. */
const pictures = structuredClone(TRIP_MEDIA.pictures) as Picture[];
const [first, second, third] = pictures as [Picture, Picture, Picture];
Object.assign(first.facts, {
  who: ["Family|Ana", "Family|Lee"],
  scene: ["Antarctica|Ice"],
  town: "Ushuaia",
});
Object.assign(first.stack as object, {
  gear: [
    { kind: "lens", name: "RF 24-105" },
    { kind: "camera", name: "EOS R8" },
  ],
});
Object.assign(second.facts, { who: ["Family|Ana"], country: "Chile" });
Object.assign(second.stack as object, { camera: "123456", disagree: ["title"] });
Object.assign(third.facts, { state: "Tierra del Fuego", lat: 1, lon: 2 });
Object.assign(third.stack as object, { standings: [{ to: ANT, status: "blocked" }] });

/** A part's lines as words and counts. */
const counts = (key: string) =>
  partsOf(pictures)
    .find((p) => p.key === key)
    ?.lines.map((l) => [l.words, l.ids.length]);

describe("the breakdown", { tags: ["sanity"] }, () => {
  test("tags count each picture under each of its tags, with None for no tag, most first", () => {
    expect(counts("who")).toEqual([
      ["None", 5],
      ["Ana", 2],
      ["Lee", 1],
    ]);
    expect(partsOf(pictures)[0]?.lines[1]?.title).toBe("Family › Ana");
    expect(counts("what")).toEqual([
      ["penguin", 6],
      ["Ice", 1],
    ]);
    expect(counts("scene")).toEqual([
      ["None", 6],
      ["Ice", 1],
    ]);
  });

  test("places, cameras, days in time order with No time last, and where", () => {
    expect(counts("place")).toEqual([
      ["No place", 3],
      ["Ushuaia", 2],
      ["Chile", 1],
      ["Tierra del Fuego", 1],
    ]);
    expect(counts("camera")).toEqual([
      ["Not known", 5],
      ["EOS R8", 1],
      ["123456", 1],
    ]);
    expect(counts("day")?.map(([, n]) => n)).toEqual([4, 2, 1]);
    expect(counts("day")?.at(-1)?.[0]).toBe("No time");
    expect(counts("where")).toEqual([
      ["Local only", 4],
      ["Cloud and local", 2],
      ["Cloud only", 1],
    ]);
  });
});

describe("needs you", { tags: ["sanity"] }, () => {
  test("each kind with its pictures; kinds with none are left out", () => {
    const suggestion = { ...change("s"), source: "suggestion" as const };
    expect(needsOf(pictures, ANT, [suggestion]).map((l) => [l.words, l.ids.length])).toEqual([
      ["Suggestions to check", 1],
      ["Blocked from the site", 1],
      ["No place", 3],
      ["No time", 1],
      ["No alt text", 5],
      ["No original, or no export", 1],
      ["Files that disagree", 1],
    ]);
    expect(needsOf([], ANT, [])).toEqual([]);
  });
});
