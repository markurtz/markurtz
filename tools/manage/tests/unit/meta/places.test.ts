// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tracks, distances, neighbors, and towns from exiftool's own database.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Outline } from "../../../src/meta/geo.ts";
import type { GeoNamesService, Named, NotNow } from "../../../src/meta/online.ts";
import {
  fromNeighbors,
  Gazetteer,
  meters,
  NEAR_DEFAULT,
  parseGpx,
  fromNumbers,
  trackAt,
  type TrackPoint,
} from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { FIXTURES } from "../../helpers/media.ts";
import { tempFolder } from "../../helpers/temp.ts";

const GAZETTEER_KEEP = 20_000;

const T0 = Date.UTC(2024, 11, 24, 13);
const MIN = 60_000;
const track = parseGpx(readFileSync(join(FIXTURES, "track.gpx"), "utf8"));

describe("places", { tags: ["sanity"] }, () => {
  test("reads a GPX track's timed points", () => {
    expect(track).toHaveLength(4);
    expect(track[0]).toEqual({ lat: -54.807, lon: -68.307, at: T0 });
    expect(
      parseGpx(
        '<trkpt lat="1" lon="2"></trkpt><trkpt lat="1"><time>2024-01-01T00:00:00Z</time></trkpt>',
      ),
    ).toEqual([]);
    // Either kind of quote; a point whose numbers aren't numbers is none.
    expect(
      parseGpx(
        "<trkpt lat='1.5' lon='-2.5'><time>2024-01-01T00:00:00Z</time></trkpt>" +
          '<trkpt lat="north" lon="2"><time>2024-01-01T00:01:00Z</time></trkpt>',
      ),
    ).toEqual([{ lat: 1.5, lon: -2.5, at: Date.UTC(2024, 0, 1) }]);
  });

  test("a track across the date line is followed the short way round", () => {
    const across = [
      { lat: 0, lon: 179, at: T0 },
      { lat: 0, lon: -179, at: T0 + 10 * MIN },
    ];
    expect(trackAt(across, T0 + 5 * MIN)).toEqual({ lat: 0, lon: 180 });
    expect(trackAt(across, T0 + 7.5 * MIN)).toEqual({ lat: 0, lon: -179.5 });
    const back = [
      { lat: 0, lon: -179, at: T0 },
      { lat: 0, lon: 179, at: T0 + 10 * MIN },
    ];
    expect(trackAt(back, T0 + 2.5 * MIN)).toEqual({ lat: 0, lon: -179.5 });
  });

  test("where the track was, between points and a little past its ends", () => {
    expect(trackAt(track, T0 + 10 * MIN)).toEqual({ lat: -54.8075, lon: -68.3055 });
    expect(trackAt(track, T0 - 20 * MIN)).toEqual(track[0]);
    expect(trackAt(track, T0 - 40 * MIN)).toBeUndefined();
    expect(trackAt(track, T0 + 80 * MIN)).toEqual(track[3]);
    expect(trackAt(track, T0 + 100 * MIN)).toBeUndefined();
    expect(trackAt([], T0)).toBeUndefined();
    const a = { lat: -54.807, lon: -68.307, at: T0 };
    const b = { lat: -54.808, lon: -68.304, at: T0 + 90 * MIN };
    expect(trackAt([a, b], T0 + 45 * MIN)).toBeUndefined();
    expect(trackAt([a, { ...a }, { ...b, at: T0 + MIN }], T0)).toEqual(a);
    // A Timeline visit, its start and end at one place hours apart, holds every time between.
    const visit = [
      { ...a, stay: T0 },
      { ...a, at: T0 + 180 * MIN, stay: T0 },
    ];
    expect(trackAt(visit, T0 + 90 * MIN)).toEqual({ lat: a.lat, lon: a.lon });
    // A logger's gap does not, however near its ends: it may have gone and come back.
    expect(trackAt([a, { ...a, at: T0 + 180 * MIN }], T0 + 90 * MIN)).toBeUndefined();
    // Nor do two visits' ends at one place.
    expect(
      trackAt(
        [visit[0] as TrackPoint, { ...a, at: T0 + 180 * MIN, stay: T0 + MIN }],
        T0 + 90 * MIN,
      ),
    ).toBeUndefined();
  });

  test("distances", () => {
    expect(Math.round(meters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }))).toBe(111_195);
  });

  test("the same camera's nearest file numbers lend a place", () => {
    const a = { lat: -54.8, lon: -68.3, at: 100, name: "IMG_0100.CR3" };
    const b = { lat: -54.802, lon: -68.3, at: 104, name: "IMG_0104.CR3" };
    expect(fromNumbers(101, [a, b], NEAR_DEFAULT)).toEqual({
      lat: -54.8005,
      lon: -68.3,
      reason: "between IMG_0100.CR3 (1 file before) and IMG_0104.CR3 (3 files after)",
    });
    expect(fromNumbers(120, [a, b], NEAR_DEFAULT)).toBeUndefined();
  });

  test("neighbors lend a place between them, or the nearer one's", () => {
    const a = { lat: -54.8, lon: -68.3, at: T0, name: "a.jpg" };
    const b = { lat: -54.802, lon: -68.3, at: T0 + 20 * MIN, name: "b.jpg" };
    const far = { lat: -55.5, lon: -68.3, at: T0 + 20 * MIN, name: "far.jpg" };
    expect(fromNeighbors(T0 + 5 * MIN, [a, b], NEAR_DEFAULT)).toEqual({
      lat: -54.8005,
      lon: -68.3,
      reason: "between a.jpg (5 min before) and b.jpg (15 min after)",
    });
    expect(fromNeighbors(T0 + 5 * MIN, [a, far], NEAR_DEFAULT)?.reason).toBe(
      "from a.jpg, 5 min before",
    );
    expect(fromNeighbors(T0 + 15 * MIN, [a, far], NEAR_DEFAULT)?.reason).toBe(
      "from far.jpg, 5 min after",
    );
    expect(fromNeighbors(T0 - 5 * MIN, [a], NEAR_DEFAULT)?.reason).toBe("from a.jpg, 5 min after");
    expect(fromNeighbors(T0 + 60 * MIN, [a], NEAR_DEFAULT)).toBeUndefined();
  });

  describe("towns", () => {
    const tool = new ExifTool();
    afterAll(() => tool.close());

    test("the nearest town to a point, and a town by name", async () => {
      const g = new Gazetteer(tool);
      const near = await g.nearest({ lat: -54.8, lon: -68.3 });
      expect(near).toMatchObject({
        town: "Ushuaia",
        state: "Tierra del Fuego",
        country: "Argentina",
        countryCode: "AR",
        timeZone: "America/Argentina/Ushuaia",
      });
      expect(near?.km).toBeLessThan(5);
      expect(await g.nearest({ lat: -54.8, lon: -68.3 })).toBe(near);
      const named = await g.named("Ushuaia");
      expect(named?.at).toEqual({ lat: -54.8108, lon: -68.3161 });
      expect(named?.km).toBeUndefined();
      expect(await g.named("Nowhereville")).toBeUndefined();
    });
  });
});

// The gazetteer's kept answers, a point's name offline and online, and where a place is pinned:
// with a stand-in for exiftool's towns and for the place service, so nothing leaves this machine.
/** exiftool's answer for a town, as `-Geolocation*` gives it. */
const row = (town: string, more: Record<string, unknown> = {}) => ({
  GeolocationCity: town,
  GeolocationCountry: "Argentina",
  ...more,
});

/** A stand-in exiftool that answers each question from `answers`, counting what it was asked. */
const toolOf = (answers: (query: string) => Record<string, unknown>[] | Error) => {
  const asked: string[] = [];
  const tool = {
    json: (args: string[]) => {
      const query = (args[2] ?? "").replace("geolocation=", "");
      asked.push(query);
      const got = answers(query);
      return got instanceof Error ? Promise.reject(got) : Promise.resolve(got);
    },
  } as unknown as ExifTool;
  return { tool, asked };
};

/** A stand-in place service: `names` by "lat,lon", answering `why` for any other spot. */
const serviceOf = (names: Record<string, Named | null>, why: NotNow = "off") =>
  ({
    nameAt: (p: { lat: number; lon: number }) =>
      Promise.resolve(names[`${p.lat},${p.lon}`] ?? (`${p.lat},${p.lon}` in names ? null : why)),
    kept: (p: { lat: number; lon: number }) => names[`${p.lat},${p.lon}`],
  }) as unknown as GeoNamesService;

/** Antarctica as a box around the peninsula. */
const ANTARCTICA: Outline = {
  n: "Antarctica",
  p: [
    [
      [-70, -70],
      [-50, -70],
      [-50, -60],
      [-70, -60],
      [-70, -70],
    ],
  ],
} as Outline;

let dir: string;
beforeEach(() => {
  dir = tempFolder("gazetteer-");
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe("the gazetteer", { tags: ["sanity"] }, () => {
  test("keeps its answers in a file, written a moment later, and reads them on the next launch", async () => {
    vi.useFakeTimers();
    const file = join(dir, "places", "lookups.json");
    const { tool, asked } = toolOf((q) =>
      q === "Ushuaia" ? [row("Ushuaia", { GeolocationPosition: "-54.8 -68.3" })] : [{}],
    );
    const g = new Gazetteer(tool, file);
    expect((await g.named("Ushuaia"))?.at).toEqual({ lat: -54.8, lon: -68.3 });
    expect(await g.named("Nowhere")).toBeUndefined();
    expect(g.size).toBe(2);
    await vi.advanceTimersByTimeAsync(2500);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([
      ["Ushuaia", { town: "Ushuaia", country: "Argentina", at: { lat: -54.8, lon: -68.3 } }],
      ["Nowhere", null],
    ]);
    const next = new Gazetteer(tool, file);
    expect(next.size).toBe(2);
    expect((await next.named("Ushuaia"))?.town).toBe("Ushuaia");
    expect(await next.named("Nowhere")).toBeUndefined();
    expect(asked).toEqual(["Ushuaia", "Nowhere"]);
  });

  test("an answer looked up just before the tool stops is written as it stops", async () => {
    vi.useFakeTimers();
    const file = join(dir, "lookups.json");
    const { tool } = toolOf(() => [row("Ushuaia")]);
    const g = new Gazetteer(tool, file);
    const flushed = vi.fn<() => void>();
    g.online = { flush: flushed } as unknown as NonNullable<Gazetteer["online"]>;
    // Nothing waiting writes nothing of its own; the online names are asked each time.
    g.flush();
    expect(existsSync(file)).toBe(false);
    await g.named("Ushuaia");
    g.flush();
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveLength(1);
    expect(flushed).toHaveBeenCalledTimes(2);
  });

  test("keeps at most its limit, the least recently asked going first", async () => {
    const file = join(dir, "lookups.json");
    const many = Array.from({ length: GAZETTEER_KEEP + 1 }, (_, i) => [`q${i}`, null]);
    writeFileSync(file, JSON.stringify(many));
    const { tool, asked } = toolOf(() => [row("Ushuaia")]);
    const g = new Gazetteer(tool, file);
    expect(g.size).toBe(GAZETTEER_KEEP);
    // q1 asked again moves to the end; a new question then pushes out q2, the oldest.
    expect(await g.named("q1")).toBeUndefined();
    await g.named("new");
    expect(g.size).toBe(GAZETTEER_KEEP);
    expect(await g.named("q1")).toBeUndefined();
    expect((await g.named("q2"))?.town).toBe("Ushuaia");
    expect(asked).toEqual(["new", "q2"]);
    g.save();
  });

  test("a file it can't read starts empty; a question exiftool fails is asked again", async () => {
    const file = join(dir, "lookups.json");
    writeFileSync(file, "not json");
    let fail = true;
    const { tool, asked } = toolOf(() => (fail ? new Error("exiftool stopped") : [row("Ushuaia")]));
    const g = new Gazetteer(tool, file);
    expect(g.size).toBe(0);
    await expect(g.named("Ushuaia")).rejects.toThrow("exiftool stopped");
    fail = false;
    expect((await g.named("Ushuaia"))?.town).toBe("Ushuaia");
    expect(asked).toEqual(["Ushuaia", "Ushuaia"]);
  });

  test("without a file nothing is written", async () => {
    const g = new Gazetteer(toolOf(() => [row("Ushuaia")]).tool);
    await g.named("Ushuaia");
    g.save();
    expect(g.size).toBe(1);
  });
});

describe("a point's name", { tags: ["sanity"] }, () => {
  const NEKO = { lat: -64.84, lon: -62.53 };
  const SEA = { lat: -58, lon: -65 };

  test("the service's, when it names the spot", async () => {
    const g = new Gazetteer(toolOf(() => [row("Puerto Williams")]).tool);
    g.online = serviceOf({
      [`${NEKO.lat},${NEKO.lon}`]: { location: "Neko Harbor", country: "Antarctica", at: NEKO },
    });
    expect(await g.nameAt(NEKO)).toEqual({
      location: "Neko Harbor",
      country: "Antarctica",
      at: NEKO,
      source: "online",
    });
  });

  test("offline: a town within 25 km, else the outline the point is in, both asked again later", async () => {
    const { tool } = toolOf((q) =>
      q.startsWith("-54")
        ? [
            row("Ushuaia", {
              GeolocationRegion: "Tierra del Fuego",
              GeolocationCountryCode: "AR",
              GeolocationDistance: 3,
            }),
          ]
        : [row("Puerto Williams", { GeolocationDistance: 400 })],
    );
    const g = new Gazetteer(tool);
    g.outlines = () => [ANTARCTICA];
    expect(await g.nameAt({ lat: -54.8, lon: -68.3 })).toEqual({
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "AR",
      at: { lat: -54.8, lon: -68.3 },
      km: 3,
      source: "town",
      later: true,
    });
    expect(await g.nameAt(NEKO)).toEqual({
      country: "Antarctica",
      at: NEKO,
      source: "outline",
      later: true,
    });
    g.outlines = undefined;
    expect(await g.nameAt(NEKO)).toBeUndefined();
  });

  test("a spot the service names nothing at takes the offline town near it, kept for good", async () => {
    // In a city the service may list only buildings by a point and name nothing.
    let km = 2;
    const { tool } = toolOf(() => [row("Puerto Williams", { GeolocationDistance: km })]);
    const g = new Gazetteer(tool);
    g.online = serviceOf({ [`${SEA.lat},${SEA.lon}`]: null });
    g.outlines = () => [ANTARCTICA];
    const named = await g.nameAt(SEA);
    expect(named).toMatchObject({ town: "Puerto Williams", km: 2, source: "town" });
    expect(named).not.toHaveProperty("later");
    // No town near and no outline: nothing, and not asked again.
    km = 400;
    const far = new Gazetteer(
      toolOf(() => [row("Puerto Williams", { GeolocationDistance: km })]).tool,
    );
    far.online = g.online;
    far.outlines = g.outlines;
    expect(await far.nameAt(SEA)).toBeUndefined();
  });
});

describe("where a place is pinned", { tags: ["sanity"] }, () => {
  const SPOT = { lat: -64.84, lon: -62.53 };
  const HARBOR = { lat: -64.843, lon: -62.533 };

  test("a named place as the service named the spot, else among the places set by hand", async () => {
    const { tool } = toolOf(() => [{}]);
    const g = new Gazetteer(tool);
    g.online = serviceOf({ [`${SPOT.lat},${SPOT.lon}`]: { location: "Neko Harbor", at: HARBOR } });
    expect(await g.pinOf({ location: "Neko Harbor", ...SPOT })).toEqual(HARBOR);
    g.locate = (name) => Promise.resolve(name === "Base" ? { lat: -65, lon: -64 } : undefined);
    expect(await g.pinOf({ location: "Base", ...SPOT })).toEqual({ lat: -65, lon: -64 });
    expect(await g.pinOf({ location: "Base" })).toEqual({ lat: -65, lon: -64 });
    expect(await g.located("Elsewhere")).toBeUndefined();
    expect(await g.pinOf({ location: "Elsewhere" })).toBeUndefined();
    expect(await g.pinOf({})).toBeUndefined();
  });

  test("a town by name, else as the service named the spot, else the town nearest the point", async () => {
    const { tool } = toolOf((q) =>
      q === "Ushuaia,AR"
        ? [row("Ushuaia", { GeolocationPosition: "-54.81 -68.31" })]
        : q.startsWith("-6")
          ? [row("Puerto Williams", { GeolocationPosition: "-54.93 -67.61" })]
          : [{}],
    );
    const g = new Gazetteer(tool);
    expect(await g.pinOf({ location: "Gone", town: "Ushuaia", countryCode: "AR" })).toEqual({
      lat: -54.81,
      lon: -68.31,
    });
    g.online = serviceOf({ [`${SPOT.lat},${SPOT.lon}`]: { town: "Almirante Brown", at: HARBOR } });
    expect(await g.pinOf({ town: "Almirante Brown", country: "Antarctica", ...SPOT })).toEqual(
      HARBOR,
    );
    expect(await g.pinOf({ town: "Somewhere", ...SPOT })).toEqual({ lat: -54.93, lon: -67.61 });
    expect(await g.pinOf({ town: "Somewhere" })).toBeUndefined();
    // A far city is no pin for a village exiftool doesn't list.
    const far = new Gazetteer(
      toolOf((q) =>
        q.startsWith("-6")
          ? [
              row("Puerto Williams", {
                GeolocationPosition: "-54.93 -67.61",
                GeolocationDistance: 400,
              }),
            ]
          : [{}],
      ).tool,
    );
    expect(await far.pinOf({ town: "Somewhere", ...SPOT })).toBeUndefined();
  });
});
