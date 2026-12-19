// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Which pictures the collected changes name, and what a picture's marks say.
import { describe, expect, test } from "vitest";
import type { Change, Picture } from "../../../../src/app/albums/types.ts";
import { MADE_IN_CLOUD } from "../../../../src/app/albums/types.ts";
import { marksOf, marksWords, syncWords, touchedOf } from "../../../../src/page/select/marks.ts";
import { ANT, change, stack, TRIP_MEDIA } from "../../../helpers/page.ts";

const [a, b, c, cloud] = TRIP_MEDIA.pictures as Picture[];

/** A change of a source, naming pictures by these refs. */
const named = (id: string, source: Change["source"], refs: Change["targets"][number]["ref"][]) => ({
  ...change(id),
  source,
  targets: refs.map((ref) => ({ ref, was: {} })),
});

describe("touched", { tags: ["sanity"] }, () => {
  test("finds pictures by a file, the cloud copy or the fingerprint, edits and suggestions apart", () => {
    const printed: Picture = {
      ...(c as Picture),
      stack: { ...(c?.stack as Picture["stack"] & object), fingerprint: "fp-c" },
    };
    const touched = touchedOf(
      [
        change("1"),
        named("2", "suggestion", [{ files: [], cloud: { album: ANT, entry: "9" } }]),
        named("3", "suggestion", [{ files: [], fingerprint: "fp-c" }, { files: ["/nowhere.jpg"] }]),
        named("4", "suggestion", [{ files: ["/pics/trip/a.jpg"] }]),
      ],
      [a, b, printed, cloud] as Picture[],
    );
    expect(Object.fromEntries(touched)).toEqual({
      [a?.id as string]: { changed: true, suggestion: true },
      [cloud?.id as string]: { changed: false, suggestion: true },
      [printed.id]: { changed: false, suggestion: true },
    });
  });

  test("a cloud picture's own fingerprint counts", () => {
    const own: Picture = {
      ...(cloud as Picture),
      cloud: { ...(cloud?.cloud as NonNullable<Picture["cloud"]>), fingerprint: "fp-9" },
    };
    expect(
      touchedOf([named("1", "edit", [{ files: [], fingerprint: "fp-9" }])], [own]).get(own.id),
    ).toEqual({
      changed: true,
      suggestion: false,
    });
  });
});

describe("marks", { tags: ["sanity"] }, () => {
  test("a site edit waiting for the files is its own mark", () => {
    const site = {
      ...named("5", "edit", [{ files: ["/pics/trip/a.jpg"] }]),
      reason: MADE_IN_CLOUD,
    };
    expect(touchedOf([site], [a as Picture]).get((a as Picture).id)).toEqual({
      changed: false,
      suggestion: false,
      siteEdit: true,
    });
  });

  test("what the next Sync does, why it is blocked, what it misses, and what waits, in words", () => {
    const held = stack("c.jpg", "2024-12-28 10:00:00", {
      standings: [{ to: ANT, status: "blocked", why: ["no alt text"] }],
    });
    const p: Picture = { id: held.id, where: "local", facts: held.facts, stack: held };
    const touched = new Map([[p.id, { changed: true, suggestion: true, siteEdit: true }]]);
    const marks = marksOf(p, { album: ANT, touched });
    expect(marks).toMatchObject({
      location: "mac",
      selection: "included",
      sync: "blocked",
      kind: "new",
      why: ["no alt text"],
      changed: true,
    });
    expect(marks.issues.map((i) => i.id)).toEqual(["alt", "place", "zone"]);
    expect(marksWords(marks)).toEqual([
      "Blocked (New): no alt text",
      "Missing: alt text, place, time zone",
      "Unsaved edits",
      "Suggestion to review",
      "Site edits not in files",
    ]);
    // Blocked with no reason given, and problems named on their own.
    const bare = stack("x.jpg", undefined, { standings: [{ to: ANT, status: "blocked" }] });
    const split: Picture = {
      id: bare.id,
      where: "local",
      facts: { ...bare.facts, alt: "x", lat: 1, lon: 2, zone: "+00:00", taken: "2024-01-01" },
      stack: { ...bare, disagree: ["title"] },
    };
    expect(marksWords(marksOf(split, { album: ANT }))).toEqual([
      "Blocked (New)",
      "Files that disagree",
    ]);
    // A pending change reads as its kind; a site-only picture says so.
    expect(syncWords({ sync: "pending", kind: "edited", why: [] })).toBe("Edited");
    expect(syncWords({ sync: "blocked", kind: undefined, why: [] })).toBe("Blocked");
    expect(syncWords({ sync: "current", kind: undefined, why: [] })).toBeUndefined();
    expect(marksWords(marksOf(cloud as Picture, { album: ANT }))[0]).toBe("Site only");
  });

  test("a picture the album doesn't take misses nothing it needs", () => {
    const out = stack("y.jpg", undefined, { standings: [{ to: ANT, status: "not selected" }] });
    const p: Picture = { id: out.id, where: "local", facts: out.facts, stack: out };
    expect(marksOf(p, { album: ANT }).issues).toEqual([]);
    expect(marksWords(marksOf(p, { album: ANT }))).toEqual(["Skipped"]);
  });
});
