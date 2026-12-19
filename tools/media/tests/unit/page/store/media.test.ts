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
  EVERY,
  NOWHERE,
} from "../../../../src/page/store/media.ts";
import { NO_FILTER, type Sort } from "../../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../../helpers/page.ts";

const ALL = TRIP_MEDIA.pictures;
const BY_TIME: Sort = { by: "taken", desc: false };
const names = (pictures: readonly Picture[]): string[] => pictures.map(nameOf);

/** The names a filter leaves. */
const left = (filter: Partial<typeof NO_FILTER>): string[] =>
  names(shownOf(ALL, ANT, { ...NO_FILTER, ...filter }, BY_TIME, "after"));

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
  test("after sync shows what will be on the site; on the site now, what has a cloud copy", () => {
    const leaving: Picture = { ...(ALL[0] as Picture), id: "x", mark: "leaving" };
    const stand = (id: string, status?: "blocked" | "not selected"): Picture => {
      const p = ALL[2] as Picture;
      const stack = p.stack as NonNullable<Picture["stack"]>;
      return { ...p, id, stack: { ...stack, standings: status ? [{ to: ANT, status }] : [] } };
    };
    const held = [stand("blocked", "blocked"), stand("unpicked", "not selected"), stand("none")];
    const ids = (side: "after" | "now", filter: Partial<typeof NO_FILTER> = {}): string[] =>
      shownOf([...ALL, leaving, ...held], ANT, { ...NO_FILTER, ...filter }, BY_TIME, side).map(
        (p) => p.id,
      );
    // Those that won't go (blocked, not selected, or with no status here) aren't after it.
    expect(ids("after")).toHaveLength(ALL.length + 1);
    expect(ids("after")).toContain("x");
    expect(names(shownOf([...ALL, leaving], ANT, NO_FILTER, BY_TIME, "now"))).toEqual([
      "a.jpg",
      "b.jpg",
      "IMG_9.jpg",
      "a.jpg",
    ]);
    // A status filter or a pick reaches its pictures on either side.
    expect(ids("now", { status: "blocked" })).toEqual(["blocked"]);
    expect(ids("after", { only: ["none"] })).toEqual(["none"]);
    // Every status shows every picture, on either side; No place to go, those with no status.
    expect(ids("now", { status: EVERY })).toHaveLength(ALL.length + 1 + held.length);
    expect(ids("after", { status: NOWHERE })).toEqual(["none"]);
    // No album has no site: everything shows.
    expect(shownOf(held, undefined, NO_FILTER, BY_TIME, "after")).toHaveLength(3);
  });

  test("by words, where, alt text, status, group, tags and a pick of ids", () => {
    expect(left({ words: "  title  B.JPG " })).toEqual(["b.jpg"]);
    expect(left({ where: "cloud" })).toEqual(["IMG_9.jpg"]);
    expect(left({ noAlt: true })).not.toContain("a.jpg");
    expect(left({ status: "changed" })).toEqual(["b.jpg"]);
    expect(left({ status: "online" })).toEqual(["a.jpg", "IMG_9.jpg"]);
    expect(left({ tags: ["what|Ice"] })).toEqual(["IMG_9.jpg"]);
    expect(left({ only: ["/pics/trip/c.jpg"] })).toEqual(["c.jpg"]);
  });

  test("sorted by name, or reversed", () => {
    expect(names(shownOf(ALL, ANT, NO_FILTER, { by: "name", desc: false }, "after"))).toEqual([
      "a.jpg",
      "b.jpg",
      "c.jpg",
      "d.jpg",
      "e.jpg",
      "f.jpg",
      "IMG_9.jpg",
    ]);
    expect(names(shownOf(ALL, ANT, NO_FILTER, { by: "taken", desc: true }, "after"))[0]).toBe(
      "f.jpg",
    );
  });
});
