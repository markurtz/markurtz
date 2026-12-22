// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The place sums: changes laid over pictures, the changes a place by hand makes (the town alone
// for a picture only in the cloud), pasted points, a copied place, and a fill's suggestions.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import {
  changeOf,
  editsOf,
  keyOfIds,
  keyOfPicture,
  knownOf,
  layOver,
  namedPictures,
  parsePoint,
  placeChanges,
  placeOfPicture,
  placeValues,
  suggestionChanges,
  textOfFact,
  waitingOn,
} from "../../../../src/page/places/model.ts";
import { cloudPicture, picture, stack } from "../../../helpers/page.ts";

const a = picture(stack("a.jpg", "2024-12-28T09:00:00"));
const b = picture(stack("b.jpg", "2024-12-28 10:00:00"), "local");
const sky = cloudPicture(9, "2024-12-28 12:00:00");
const placed: Picture = {
  ...a,
  id: "/pics/trip/p.jpg",
  facts: { ...a.facts, lat: -54.8, lon: -68.3, town: "Ushuaia", country: "Argentina" },
  cloud: {
    ...(a.cloud as NonNullable<Picture["cloud"]>),
    ref: { album: "studio/albums/antarctica", entry: "p" },
  },
  stack: {
    ...(a.stack as NonNullable<Picture["stack"]>),
    id: "/pics/trip/p.jpg",
    files: [{ file: "/pics/trip/p.jpg", kind: "image", name: "p.jpg" }],
  },
};
const USHUAIA = {
  lat: -54.8,
  lon: -68.3,
  town: "Ushuaia",
  country: "Argentina",
  countryCode: "AR",
};

describe("the place sums", { tags: ["smoke"] }, () => {
  test("a fact as a change keeps it", () => {
    expect(textOfFact(a, "what")).toEqual(["penguin"]);
    expect(textOfFact(placed, "lat")).toBe("-54.8");
    expect(textOfFact(a, "zone")).toBeUndefined();
  });

  test("lays changes over pictures, the last one winning, and says where each value came from", () => {
    const place = placeChanges([a, b], USHUAIA);
    const later = {
      ...changeOf("time", "Time", [a], {
        taken: "2024-12-28 09:30:00",
        zone: "-03:00",
        lat: "bad",
        lon: "",
      }),
      source: "suggestion" as const,
      reason: "Timeline",
    };
    // Only the facts it follows: the title beside the zone lays nothing.
    const tags = changeOf("tags", "Tags", [a], { title: "x", zone: "-03:00" });
    const [la, lb, lsky] = layOver([a, b, sky], [...place, later, tags]);
    expect(la).toMatchObject({
      taken: "2024-12-28 09:30:00",
      zone: "-03:00",
      lat: undefined,
      lon: undefined,
      town: "Ushuaia",
      pending: {
        lat: { source: "suggested", reason: "Timeline", change: later.id },
        town: { source: "changed", change: place[0]?.id },
      },
    });
    expect(lb).toMatchObject({ lat: -54.8, lon: -68.3, taken: "2024-12-28 10:00:00" });
    expect(lsky).toMatchObject({ town: "Ushuaia", pending: {} });
    // A set to a list (no such fact as a place) lays nothing.
    const odd = { ...changeOf("odd", "Odd", [a], {}), set: { taken: ["x"] } };
    expect(layOver([a], [odd])[0]?.taken).toBeUndefined();
  });

  test("keys and names a set of pictures", () => {
    expect(keyOfIds(["b", "a"])).toBe(keyOfIds(["a", "b"]));
    expect(keyOfIds(["a"])).not.toBe(keyOfIds(["b"]));
    expect(namedPictures([a])).toBe("a.jpg");
    expect(namedPictures([a, b])).toBe("2 pictures");
  });

  test("a place by hand: the point and names here, the town alone in the cloud", () => {
    // Every name is set, cleared where the new place has none: no old name stays behind.
    expect(placeValues({ lat: 1, lon: 2 })).toEqual({
      lat: "1.000000",
      lon: "2.000000",
      town: "",
      state: "",
      country: "",
      countryCode: "",
    });
    const [here, cloud] = placeChanges([a, sky], USHUAIA);
    expect(here).toMatchObject({
      title: "Place: Ushuaia for a.jpg",
      set: { lat: "-54.800000", lon: "-68.300000", town: "Ushuaia", countryCode: "AR" },
      targets: [{ ref: { files: ["/pics/trip/a.jpg"] }, was: { lat: undefined } }],
      source: "edit",
    });
    expect(cloud).toMatchObject({
      title: "Town: Ushuaia for IMG_9.jpg",
      set: { town: "Ushuaia", state: "", country: "Argentina", countryCode: "AR" },
    });
    expect(cloud?.set).not.toHaveProperty("lat");
    // A bare point names itself, and gives the cloud nothing to set.
    expect(placeChanges([a, sky], { lat: 1, lon: 2 })).toEqual([
      expect.objectContaining({ title: "Place: 1.0000, 2.0000 for a.jpg" }),
    ]);
    expect(placeChanges([], USHUAIA)).toEqual([]);
  });

  test("a suggestion keeps its reason", () => {
    expect(
      changeOf("x", "X", [a], { alt: "y" }, { source: "suggestion", reason: "why" }),
    ).toMatchObject({
      source: "suggestion",
      reason: "why",
    });
  });

  test("reads pasted points and map links", () => {
    expect(parsePoint("-54.80, -68.30")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("-54.8 -68.3")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("-54.8°, -68.3°")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("https://maps.example/@-54.8,-68.3,15z")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("https://maps.example/?q=-54.8,-68.3")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("Ushuaia")).toBeUndefined();
    expect(parsePoint("95, 10")).toBeUndefined();
    expect(parsePoint("10, 190")).toBeUndefined();
  });

  test("copies a picture's place, if it has one", () => {
    const [lp, la] = layOver([placed, a], []);
    expect(placeOfPicture(lp as never)).toEqual({
      ...USHUAIA,
      countryCode: undefined,
      state: undefined,
    });
    expect(placeOfPicture(la as never)).toBeUndefined();
    // A place set by hand is copied whole, never mixed with the file's old names.
    const [moved] = layOver(
      [placed],
      placeChanges([placed], { lat: 48.85, lon: 2.35, town: "Paris", countryCode: "FR" }),
    );
    expect(placeOfPicture(moved as never)).toEqual({
      lat: 48.85,
      lon: 2.35,
      town: "Paris",
      state: undefined,
      country: undefined,
      countryCode: "FR",
    });
    const [state] = layOver([placed], [changeOf("s", "S", [placed], { state: "Texas" })]);
    expect(state?.state).toBe("Texas");
  });

  test("a fill's suggestions as changes, a picture each", () => {
    const changes = suggestionChanges(
      "places",
      [a, b],
      [
        { target: 0, set: { lat: "1", lon: "2" }, was: { lat: "" }, reasons: ["Timeline"] },
        { target: 1, set: { taken: "2024-12-28 10:05:00" }, was: {}, reasons: [] },
        { target: 7, set: { lat: "1" }, was: {}, reasons: [] },
      ],
    );
    expect(changes).toEqual([
      expect.objectContaining({
        id: `fill:${keyOfPicture(a)}`,
        title: "Place for a.jpg",
        reason: "Timeline",
        source: "suggestion",
      }),
      expect.objectContaining({ title: "Time for b.jpg", reason: "Suggest places" }),
    ]);
    expect(
      suggestionChanges(
        "all",
        [a],
        [{ target: 0, set: { lat: "1", zone: "-03:00" }, was: {}, reasons: [] }],
      ),
    ).toEqual([
      expect.objectContaining({
        title: "Place and time for a.jpg",
        reason: "Suggest places and times",
      }),
    ]);
  });

  test("tools build on edits only; suggestions waiting are counted", () => {
    const edit = changeOf("t", "T", [a], { taken: "2024-12-28 09:30:00" });
    const guess = {
      ...changeOf("f", "F", [b], { zone: "-03:00", lat: "1" }),
      source: "suggestion" as const,
    };
    expect(editsOf([edit, guess])).toEqual([edit]);
    const laid = layOver([a, b], [edit, guess]);
    expect(waitingOn(laid, ["taken", "zone"])).toBe(1);
    expect(waitingOn(laid, ["taken"])).toBe(0);
  });

  test("what a fill takes as known: place and time set by hand, for each file", () => {
    const edit = changeOf("p", "P", [placed], {
      lat: "1.5",
      town: "",
      alt: "x",
      what: ["y"],
    } as never);
    const guess = { ...changeOf("g", "G", [a], { lat: "2" }), source: "suggestion" as const };
    expect(knownOf([placed, a, sky], [edit, guess])).toEqual([
      { file: "/pics/trip/p.jpg", set: { lat: "1.5", town: "" } },
    ]);
  });

  test("a picture's key outlasts its id, and two copies of one picture keep two keys", () => {
    const st = a.stack as NonNullable<Picture["stack"]>;
    const copy = {
      ...b,
      stack: { ...(b.stack as NonNullable<Picture["stack"]>), fingerprint: "f1" },
    };
    expect(keyOfPicture({ ...a, stack: { ...st, fingerprint: "f1" } })).toBe("/pics/trip/a.jpg");
    expect(keyOfPicture(copy)).toBe("/pics/trip/b.jpg");
    expect(keyOfPicture(sky)).toBe(`${sky.cloud?.ref.album}#${sky.cloud?.ref.entry}`);
    expect(
      keyOfPicture({
        ...a,
        cloud: undefined,
        stack: { ...st, files: [], fingerprint: "f2" },
      } as never),
    ).toBe("f2");
    expect(keyOfPicture({ ...a, cloud: undefined, stack: { ...st, files: [] } } as never)).toBe(
      a.id,
    );
  });
});
