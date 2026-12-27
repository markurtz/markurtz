// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Places and times' sums: where and when each picture is, and the edits a place, a shift, a zone
// or a fill makes, waiting for Save edits.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  fillEdits,
  movedOf,
  parsePoint,
  placeEdits,
  placeClearEdits,
  placeText,
  spanOf,
  spotOf,
  timeEdits,
  timeSetEdits,
  timeText,
  townText,
} from "../../../../../src/site/panel/places/model.ts";

/** A picture with files here, and these facts. */
const pic = (name: string, facts: Record<string, unknown> = {}): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: { files: [{ file: `/p/${name}` }, { file: `/p/${name}.xmp` }] },
  }) as unknown as Picture;

/** A picture only in the cloud. */
const cloud = (name: string, facts: Record<string, unknown> = {}): Picture =>
  ({ id: `a#${name}`, where: "cloud", facts, cloud: { name } }) as unknown as Picture;

describe("where and when a picture is", { tags: ["smoke"] }, () => {
  test("from its facts, a waiting edit's text read as numbers", () => {
    const s = spotOf(
      pic("a.jpg", { lat: "-54.8", lon: -68.3, taken: "2024-12-24 10:00:00.50", zone: "-03:00" }),
    );
    expect(s).toMatchObject({
      name: "a.jpg",
      files: ["/p/a.jpg", "/p/a.jpg.xmp"],
      lat: -54.8,
      lon: -68.3,
      // With its hundredths, so a shift writes them back and the file's own are kept.
      taken: "2024-12-24 10:00:00.50",
      zone: "-03:00",
    });
    expect(spotOf(pic("b.jpg", { lat: "", lon: 1 }))).not.toHaveProperty("lat");
    expect(spotOf(pic("c.jpg", { taken: "2024:12:24 10:00:00+01:00" })).zone).toBe("+01:00");
    expect(spotOf(cloud("d.jpg")).files).toEqual([]);
    expect(spotOf(cloud("e.jpg")).name).toBe("e.jpg");
    expect(spotOf({ id: "a#7", facts: {} } as unknown as Picture).name).toBe("a#7");
  });

  test("in words", () => {
    expect(placeText(spotOf(pic("a", { town: "Ushuaia", country: "Argentina" })))).toBe(
      "Ushuaia, Argentina",
    );
    expect(placeText(spotOf(pic("a", { lat: 1.23456, lon: 2 })))).toBe("1.23°N 2.00°E");
    expect(placeText(spotOf(pic("a")))).toBe("No place");
    // A region alone is a place, said once when its country has the same name.
    const ice = spotOf(pic("a", { state: "Antarctica", country: "Antarctica" }));
    expect(placeText(ice)).toBe("Antarctica");
    const region = spotOf(pic("b", { state: "Tierra del Fuego" }));
    expect(placeText(region)).toBe("Tierra del Fuego");
    // And one that can be cleared.
    expect(placeClearEdits([region], "Clear place")).toEqual([
      {
        title: "Clear place",
        edit: {
          files: region.files,
          set: {},
          clear: ["location", "town", "state", "country", "countryCode"],
        },
      },
    ]);
    expect(timeText(spotOf(pic("a", { taken: "2024-12-24 10:00:00", zone: "-03:00" })))).toBe(
      "2024-12-24 10:00:00 -03:00",
    );
    expect(timeText(spotOf(pic("a", { taken: "2024-12-24 10:00:00.25" })))).toBe(
      "2024-12-24 10:00:00",
    );
    expect(timeText(spotOf(pic("a")))).toBe("No time");
  });
});

describe("a place", { tags: ["smoke"] }, () => {
  test("typed as a point, or not", () => {
    expect(parsePoint(" -54.8, -68.3 ")).toEqual({ lat: -54.8, lon: -68.3 });
    expect(parsePoint("10 20")).toEqual({ lat: 10, lon: 20 });
    // As the tool itself shows a point, pasted back.
    expect(parsePoint("54.79°S 68.29°W")).toEqual({ lat: -54.79, lon: -68.29 });
    expect(parsePoint(" 48.85 n, 2.35 e ")).toEqual({ lat: 48.85, lon: 2.35 });
    expect(parsePoint("95°N 10°E")).toBe("off");
    expect(parsePoint("Ushuaia")).toBeUndefined();
    // Past the poles or the date line, or 0, 0 (a camera with no GPS fix): no place on Earth.
    expect(parsePoint("95, 0")).toBe("off");
    expect(parsePoint("91, 200")).toBe("off");
    expect(parsePoint("0, 0")).toBe("off");
    expect(parsePoint("0, 1")).toEqual({ lat: 0, lon: 1 });
  });

  test("sets every place fact it names and clears the rest", () => {
    const [held] = placeEdits([spotOf(pic("a"))], { lat: 1, lon: 2, town: "X", state: "" });
    expect(held?.edit).toEqual({
      files: ["/p/a", "/p/a.xmp"],
      set: { lat: "1", lon: "2", town: "X" },
      clear: ["location", "state", "country", "countryCode"],
    });
    expect(townText({ town: "Ushuaia", country: "Argentina" })).toBe("Ushuaia, Argentina");
    expect(townText({ lat: 1, lon: 2 })).toBe("1.00°N 2.00°E");
    expect(townText({ location: "Neko Harbor", country: "Antarctica" })).toBe(
      "Neko Harbor, Antarctica",
    );
    expect(townText({})).toBe("No place");
    // A region named as its country is said once.
    expect(townText({ state: "Antarctica", country: "Antarctica" })).toBe("Antarctica");
  });

  test("as one edit for all the pictures with files here", () => {
    const town = { lat: 1, lon: 2, town: "X", state: "S", country: "C", countryCode: "CC" };
    expect(placeEdits([spotOf(cloud("c"))], town)).toEqual([]);
    const [edit] = placeEdits([spotOf(pic("a")), spotOf(cloud("c"))], town);
    expect(edit?.title).toBe("Place X, S, C: 1 picture");
    expect(edit?.edit.files).toEqual(["/p/a", "/p/a.xmp"]);
    // A new place's names stand in for the old: a named place it had goes.
    expect(edit?.edit.clear).toEqual(["location"]);
    expect(placeEdits([spotOf(pic("a")), spotOf(pic("b"))], { lat: 1, lon: 2 })[0]).toMatchObject({
      title: "Place 1.00°N 2.00°E: 2 pictures",
      edit: { clear: ["location", "town", "state", "country", "countryCode"] },
    });
  });

  test("a picture keeps its own GPS point, alone or not, unless Replace says to move it", () => {
    const town = { lat: -54.8, lon: -68.3, town: "Ushuaia", country: "Argentina" };
    const gps = (name: string) => {
      const p = pic(name, { lat: -54.79, lon: -68.29 });
      return { ...p, stack: { ...p.stack, facts: p.facts } } as unknown as Picture;
    };
    const edits = placeEdits([spotOf(pic("a")), spotOf(gps("g"))], town);
    expect(edits.map((e) => [e.edit.files[0], e.edit.set])).toEqual([
      ["/p/a", { lat: "-54.8", lon: "-68.3", town: "Ushuaia", country: "Argentina" }],
      ["/p/g", { town: "Ushuaia", country: "Argentina" }],
    ]);
    expect(placeEdits([spotOf(gps("g"))], town)[0]?.edit.set).not.toHaveProperty("lat");
    expect(placeEdits([spotOf(gps("g"))], town, { replace: true })[0]?.edit.set).toMatchObject({
      lat: "-54.8",
    });
    // A named place with no town: its name, and no town is asked for.
    expect(
      placeEdits([spotOf(pic("a"))], { lat: -64.84, lon: -62.53, location: "Neko Harbor" })[0]
        ?.edit,
    ).toMatchObject({ set: { location: "Neko Harbor", lat: "-64.84" } });
  });
});

describe("a time", { tags: ["smoke"] }, () => {
  const at = spotOf(pic("a", { taken: "2024-12-24 10:00:00", zone: "-03:00" }));
  const bare = spotOf(pic("b", { taken: "2024-12-24 10:00:00" }));

  test("a time of its own: one edit, none when nothing changes or nothing can be written", () => {
    expect(timeSetEdits(at, "2024-12-24 11:00:00")).toEqual([
      {
        title: "Time set for a",
        edit: { files: ["/p/a", "/p/a.xmp"], set: { taken: "2024-12-24 11:00:00" } },
      },
    ]);
    expect(timeSetEdits(at, "2024-12-24 10:00:00", "-03:00")).toEqual([]);
    expect(timeSetEdits({ ...at, files: [] }, "2024-12-24 11:00:00")).toEqual([]);
  });

  test("a time of its own keeps hundredths it didn't change, and takes a zone off", () => {
    const fine = spotOf(pic("a", { taken: "2024-12-24 10:00:00.25", zone: "-03:00" }));
    expect(timeSetEdits(fine, "2024-12-24 10:00:00", "-03:00")).toEqual([]);
    expect(timeSetEdits(fine, "2024-12-24 10:00:00.25")).toEqual([]);
    expect(timeSetEdits(fine, "2024-12-24 10:00:01")[0]?.edit.set).toEqual({
      taken: "2024-12-24 10:00:01",
    });
    expect(timeSetEdits(fine, "2024-12-24 10:00:00", "")[0]?.edit).toEqual({
      files: ["/p/a", "/p/a.xmp"],
      clear: ["zone"],
    });
    // No zone to take off, and none given: nothing.
    expect(timeSetEdits(bare, "2024-12-24 10:00:00", "")).toEqual([]);
    // A shift and a zone that keeps the moment move the hundredths with the time.
    expect(movedOf(fine, { kind: "shift", ms: 60_000 })).toEqual({
      taken: "2024-12-24 10:01:00.25",
    });
    expect(movedOf(fine, { kind: "zone", zone: "+01:00", keep: "moment" })).toEqual({
      taken: "2024-12-24 14:00:00.25",
      zone: "+01:00",
    });
  });

  test("shifted, or given a zone keeping the moment or the clock reading", () => {
    expect(movedOf(spotOf(pic("n")), { kind: "shift", ms: 1 })).toBeUndefined();
    expect(movedOf(at, { kind: "shift", ms: 3_600_000 })).toEqual({ taken: "2024-12-24 11:00:00" });
    expect(movedOf(at, { kind: "zone", zone: "+01:00", keep: "moment" })).toEqual({
      taken: "2024-12-24 14:00:00",
      zone: "+01:00",
    });
    expect(movedOf(at, { kind: "zone", zone: "Europe/Paris", keep: "clock" })).toEqual({
      taken: "2024-12-24 10:00:00",
      zone: "+01:00",
    });
    // With no zone yet the moment isn't known: the clock reading stays.
    expect(movedOf(bare, { kind: "zone", zone: "+01:00", keep: "moment" })).toEqual({
      taken: "2024-12-24 10:00:00",
      zone: "+01:00",
    });
    expect(movedOf(at, { kind: "zone", zone: "-03:00", keep: "clock" })).toBeUndefined();
    expect(movedOf(at, { kind: "zone", zone: "Nowhere/Else", keep: "clock" })).toBeUndefined();
  });

  test("in words, and as one edit a picture", () => {
    const titled = (op: Parameters<typeof timeEdits>[1]) => timeEdits([at], op)[0]?.title;
    expect(titled({ kind: "shift", ms: -1_800_000 })).toBe("Time -30m: a");
    expect(titled({ kind: "zone", zone: "+01:00", keep: "clock" })).toBe(
      "Zone +01:00, keeping the clock reading: a",
    );
    expect(titled({ kind: "zone", zone: "+01:00", keep: "moment" })).toBe(
      "Zone +01:00, keeping the moment: a",
    );
    expect(
      timeEdits([at, bare, spotOf(cloud("c", { taken: "2024-12-24 10:00:00" }))], {
        kind: "shift",
        ms: 60_000,
      }),
    ).toEqual([
      {
        title: "Time +1m: a",
        edit: { files: ["/p/a", "/p/a.xmp"], set: { taken: "2024-12-24 10:01:00" } },
      },
      {
        title: "Time +1m: b",
        edit: { files: ["/p/b", "/p/b.xmp"], set: { taken: "2024-12-24 10:01:00" } },
      },
    ]);
    expect(timeEdits([at], { kind: "zone", zone: "+01:00", keep: "clock" })[0]?.edit.set).toEqual({
      zone: "+01:00",
    });
    expect(timeEdits([at], { kind: "shift", ms: 0 })).toEqual([]);
  });

  test("the days the pictures cover, with half a day either side", () => {
    expect(spanOf([spotOf(pic("n"))])).toBeUndefined();
    const half = 12 * 3_600_000;
    expect(spanOf([at, bare])).toEqual({
      from: Date.UTC(2024, 11, 24, 10) - half,
      to: Date.UTC(2024, 11, 24, 13) + half,
    });
  });
});

describe("a fill's suggestions", { tags: ["smoke"] }, () => {
  test("one edit a picture, with why; none for a picture it doesn't know or an empty one", () => {
    const spots = [spotOf(pic("a")), spotOf(pic("b"))];
    expect(
      fillEdits(spots, [
        { target: 0, set: { lat: "1", lon: "2" }, reasons: ["Timeline", "neighbor"], notes: [] },
        { target: 1, set: {}, reasons: [], notes: [] },
        { target: 5, set: { lat: "1" }, reasons: [], notes: [] },
      ]),
    ).toEqual([
      {
        title: "Place for a (Timeline, neighbor)",
        edit: { files: ["/p/a", "/p/a.xmp"], set: { lat: "1", lon: "2" } },
      },
    ]);
  });
});
