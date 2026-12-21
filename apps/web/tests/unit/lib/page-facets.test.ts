// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page toolbar's Filter menu: each facet's tags in the order the photos first carry them, with
// how many have each; a facet with one tag has nothing to choose. The build's toolbar adds each
// facet's heading and its words.
import { describe, expect, test } from "vitest";
import { facetsOf } from "../../../src/lib/page-facets";
import { pageItems } from "../../../src/lib/page-items";
import { toolbarFacets, toolbarWords } from "../../../src/lib/page-toolbar";
import { SAMPLE_PATH, SAMPLE_RECORD } from "../../helpers/page-sample";

const items = pageItems(SAMPLE_PATH, SAMPLE_RECORD);

describe("facetsOf", { tags: ["sanity"] }, () => {
  test("every level of a tag, the town of a place, photo or film, with counts", () => {
    const facets = facetsOf(items, { photo: "Photos", film: "Films" });
    const by = Object.fromEntries(
      facets.map((f) => [f.id, f.values.map((v) => `${v.label}:${v.n}`)]),
    );
    expect(by).toEqual({
      // One person: nothing to choose.
      who: [],
      what: ["Boats:1", "Animals:2", "Birds:2", "Penguin:2"],
      scene: [],
      place: ["Ushuaia:2", "Port Lockroy:3"],
      kind: ["Photos:4", "Films:1"],
    });
    const what = facets.find((f) => f.id === "what");
    expect(what?.values.map((v) => v.value)).toEqual([
      "Boats",
      "Animals",
      "Animals|Birds",
      "Animals|Birds|Penguin",
    ]);
  });

  test("the build's toolbar names each facet and has its words", () => {
    expect(toolbarFacets(items).map((f) => f.label)).toEqual([
      "Who",
      "What",
      "Scene",
      "Place",
      "Photo or film",
    ]);
    expect(toolbarWords()).toMatchObject({ search: "Search photos", jump: "Jump to" });
  });
});
