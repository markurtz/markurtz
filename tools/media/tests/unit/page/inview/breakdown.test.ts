// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the pictures in view hold, counted, the pictures with none last.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import { partsOf } from "../../../../src/page/inview/breakdown.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";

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
  test("tags count each picture under each of its tags, most first, with None last", () => {
    expect(counts("who")).toEqual([
      ["Ana", 2],
      ["Lee", 1],
      ["None", 5],
    ]);
    expect(partsOf(pictures)[0]?.lines[0]?.title).toBe("Family › Ana");
    expect(counts("what")).toEqual([
      ["penguin", 6],
      ["Ice", 1],
    ]);
    expect(counts("scene")).toEqual([
      ["Ice", 1],
      ["None", 6],
    ]);
  });

  test("places, cameras, days in time order with the pictures with none last", () => {
    expect(counts("place")).toEqual([
      ["Ushuaia", 2],
      ["Chile", 1],
      ["Tierra del Fuego", 1],
      ["No place", 3],
    ]);
    expect(counts("camera")).toEqual([
      ["EOS R8", 1],
      ["123456", 1],
      ["Not known", 5],
    ]);
    expect(counts("day")?.map(([, n]) => n)).toEqual([4, 2, 1]);
    expect(counts("day")?.at(-1)?.[0]).toBe("No time");
  });
});
