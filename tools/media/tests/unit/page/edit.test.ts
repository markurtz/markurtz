// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the page works out for a write: edits from a form, shared values, lanes and pins.
import { describe, expect, test } from "vitest";
import type { Previewed, Stack } from "../../../src/page/api.ts";
import {
  clockOf,
  factEdits,
  guessedPlaces,
  lanesOf,
  named,
  pinsOf,
  shared,
  shiftText,
  tagChanges,
  tagPath,
  tagsOn,
  textOf,
} from "../../../src/page/edit.ts";
import { stack } from "../../helpers/page.ts";

/** A stack with more facts. */
const at = (name: string, facts: Partial<Stack["facts"]>, camera?: string): Stack => {
  const s = stack(name, facts.taken);
  return { ...s, facts: { ...s.facts, ...facts }, ...(camera ? { camera } : {}) };
};

describe("forms", { tags: ["smoke"] }, () => {
  test("show what the pictures share, and edit only what changed", () => {
    const a = at("a.jpg", { title: "Ice", what: ["Ice", "Sea"] });
    const b = at("b.jpg", { title: "Seal", caption: "x" }, "R8");
    expect(textOf(a, "what")).toBe("Ice; Sea");
    expect(textOf(a, "caption")).toBe("");
    expect(textOf(b, "taken")).toBe("");
    expect(shared([a, b], "title")).toBeUndefined();
    expect(shared([a, b], "headline")).toBe("");
    expect(named([a])).toBe("a.jpg");
    expect(named([a, b])).toBe("2 pictures");
    // A field left as it was, or left blank where they differ, stays.
    expect(factEdits([a, b], { headline: "" }, { title: "", headline: " " })).toEqual([]);
    expect(
      factEdits([a, b], { caption: "x", alt: "" }, { title: "Both", caption: "", alt: "" }),
    ).toEqual([
      { files: ["/pics/trip/a.jpg"], set: { title: "Both" }, clear: ["caption"] },
      { files: ["/pics/trip/b.jpg"], set: { title: "Both" }, clear: ["caption"] },
    ]);
    expect(factEdits([a], { caption: "x" }, { caption: "" })).toEqual([
      { files: ["/pics/trip/a.jpg"], clear: ["caption"] },
    ]);
  });

  test("add and take off tags", () => {
    const a = at("a.jpg", { what: ["Ice", "Sea"], keywords: ["blue"] });
    const b = at("b.jpg", { what: ["Ice"] });
    expect(tagPath("what", "Animals|Seal")).toBe("what|Animals|Seal");
    expect(tagPath("keywords", "blue")).toBe("blue");
    expect(tagsOn([a, b], "what")).toEqual([
      ["Ice", 2],
      ["Sea", 1],
    ]);
    expect(tagChanges([a], [], [])).toEqual([]);
    expect(tagChanges([a], ["what|x"], [])).toEqual([
      { files: ["/pics/trip/a.jpg"], add: ["what|x"] },
    ]);
    expect(tagChanges([a], [], ["blue"])).toEqual([
      { files: ["/pics/trip/a.jpg"], remove: ["blue"] },
    ]);
  });
});

describe("times", { tags: ["smoke"] }, () => {
  test("shifts as the fixer takes them", () => {
    expect(shiftText(400)).toBeUndefined();
    expect(shiftText(30 * 60_000)).toBe("+30m");
    expect(shiftText(-(3600_000 + 2 * 60_000 + 5000))).toBe("-1h02m5s");
    expect(shiftText(3600_000)).toBe("+1h");
    expect(shiftText(45_000)).toBe("+45s");
  });

  test("lanes: one per camera, in time order, leaving pictures with no time", () => {
    const a = at("a.jpg", { taken: "2024-12-28 10:00:00" }, "R8");
    const b = at("b.jpg", { taken: "2024-12-28 09:00:00.25" }, "R8");
    const c = at("c.jpg", { taken: "2024-12-28 09:30:00" });
    const d = at("d.jpg", {});
    const e = at("e.jpg", { taken: "someday" });
    expect(clockOf(b)).toBe(Date.parse("2024-12-28T09:00:00Z"));
    expect(clockOf(d)).toBeUndefined();
    expect(clockOf(e)).toBeUndefined();
    expect(
      lanesOf([a, b, c, d, e]).map((l) => [l.camera, l.stacks.map((s) => s.files[0]?.name)]),
    ).toEqual([
      ["R8", ["b.jpg", "a.jpg"]],
      ["Unknown camera", ["c.jpg"]],
    ]);
  });
});

describe("the map", { tags: ["smoke"] }, () => {
  test("pins the places pictures have, and those a preview guesses", () => {
    const a = at("a.jpg", { lat: -54.8, lon: -68.3 });
    const b = at("b.jpg", {});
    const c = at("c.jpg", { lat: 1 });
    const preview = {
      choose: true,
      changes: [
        { file: "/pics/trip/b.jpg", field: "lat", from: "", to: "-64.8" },
        { file: "/pics/trip/b.jpg", field: "lon", from: "", to: "-62.9" },
        { file: "/pics/trip/b.jpg", field: "town", from: "", to: "x" },
        { file: "/pics/trip/c.jpg", field: "lon", from: "", to: "2" },
        { file: "/pics/trip/d.jpg", field: "lat", from: "", to: "3" },
        { file: "/pics/trip/d.jpg", field: "lon", from: "", to: "4" },
      ],
      guesses: [{ file: "/pics/trip/b.jpg", facts: ["lat"], reason: "near a.jpg" }],
    } as unknown as Previewed;
    const guesses = guessedPlaces(preview);
    expect(guesses).toEqual([
      { file: "/pics/trip/b.jpg", lat: -64.8, lon: -62.9, reason: "near a.jpg" },
      { file: "/pics/trip/d.jpg", lat: 3, lon: 4, reason: "guessed" },
    ]);
    expect(guessedPlaces(undefined)).toEqual([]);
    expect(guessedPlaces({ ...preview, choose: false })).toEqual([]);
    expect(pinsOf([a, b, c], guesses)).toEqual([
      { id: "/pics/trip/a.jpg", lat: -54.8, lon: -68.3 },
      { id: "/pics/trip/b.jpg", lat: -64.8, lon: -62.9, guess: "near a.jpg" },
    ]);
    expect(pinsOf([b])).toEqual([]);
  });
});
