// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Each picture's Location, Selection and Sync, with its kind of change, and the filter's facets: any
// value within a facet, every facet across, each value counting what it would leave.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import {
  countsOf,
  type Facet,
  isFiltered,
  MISSING_FACET,
  passes,
  pickedOf,
} from "../../../../src/page/filters/facets.ts";
import {
  KINDS,
  kindOf,
  LOCATIONS,
  locationOf,
  missingOnSite,
  SELECTIONS,
  selectionHelpOf,
  selectionOf,
  stateWords,
  SYNCS,
  syncOf,
} from "../../../../src/page/filters/states.ts";
import { NO_FILTER } from "../../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../../helpers/page.ts";

const ALL = TRIP_MEDIA.pictures;

/** A trip picture with this standing in the album, or none, on the Mac only or on both. */
const standing = (
  status?: "blocked" | "ready" | "changed" | "deselected" | "missing" | "not selected" | "public",
  where: Picture["where"] = "local",
): Picture => {
  const p = ALL[2] as Picture;
  const stack = p.stack as NonNullable<Picture["stack"]>;
  const { cloud: _c, ...bare } = p;
  return {
    ...bare,
    id: `${status ?? "none"}${where === "both" ? " both" : ""}`,
    where,
    stack: { ...stack, standings: status ? [{ to: ANT, status }] : [] },
  };
};

describe("states", { tags: ["smoke"] }, () => {
  test("three groups of three, and three kinds of change, each with its name and help", () => {
    expect(LOCATIONS.map((w) => w.name)).toEqual(["Mac and site", "Mac only", "Site only"]);
    expect(SELECTIONS.map((w) => w.name)).toEqual(["Included", "Skipped", "Excluded"]);
    expect(SYNCS.map((w) => w.name)).toEqual(["Up to date", "Pending", "Blocked"]);
    expect(KINDS.map((w) => w.name)).toEqual(["New", "Edited", "Removing"]);
    expect(SELECTIONS[2]?.help).toBe("You left it out by hand.");
  });

  test("where a picture is: on both, the Mac only, or the site only", () => {
    expect(locationOf(standing("public", "both"))).toBe("both");
    expect(locationOf(standing("ready"))).toBe("mac");
    expect(locationOf(cloudPicture(1))).toBe("site");
  });

  test("whether the album takes it: by its rule, by its kind, by hand, or included", () => {
    expect(selectionOf(standing("ready"), ANT)).toBe("included");
    expect(selectionOf(standing("not selected"), ANT)).toBe("skipped");
    expect(selectionOf(standing("deselected"), ANT)).toBe("skipped");
    expect(selectionOf(cloudPicture(1), ANT)).toBe("included");
    // Only a name on its folder's skip list is left out by hand.
    const byHand = { ...standing(), outOf: "skip" as const };
    expect(selectionOf(byHand, ANT)).toBe("excluded");
    expect(selectionHelpOf(byHand, ANT)).toBe("You left it out by hand.");
    // A kind of file the album doesn't take is skipped, with a line of its own, and up to date.
    const kind = { ...standing(), outOf: "kind" as const };
    expect(selectionOf(kind, ANT)).toBe("skipped");
    expect(selectionHelpOf(kind, ANT)).toBe("This album doesn't take this kind of file.");
    const folder = { ...standing(), outOf: "folder" as const };
    expect(selectionOf(folder, ANT)).toBe("skipped");
    expect(selectionHelpOf(folder, ANT)).toBe("Its folder is left out of the album.");
    expect(syncOf(kind, ANT)).toBe("current");
    expect(selectionHelpOf(standing("not selected"), ANT)).toBe(
      "The folder's Include rule leaves it out.",
    );
    // Files the check gave no answer for have neither.
    expect(selectionOf(standing(), ANT)).toBeUndefined();
    expect(syncOf(standing(), ANT)).toBeUndefined();
    expect(selectionHelpOf(standing(), ANT)).toBeUndefined();
  });

  test("an album that couldn't be checked gives no Selection or Sync, only where it is", () => {
    const p = standing("ready");
    expect(selectionOf(p, ANT, false)).toBeUndefined();
    expect(syncOf(p, ANT, false)).toBeUndefined();
    expect(stateWords(p, ANT, false)).toBe("Mac only");
    expect(stateWords(cloudPicture(1), ANT, false)).toBe("Site only");
  });

  test("what the next Sync does, and the kind of change", () => {
    expect(syncOf(standing("public", "both"), ANT)).toBe("current");
    expect(syncOf(standing("not selected"), ANT)).toBe("current");
    expect(syncOf(cloudPicture(1), ANT)).toBe("current");
    expect(syncOf(standing("ready"), ANT)).toBe("pending");
    expect(syncOf(standing("deselected"), ANT)).toBe("pending");
    expect(syncOf(standing("blocked"), ANT)).toBe("blocked");
    expect(kindOf(standing("ready"), ANT)).toBe("new");
    expect(kindOf(standing("changed", "both"), ANT)).toBe("edited");
    expect(kindOf(standing("deselected", "both"), ANT)).toBe("removing");
    // A blocked picture is new, or edited when the site has a copy.
    expect(kindOf(standing("blocked"), ANT)).toBe("new");
    expect(kindOf(standing("blocked", "both"), ANT)).toBe("edited");
    expect(kindOf(standing("public", "both"), ANT)).toBeUndefined();
  });

  test("a file missing from the site's storage is a problem, not a state", () => {
    expect(syncOf(standing("missing", "both"), ANT)).toBe("current");
    expect(missingOnSite(standing("missing", "both"), ANT)).toBe(true);
    expect(missingOnSite(standing("public", "both"), ANT)).toBe(false);
  });

  test("all three in words, the kind of change for a pending one", () => {
    expect(stateWords(standing("public", "both"), ANT)).toBe(
      "Mac and site · Included · Up to date",
    );
    expect(stateWords(standing("ready"), ANT)).toBe("Mac only · Included · New");
    expect(stateWords(standing("blocked"), ANT)).toBe("Mac only · Included · Blocked: New");
    expect(stateWords({ ...standing(), outOf: "skip" }, ANT)).toBe(
      "Mac only · Excluded · Up to date",
    );
  });
});

describe("facets", { tags: ["smoke"] }, () => {
  const pictures = [
    standing("ready"),
    standing("blocked"),
    { ...standing(), outOf: "skip" as const },
    cloudPicture(1),
  ];
  const context = { album: ANT };

  test("a picture passes any value of a facet, and every facet picked", () => {
    const filter = { ...NO_FILTER, values: { sync: ["pending", "blocked"] } };
    expect(pictures.filter((p) => passes(p, filter, context)).map((p) => p.id)).toEqual([
      "ready",
      "blocked",
    ]);
    const both = { ...filter, values: { ...filter.values, missing: ["place"] } };
    expect(pictures.filter((p) => passes(p, both, context))).toHaveLength(2);
    expect(
      passes(pictures[0] as Picture, { ...NO_FILTER, values: { missing: ["taken"] } }, context),
    ).toBe(false);
    expect(
      passes(pictures[0] as Picture, { ...NO_FILTER, values: { missing: ["zone"] } }, context),
    ).toBe(true);
  });

  test("each value counts what it would leave, given everything else picked", () => {
    const counts = countsOf(pictures, { ...NO_FILTER, values: { sync: ["pending"] } }, context);
    // A facet's own values count as if none of it were picked.
    expect(counts["sync"]).toEqual({ "": 4, current: 2, pending: 1, blocked: 1 });
    // Another facet's count only the pictures this facet leaves.
    expect(counts["location"]).toEqual({ "": 1, both: 0, mac: 1, site: 0 });
    expect(counts["change"]).toEqual({ "": 1, new: 1, edited: 0, removing: 0 });
    expect(counts["problem"]).toMatchObject({ "": 1, "missing-on-site": 0 });
    // Another facet's count only the pictures this facet leaves.
    expect(counts["missing"]?.["place"]).toBe(1);
    // The words narrow every count.
    expect(
      countsOf(pictures, { ...NO_FILTER, words: "no such words" }, context)["sync"]?.["pending"],
    ).toBe(0);
  });

  test("what is picked, by name; a value no facet has is left out", () => {
    const facets: Facet[] = [MISSING_FACET];
    const filter = { ...NO_FILTER, values: { missing: ["alt", "gone"], sync: ["pending"] } };
    expect(pickedOf(filter, facets)).toEqual([
      { facet: "missing", value: "alt", name: "Missing: Alt text" },
    ]);
    expect(pickedOf(filter).map((p) => p.name)).toEqual(["Sync: Pending", "Missing: Alt text"]);
  });

  test("while the album couldn't be checked, Selection and Sync picks wait", () => {
    const filter = { ...NO_FILTER, values: { sync: ["pending"], location: ["mac"] } };
    const unchecked = { album: ANT, checked: false };
    expect(pictures.filter((p) => passes(p, filter, unchecked))).toHaveLength(3);
    expect(countsOf(pictures, NO_FILTER, unchecked)["sync"]).toEqual({
      "": 4,
      current: 0,
      pending: 0,
      blocked: 0,
    });
    expect(countsOf(pictures, NO_FILTER, unchecked)["change"]).toEqual({
      "": 4,
      new: 0,
      edited: 0,
      removing: 0,
    });
  });

  test("whether a filter narrows anything", () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, words: "  " })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, values: { sync: [] } })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, values: { sync: ["pending"] } })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, tags: ["what|Ice"] })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, only: ["x"] })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, words: "ice" })).toBe(true);
  });
});
