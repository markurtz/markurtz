// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A page's photos and films for compose(), from its media record.
import { describe, expect, test } from "vitest";
import { pageItems } from "../../../src/lib/page-items";
import { buildRecord, buildRecordFile } from "../../helpers/builders";
import { SAMPLE_PATH, SAMPLE_RECORD } from "../../helpers/page-sample";

describe("pageItems", { tags: ["sanity"] }, () => {
  test("each photo and film with its number, key, shape, place, tags and words", () => {
    const items = pageItems(SAMPLE_PATH, SAMPLE_RECORD);
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      [1, "photo"],
      [2, "photo"],
      [3, "photo"],
      [4, "photo"],
      [5, "film"],
    ]);
    const [one, two, three] = items;
    expect(one).toMatchObject({
      key: `${SAMPLE_PATH}/01`,
      w: 2400,
      h: 1600,
      taken: "2024-12-26T09:00:00-03:00",
      place: { town: "Ushuaia", country: "Argentina" },
      pin: [-54.8, -68.3],
      who: ["Ali"],
      what: ["Boats"],
    });
    expect(one?.text).toContain("harbor");
    expect(two?.portrait).toBe(true);
    expect(three?.priority).toBe(2);
    expect(three?.text).toContain("penguin");
  });

  test("drafts, downloads, a film the top plays and Lightroom's organizing levels stay out", () => {
    const record = buildRecord({
      files: [
        buildRecordFile({ n: 1, tags: { who: ["[Family]|Ali"], scene: ["[Only]"] } }),
        buildRecordFile({ n: 2, draft: true }),
        buildRecordFile({ n: 3, kind: "pdf" }),
        buildRecordFile({ n: 4, kind: "video", title: "Kayaks" }),
        buildRecordFile({ n: 5, width: undefined, height: undefined }),
      ],
    });
    const items = pageItems("lab/projects/x", record, [4]);
    expect(items.map((i) => i.id)).toEqual([1, 5]);
    expect(items[0]?.who).toEqual(["Ali"]);
    expect(items[0]?.scene).toBeUndefined();
    expect(items[1]).toMatchObject({ w: 16, h: 9, name: "IMG_0001.jpg" });
    expect(pageItems("lab/projects/x", record).find((i) => i.id === 4)?.name).toBe("Kayaks");
    expect(pageItems("lab/projects/x", undefined)).toEqual([]);
  });
});
