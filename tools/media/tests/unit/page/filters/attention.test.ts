// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What the filter knows of a picture beyond its facts, and the facets past state and Missing:
// to review, problems, what the picture is, a date range, and the quick filters.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import {
  duplicatesOf,
  folderOf,
  issuesOf,
  typeOf,
  needsAttention,
} from "../../../../src/page/filters/attention.ts";
import {
  CHANGE_FACET,
  countsOf,
  DATE_FACET,
  facetsFor,
  FACETS,
  passes,
  pickedOf,
  QUICK_FACET,
} from "../../../../src/page/filters/facets.ts";
import { NO_FILTER } from "../../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../../helpers/page.ts";

const ALL = TRIP_MEDIA.pictures;
const [a, b, c, cloud, d, e] = ALL as Picture[];

/** A picture with more facts, or another first file. */
const withFacts = (p: Picture, facts: Partial<Picture["facts"]>): Picture => ({
  ...p,
  facts: { ...p.facts, ...facts },
});

/** A picture whose leading file is of this kind. */
const asKind = (p: Picture, kind: "raw" | "video" | "source" | "pdf" | "other"): Picture => {
  const st = p.stack as NonNullable<Picture["stack"]>;
  return {
    ...p,
    stack: { ...st, files: [{ ...(st.files[0] as (typeof st.files)[number]), kind }] },
  };
};

/** A picture's stack, which the trip's pictures have. */
const stackOf = (p: Picture | undefined) => p?.stack as NonNullable<Picture["stack"]>;

const context = { album: ANT, duplicates: duplicatesOf(TRIP_MEDIA) };

/** Whether a picture is missing a value, as the Missing facet reads it with an album open. */
const missing = (p: Picture, album: string | undefined, value: string): boolean =>
  passes(p, { ...NO_FILTER, values: { missing: [value] } }, { album });

/** The names of the pictures a filter's values leave. */
const left = (values: Record<string, string[]>, ctx = context): string[] =>
  ALL.filter((p) => passes(p, { ...NO_FILTER, values }, ctx)).map(
    (p) => p.stack?.files[0]?.name ?? p.cloud?.name ?? "",
  );

describe("what a picture is", { tags: ["smoke"] }, () => {
  test("its kind, its folder, and the pictures that share pixels", () => {
    expect(typeOf(a as Picture)).toBe("photo");
    expect(typeOf(cloud as Picture)).toBe("photo");
    expect(typeOf(asKind(a as Picture, "raw"))).toBe("raw");
    expect(typeOf(asKind(a as Picture, "video"))).toBe("film");
    expect(typeOf(asKind(a as Picture, "source"))).toBe("film");
    expect(typeOf(asKind(a as Picture, "pdf"))).toBe("pdf");
    expect(typeOf(asKind(a as Picture, "other"))).toBe("other");
    expect(folderOf(a as Picture)).toBe("/pics/trip");
    expect(folderOf(cloud as Picture)).toBeUndefined();
    const top = {
      ...(a as Picture),
      stack: { ...stackOf(a), files: [{ file: "/a.jpg", kind: "image" as const, name: "a.jpg" }] },
    };
    expect(folderOf(top)).toBe("/");
    expect([...duplicatesOf(TRIP_MEDIA)]).toEqual([(c as Picture).id]);
    expect(duplicatesOf(undefined).size).toBe(0);
  });

  test("what it needs: missing facts, problems, and whether it needs attention", () => {
    expect(issuesOf(a as Picture, context).map((i) => i.id)).toEqual(["place", "zone"]);
    expect(issuesOf(c as Picture, context).map((i) => i.id)).toEqual([
      "alt",
      "place",
      "zone",
      "duplicate",
    ]);
    expect(issuesOf(e as Picture, context).map((i) => i.id)).toContain("pair");
    // A person named with no release, but a pet needs none.
    const named = withFacts(a as Picture, {
      who: ["Family|Ana", "Pets|Rex"],
      lat: 1,
      lon: 1,
      zone: "+01:00",
    });
    expect(issuesOf(named, context).map((i) => i.id)).toEqual(["release"]);
    expect(issuesOf(withFacts(named, { release: "unlimited" }), context)).toEqual([]);
    expect(needsAttention(withFacts(named, { release: "unlimited" }), context)).toBe(false);
    expect(needsAttention(a as Picture, context)).toBe(true);
  });

  test("a client gallery's photo needs no alt text or release, open or not", () => {
    const LEE = "studio/clients/lee-party";
    const bare = withFacts(c as Picture, {
      who: ["Family|Ana"],
      lat: 1,
      lon: 1,
      zone: "+01:00",
    });
    expect(issuesOf(bare, context).map((i) => i.id)).toEqual(["alt", "release", "duplicate"]);
    expect(issuesOf(bare, { ...context, album: LEE }).map((i) => i.id)).toEqual(["duplicate"]);
    expect(missing(bare, LEE, "alt")).toBe(false);
    expect(missing(bare, LEE, "release")).toBe(false);
    expect(missing(bare, ANT, "alt")).toBe(true);
    // With no album open, by its cloud copy's.
    const { alt: _alt, ...facts } = cloudPicture(1).facts;
    const own = cloudPicture(1);
    const theirs = {
      ...own,
      facts,
      cloud: { ...own.cloud, ref: { album: LEE, entry: "p1" } },
    } as Picture;
    expect(missing(theirs, undefined, "alt")).toBe(false);
  });
});

describe("the facets past state", { tags: ["smoke"] }, () => {
  test("to review: unsaved edits, suggestions and site edits", () => {
    const touched = new Map([
      [(a as Picture).id, { changed: true, suggestion: false }],
      [(b as Picture).id, { changed: false, suggestion: true, siteEdit: true }],
    ]);
    const ctx = { ...context, touched };
    expect(left({ review: ["edits"] }, ctx)).toEqual(["a.jpg"]);
    expect(left({ review: ["suggestions"] }, ctx)).toEqual(["b.jpg"]);
    expect(left({ review: ["site-edits"] }, ctx)).toEqual(["b.jpg"]);
    expect(left({ review: ["edits"] })).toEqual([]);
    expect(left({ quick: ["edits"] }, ctx)).toEqual(["a.jpg"]);
    expect(left({ quick: ["suggestions"] }, ctx)).toEqual(["b.jpg"]);
  });

  test("problems, missing tags, kind, rating and the quick filters", () => {
    expect(left({ problem: ["duplicate"] })).toEqual(["c.jpg"]);
    expect(left({ problem: ["pair"] })).toEqual(["e.jpg"]);
    expect(left({ problem: ["disagree"] })).toEqual([]);
    expect(left({ missing: ["what"] })).toEqual([]);
    expect(left({ missing: ["who"] })).toHaveLength(ALL.length);
    expect(left({ kind: ["photo"] })).toHaveLength(ALL.length);
    expect(left({ rating: ["0"] })).toHaveLength(ALL.length);
    expect(left({ rating: ["5"] })).toEqual([]);
    expect(left({ quick: ["next"] })).toEqual(["b.jpg", "c.jpg", "d.jpg", "e.jpg", "f.jpg"]);
    // The cloud picture is site only, on the site with its alt text, but no place or zone.
    expect(left({ quick: ["attention"] })).toContain("IMG_9.jpg");
  });

  test("the album's own values: cameras, folders, tags and places, each once", () => {
    const pictures = [
      withFacts(a as Picture, { who: ["Family|Ana"], town: "Ushuaia", country: "Argentina" }),
      { ...(b as Picture), stack: { ...stackOf(b), camera: "EOS R8" } },
      {
        ...(d as Picture),
        stack: { ...stackOf(d), gear: [{ kind: "camera" as const, name: "Canon EOS R8" }] },
      },
      {
        ...(cloud as Picture),
        facts: { ...(cloud as Picture).facts, state: "Tierra del Fuego", town: "" },
      },
    ];
    const facets = facetsFor(pictures);
    const values = (id: string) => facets.find((f) => f.id === id)?.values.map((v) => v.name);
    expect(values("camera")).toEqual(["Canon EOS R8", "EOS R8"]);
    expect(values("folder")).toEqual(["trip"]);
    expect(values("who")).toEqual(["Ana"]);
    expect(values("what")).toEqual(["Ice", "penguin"]);
    expect(values("place")).toEqual(["Tierra del Fuego", "Ushuaia, Argentina"]);
    // A state facet's values don't depend on the album.
    expect(facets.find((f) => f.id === "state")).toBe(FACETS.find((f) => f.id === "state"));
    const pass = (picked: Record<string, string[]>) =>
      pictures.filter((p) => passes(p, { ...NO_FILTER, values: picked }, context)).length;
    expect(pass({ camera: ["EOS R8"] })).toBe(1);
    expect(pass({ folder: ["/pics/trip"] })).toBe(3);
    expect(pass({ who: ["Family|Ana"] })).toBe(1);
    expect(pass({ place: ["Ushuaia, Argentina", "Tierra del Fuego"] })).toBe(2);
    // A chip names a found value by its short name, with its full one for the tip.
    expect(
      pickedOf({ ...NO_FILTER, values: { who: ["Family|Ana"], folder: ["/gone"] } }, facets),
    ).toEqual([
      { facet: "folder", value: "/gone", name: "Folder: /gone" },
      { facet: "who", value: "Family|Ana", name: "Who: Ana", full: "Who: Family › Ana" },
    ]);
  });

  test("a date range: from, to, or both; a picture with no day is outside any", () => {
    const from = `from:2024-12-29`;
    const to = `to:2024-12-28`;
    expect(left({ date: [from] })).toEqual(["d.jpg", "e.jpg"]);
    expect(left({ date: [to] })).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
    expect(left({ date: [from, "to:2024-12-29"] })).toEqual(["d.jpg", "e.jpg"]);
    expect(left({ date: [from, to] })).toEqual([]);
    const picked = pickedOf({ ...NO_FILTER, values: { date: [from, to] } }, [DATE_FACET]);
    expect(picked.map((p) => p.name)).toEqual([
      expect.stringMatching(/^From Dec 29, 2024$/),
      expect.stringMatching(/^To Dec 28, 2024$/),
    ]);
  });

  test("the quick filters count among the rest, with their All, and never show as chips", () => {
    const filter = { ...NO_FILTER, values: { quick: ["next"], change: ["new"] } };
    const counts = countsOf(ALL, filter, context, [QUICK_FACET, CHANGE_FACET]);
    expect(counts["quick"]?.[""]).toBe(4);
    expect(counts["quick"]?.["next"]).toBe(4);
    expect(pickedOf(filter).map((p) => p.name)).toEqual(["Change: New"]);
    expect(cloudPicture(1).where).toBe("cloud");
    // Counted alone, as the quick filters' bar counts them, the other facets still filter.
    const alone = countsOf(ALL, filter, context, [QUICK_FACET]);
    expect(alone["quick"]).toEqual(counts["quick"]);
    expect(alone["quick"]?.[""]).toBeLessThan(
      countsOf(ALL, NO_FILTER, context)["quick"]?.[""] ?? 0,
    );
  });
});
