// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Each picture's one state, in three groups of three, and the filter's facets: any value within
// a facet, every facet across, each value counting what it would leave.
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
  STATE_GROUPS,
  STATE_OF_STATUS,
  STATE_WORDS,
  stateGroupOf,
  stateOf,
} from "../../../../src/page/filters/states.ts";
import { NO_FILTER } from "../../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../../helpers/page.ts";

const ALL = TRIP_MEDIA.pictures;

/** A trip picture with this standing in the album, or none. */
const standing = (status?: "blocked" | "ready" | "deselected" | "missing"): Picture => {
  const p = ALL[2] as Picture;
  const stack = p.stack as NonNullable<Picture["stack"]>;
  const { cloud: _c, ...bare } = p;
  return {
    ...bare,
    id: status ?? "none",
    stack: { ...stack, standings: status ? [{ to: ANT, status }] : [] },
  };
};

describe("states", { tags: ["smoke"] }, () => {
  test("nine, in three groups of three, each with its name and meaning", () => {
    expect(STATE_GROUPS.map((g) => [g.name, g.states.map((s) => s.name)])).toEqual([
      ["On the site", ["Public", "Client", "Draft"]],
      ["Changing at next Sync", ["New", "Edited", "Removing"]],
      ["Not syncing", ["Blocked", "Not included", "Site only"]],
    ]);
    expect(STATE_WORDS.removing.meaning).toBe("Will be taken off.");
    expect(stateGroupOf("draft")).toBe("site");
    expect(stateGroupOf("new")).toBe("next");
    expect(stateGroupOf("site-only")).toBe("held");
    // Each of the files' statuses is one state.
    expect(new Set(Object.values(STATE_OF_STATUS)).size).toBe(9);
  });

  test("a picture's: from its files' standing, else the cloud's, else not included", () => {
    expect(stateOf(ALL[0] as Picture, ANT)).toBe("public");
    expect(stateOf(standing("ready"), ANT)).toBe("new");
    expect(stateOf(standing("deselected"), ANT)).toBe("removing");
    expect(stateOf(standing("blocked"), ANT)).toBe("blocked");
    expect(stateOf(standing("missing"), ANT)).toBe("site-only");
    // Files with no place to go are not included.
    expect(stateOf(standing(), ANT)).toBe("not-included");
    // A picture with no files here is site only, whatever the cloud says of it.
    expect(stateOf(cloudPicture(1), ANT)).toBe("site-only");
  });
});

describe("facets", { tags: ["smoke"] }, () => {
  const pictures = [standing("ready"), standing("blocked"), standing(), cloudPicture(1)];
  const context = { album: ANT };

  test("a picture passes any value of a facet, and every facet picked", () => {
    const filter = { ...NO_FILTER, values: { state: ["new", "blocked"] } };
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
    const counts = countsOf(pictures, { ...NO_FILTER, values: { state: ["new"] } }, context);
    // A facet's own values count as if none of it were picked.
    expect(counts["state"]).toMatchObject({
      new: 1,
      blocked: 1,
      "not-included": 1,
      "site-only": 1,
      public: 0,
    });
    // Another facet's count only the pictures this facet leaves.
    expect(counts["missing"]?.["place"]).toBe(1);
    // The words narrow every count.
    expect(
      countsOf(pictures, { ...NO_FILTER, words: "no such words" }, context)["state"]?.["new"],
    ).toBe(0);
  });

  test("what is picked, by name; a value no facet has is left out", () => {
    const facets: Facet[] = [MISSING_FACET];
    const filter = { ...NO_FILTER, values: { missing: ["alt", "gone"], state: ["new"] } };
    expect(pickedOf(filter, facets)).toEqual([
      { facet: "missing", value: "alt", name: "Missing: Alt text" },
    ]);
    expect(pickedOf(filter).map((p) => p.name)).toEqual(["State: New", "Missing: Alt text"]);
  });

  test("whether a filter narrows anything", () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, words: "  " })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, values: { state: [] } })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, values: { state: ["new"] } })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, tags: ["what|Ice"] })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, only: ["x"] })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, words: "ice" })).toBe(true);
  });
});
