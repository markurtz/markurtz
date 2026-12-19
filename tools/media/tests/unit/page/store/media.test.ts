// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album's data as the window reads it: statuses, tags, names, and what a filter leaves.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import {
  hasTag,
  nameOf,
  refersTo,
  refOf,
  shownOf,
  stacksOf,
  statusOf,
} from "../../../../src/page/store/media.ts";
import { NO_FILTER, type Sort } from "../../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../../helpers/page.ts";

const ALL = TRIP_MEDIA.pictures;
const BY_TIME: Sort = { by: "taken", desc: false };
const names = (pictures: readonly Picture[]): string[] => pictures.map(nameOf);

/** The names a filter leaves. */
const left = (filter: Partial<typeof NO_FILTER>): string[] =>
  names(shownOf(ALL, { album: ANT }, { ...NO_FILTER, ...filter }, BY_TIME));

describe("statuses", { tags: ["smoke"] }, () => {
  test("from the local files' standing, else what the cloud has", () => {
    expect(statusOf(ALL[0] as Picture, ANT)).toBe("public");
    expect(statusOf(ALL[1] as Picture, "studio/clients/lee")).toBe("client");
    const cloud = cloudPicture(1);
    expect(statusOf(cloud, ANT)).toBe("public");
    expect(statusOf({ ...cloud, cloud: { ...cloud.cloud!, draft: true } }, ANT)).toBe("draft");
    expect(
      statusOf(
        { ...cloud, cloud: { ...cloud.cloud!, ref: { album: "studio/clients/lee", entry: "1" } } },
        "studio/clients/lee",
      ),
    ).toBe("client");
    expect(statusOf(ALL[5] as Picture, "studio/albums/elsewhere")).toBeUndefined();
  });
});

describe("tags and names", { tags: ["smoke"] }, () => {
  test("a tag by its full path; a name from the files, the cloud, or the id", () => {
    const p = ALL[0] as Picture;
    expect(hasTag(p, "what|penguin")).toBe(true);
    expect(hasTag(p, "who|penguin")).toBe(false);
    expect(nameOf(p)).toBe("a.jpg");
    expect(nameOf(cloudPicture(2))).toBe("IMG_2.jpg");
    const { cloud: _c, ...bare } = cloudPicture(3);
    expect(nameOf(bare)).toBe(`${ANT}#3`);
    expect(stacksOf(ALL)).toHaveLength(6);
  });
});

describe("references", { tags: ["smoke"] }, () => {
  test("name a picture by its files, its cloud copy or its fingerprint, surviving a reread", () => {
    const a = ALL[0] as Picture;
    const ref = refOf(a);
    expect(ref).toEqual({
      files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
      cloud: { album: ANT, entry: "a" },
    });
    // Its drive unplugged: only the cloud copy is left, and the reference still finds it.
    const { stack: _s, ...cloudOnly } = { ...a, id: `${ANT}#a`, where: "cloud" as const };
    expect(refersTo(ref, cloudOnly)).toBe(true);
    // A new export leads the stack: a file in common is enough.
    expect(refersTo({ files: ["/pics/trip/a.CR3"] }, a)).toBe(true);
    const printed = { ...cloudPicture(4), cloud: { ...cloudPicture(4).cloud!, fingerprint: "f9" } };
    expect(refOf(printed)).toMatchObject({ files: [], fingerprint: "f9" });
    expect(refersTo({ files: [], fingerprint: "f9" }, printed)).toBe(true);
    expect(refersTo({ files: [], fingerprint: "f8" }, printed)).toBe(false);
    expect(refersTo(ref, ALL[2] as Picture)).toBe(false);
    expect(refersTo({ files: [], cloud: { album: ANT, entry: "zz" } }, printed)).toBe(false);
  });
});

describe("what a filter leaves", { tags: ["smoke"] }, () => {
  test("with no filter, every picture: from the cloud and every folder, whatever its state", () => {
    const stand = (id: string, status?: "blocked" | "not selected"): Picture => {
      const p = ALL[2] as Picture;
      const stack = p.stack as NonNullable<Picture["stack"]>;
      return { ...p, id, stack: { ...stack, standings: status ? [{ to: ANT, status }] : [] } };
    };
    const held = [
      stand("blocked", "blocked"),
      stand("unpicked", "not selected"),
      { ...stand("none"), outOf: "skip" as const },
    ];
    const ids = (filter: Partial<typeof NO_FILTER> = {}): string[] =>
      shownOf([...ALL, ...held], { album: ANT }, { ...NO_FILTER, ...filter }, BY_TIME).map(
        (p) => p.id,
      );
    expect(ids()).toHaveLength(ALL.length + held.length);
    expect(ids({ values: { sync: ["blocked"] } })).toEqual(["blocked"]);
    // One the rule leaves out is skipped; one on its folder's skip list was left out by hand.
    expect(ids({ values: { selection: ["skipped"] } })).toEqual(["unpicked"]);
    expect(ids({ values: { selection: ["excluded"] } })).toEqual(["none"]);
    expect(ids({ only: ["none"] })).toEqual(["none"]);
    expect(shownOf(held, { album: undefined }, NO_FILTER, BY_TIME)).toHaveLength(3);
  });

  test("by words, state, what is missing, tags and a pick of ids", () => {
    expect(left({ words: "  title  B.JPG " })).toEqual(["b.jpg"]);
    expect(left({ values: { location: ["site"] } })).toEqual(["IMG_9.jpg"]);
    expect(left({ values: { missing: ["alt"] } })).not.toContain("a.jpg");
    expect(left({ values: { change: ["edited"] } })).toEqual(["b.jpg"]);
    expect(left({ values: { location: ["both", "site"] } })).toEqual([
      "a.jpg",
      "b.jpg",
      "IMG_9.jpg",
    ]);
    expect(left({ tags: ["what|Ice"] })).toEqual(["IMG_9.jpg"]);
    expect(left({ only: ["/pics/trip/c.jpg"] })).toEqual(["c.jpg"]);
  });

  test("sorted by name, or reversed", () => {
    expect(names(shownOf(ALL, { album: ANT }, NO_FILTER, { by: "name", desc: false }))).toEqual([
      "a.jpg",
      "b.jpg",
      "c.jpg",
      "d.jpg",
      "e.jpg",
      "f.jpg",
      "IMG_9.jpg",
    ]);
    expect(names(shownOf(ALL, { album: ANT }, NO_FILTER, { by: "taken", desc: true }))[0]).toBe(
      "f.jpg",
    );
  });
});
