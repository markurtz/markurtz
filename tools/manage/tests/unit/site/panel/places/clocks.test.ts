// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Each camera's stream, the clock fix that lines one camera up with another by their shared
// moments, and the hour rows of Time and place.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  clockFix,
  momentOf,
  oddTimes,
  streamsOf,
} from "../../../../../src/site/panel/places/clocks.ts";
import { spotOf } from "../../../../../src/site/panel/places/model.ts";
import { dayText, pointIn, rowsOf, rowsZone } from "../../../../../src/site/panel/places/rows.ts";

const FEWEST_MOMENTS = 3;

/** A picture of a camera, with these facts. */
const pic = (name: string, camera: string | undefined, facts: Record<string, unknown>): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: {
      files: [{ file: `/p/${name}` }],
      facts,
      ...(camera ? { camera, gear: [{ kind: "camera", name: `Cam ${camera}` }] } : {}),
    },
  }) as unknown as Picture;

/** Nine clock readings 20 min apart from an hour. */
const every20 = (from: number) =>
  Array.from({ length: 9 }, (_, i) => {
    const m = from * 60 + i * 20;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  });

/** The R8's pictures, zoned, at these clock readings on Dec 24. */
const r8 = (times: readonly string[]) =>
  times.map((t, i) => pic(`IMG_${i}.CR3`, "R8", { taken: `2024-12-24 ${t}:00`, zone: "-03:00" }));

/** The GoPro's, with no zone and a clock 3 h behind, at the R8's readings (give or take). */
const gopro = (times: readonly string[]) =>
  times.map((t, i) => {
    const [h, m] = t.split(":").map(Number) as [number, number];
    const wall = `${String(h - 3).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    return pic(`GX_${i}.MP4`, "HERO", { taken: `2024-12-24 ${wall}:30` });
  });

const R8_TIMES = ["09:39", "10:18", "12:26", "14:03", "16:02", "16:40", "17:40"];

describe("a picture's moment", { tags: ["smoke"] }, () => {
  test("in its own zone, else one given, else read as UTC", () => {
    const zoned = spotOf(pic("a", "R8", { taken: "2024-12-24 10:00:00", zone: "-03:00" }));
    const bare = spotOf(pic("b", "R8", { taken: "2024-12-24 10:00:00" }));
    expect(momentOf(zoned)).toBe(Date.UTC(2024, 11, 24, 13));
    expect(momentOf(bare, "+01:00")).toBe(Date.UTC(2024, 11, 24, 9));
    expect(momentOf(bare)).toBe(Date.UTC(2024, 11, 24, 10));
    expect(momentOf(spotOf(pic("c", "R8", {})))).toBeUndefined();
  });
});

describe("the streams", { tags: ["smoke"] }, () => {
  test("a picture only the site has joins the camera its record names", () => {
    const onSite = {
      id: "cloud#7",
      where: "cloud",
      facts: { taken: "2024-12-24 12:00:00", zone: "-03:00" },
      cloud: { ref: { album: "a", entry: "7" }, name: "7.jpg", kind: "image", camera: "Cam R8" },
    } as unknown as Picture;
    const streams = streamsOf([...r8(R8_TIMES), onSite].map(spotOf), "Unknown camera");
    expect(streams.map((s) => [s.key, s.spots.length])).toEqual([["R8", 8]]);
  });

  test("one a camera, most pictures first, the unknown camera last, each with its zone", () => {
    const streams = streamsOf(
      [
        ...r8(R8_TIMES),
        ...gopro(["10:18", "16:02"]),
        pic("x.jpg", undefined, { taken: "2024-12-24 11:00:00" }),
      ].map(spotOf),
      "Unknown camera",
    );
    expect(streams.map((s) => [s.key, s.name, s.spots.length, s.zone, s.zoneless])).toEqual([
      ["R8", "Cam R8", 7, "-03:00", 0],
      ["HERO", "Cam HERO", 2, undefined, 2],
      ["", "Unknown camera", 1, undefined, 1],
    ]);
    // Two shared moments are too few to call a clock off.
    expect(streams[1]?.fix).toBeUndefined();
  });

  test("a camera 3 h behind with no zone: +3h and the other's zone, from the shared moments", () => {
    const streams = streamsOf(
      [...r8(R8_TIMES), ...gopro(["09:39", "12:26", "16:02", "17:40"])].map(spotOf),
      "?",
    );
    const fix = streams.find((s) => s.key === "HERO")?.fix;
    expect(fix).toMatchObject({ ms: 3 * 3_600_000 + 0, zone: "-03:00", against: "Cam R8" });
    expect(fix?.moments).toHaveLength(4);
    expect(fix?.moments[0]?.apart).toBe(30_000);
    expect(streams.find((s) => s.key === "R8")?.fix).toBeUndefined();
  });

  test("a clock that agrees, or a camera with no zone anywhere, has no fix", () => {
    const agree = r8(R8_TIMES.slice(0, 4)).map((p, i) =>
      pic(`G${i}`, "HERO", { ...p.facts, taken: (p.facts.taken as string).replace(":00", ":01") }),
    );
    expect(streamsOf([...r8(R8_TIMES), ...agree].map(spotOf), "?")[1]?.fix).toBeUndefined();
    const bare = streamsOf(gopro(R8_TIMES).map(spotOf), "?");
    expect(bare[0]?.fix).toBeUndefined();
  });

  test("moments loosely near but none within minutes once refined are no fix", () => {
    // Each GoPro picture 6 or 7 min off the R8's after +3h, either way: near at a quarter hour,
    // but the minute the moments agree on leaves each of them minutes away.
    const off = [-7, -6, 6, 7];
    const times = ["09:39", "12:26", "16:02", "17:40"];
    const own = times.map((t, i) => {
      const [h, m] = t.split(":").map(Number) as [number, number];
      const at = h * 60 + m - 180 + (off[i] as number);
      const wall = `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
      return pic(`J${i}`, "HERO", { taken: `2024-12-24 ${wall}:00` });
    });
    const streams = streamsOf([...r8(R8_TIMES), ...own, pic("u", "HERO", {})].map(spotOf), "?");
    expect(streams.find((s) => s.key === "HERO")?.fix).toBeUndefined();
  });

  test("two right clocks used at different times of day get no fix", () => {
    const morning = r8(every20(8));
    const evening = every20(18).map((t, i) =>
      pic(`E${i}`, "HERO", { taken: `2024-12-24 ${t}:00`, zone: "-03:00" }),
    );
    expect(streamsOf([...morning, ...evening].map(spotOf), "?")[1]?.fix).toBeUndefined();
  });

  test("one burst against one picture is one moment, not three", () => {
    const burst = ["12:00", "12:01", "12:02"].map((t, i) =>
      pic(`B${i}`, "HERO", { taken: `2024-12-24 ${t}:00`, zone: "-03:00" }),
    );
    const one = pic("IMG_9.CR3", "R8", { taken: "2024-12-24 14:31:00", zone: "-03:00" });
    const others = r8(["07:00", "08:10", "20:40"]);
    const streams = streamsOf([...others, one, ...burst].map(spotOf), "?");
    expect(streams.find((s) => s.key === "HERO")?.fix).toBeUndefined();
  });

  test("moments from one sitting stand only when their places agree too", () => {
    const sitting = ["09:39", "09:52", "10:03", "10:18"];
    const ref = r8(sitting).map((p, i) => pic(`S${i}`, "R8", { ...p.facts, lat: -64, lon: -63 }));
    const off = gopro(sitting);
    expect(streamsOf([...ref, ...off].map(spotOf), "?")[1]?.fix).toBeUndefined();
    const placed = off.map((p, i) => pic(`P${i}`, "HERO", { ...p.facts, lat: -64.001, lon: -63 }));
    expect(streamsOf([...ref, ...placed].map(spotOf), "?")[1]?.fix).toMatchObject({
      ms: 3 * 3_600_000,
    });
  });

  test("pictures far apart are not the same moment", () => {
    const far = gopro(["09:39", "12:26", "16:02", "17:40"]).map((p, i) =>
      pic(`F${i}`, "HERO", { ...p.facts, lat: 10, lon: 10 }),
    );
    const near = r8(R8_TIMES).map((p, i) => pic(`N${i}`, "R8", { ...p.facts, lat: -64, lon: -63 }));
    const [ref, own] = streamsOf([...near, ...far].map(spotOf), "?");
    expect(own?.fix).toBeUndefined();
    expect(ref && own ? clockFix(own, ref) : "none").toBeUndefined();
  });

  test("a stream read against needs a few pictures itself", () => {
    const streams = streamsOf(
      [...r8(R8_TIMES.slice(0, FEWEST_MOMENTS - 1)), ...gopro(R8_TIMES)].map(spotOf),
      "?",
    );
    const ref = streams.find((s) => s.key === "R8");
    const own = streams.find((s) => s.key === "HERO");
    expect(own?.fix).toBeUndefined();
    expect(own && ref ? clockFix(own, ref) : "none").toBeUndefined();
  });
});

describe("the rows", { tags: ["smoke"] }, () => {
  test("one an hour with a picture, in the commonest zone, each camera's in its cell", () => {
    const streams = streamsOf(
      [
        ...r8(["09:39", "09:50", "14:03"]),
        pic("d2", "R8", { taken: "2024-12-25 08:00:00", zone: "-03:00" }),
        ...gopro(["09:39"]),
        pic("n", "R8", {}),
      ].map(spotOf),
      "?",
    );
    const zone = rowsZone(streams);
    expect(zone).toBe("-03:00");
    const { rows, untimed } = rowsOf(streams, zone);
    expect(rows.map((r) => [r.key, r.firstOfDay])).toEqual([
      // The GoPro's 06:39 (no zone, read in the R8's) sits three hours early: its clock is off.
      ["2024-12-24 06", true],
      ["2024-12-24 09", false],
      ["2024-12-24 14", false],
      ["2024-12-25 08", true],
    ]);
    expect(rows[1]?.cells.get("R8")?.map((s) => s.name)).toEqual(["IMG_0.CR3", "IMG_1.CR3"]);
    expect(rows[0]?.cells.get("HERO")).toHaveLength(1);
    expect(untimed.map((s) => s.name)).toEqual(["n"]);
    expect(rowsZone([])).toBe("+00:00");
  });

  test("an hour starts where the rows' zone starts it, half-hour zones too", () => {
    const streams = streamsOf(
      [pic("k", "R8", { taken: "2024-12-24 10:40:00", zone: "+05:30" })].map(spotOf),
      "?",
    );
    const { rows } = rowsOf(streams, "+05:30");
    expect(rows[0]?.key).toBe("2024-12-24 10");
    // 10:00 at +05:30 is 04:30 UTC, not UTC's own hour start of 05:00.
    expect(rows[0]?.from).toBe(Date.UTC(2024, 11, 24, 4, 30));
    // The location history's point of that hour is one from 10:00 to 11:00 there.
    const inHour = Date.UTC(2024, 11, 24, 4, 40);
    expect(pointIn([[inHour, 1, 2]], rows[0]?.from as number)).toEqual({ lat: 1, lon: 2 });
  });

  test("the zone most pictures keep wins, for a stream and for the rows", () => {
    const streams = streamsOf(
      [
        ...r8(["09:39", "10:18"]),
        pic("x", "R8", { taken: "2024-12-24 12:00:00", zone: "+01:00" }),
      ].map(spotOf),
      "?",
    );
    expect(streams[0]?.zone).toBe("-03:00");
    expect(rowsZone(streams)).toBe("-03:00");
  });

  test("a day and the history's point in an hour", () => {
    expect(dayText("2024-12-24")).toBe("Tue, Dec 24");
    expect(dayText("2024-12-24", true)).toBe("Tue, Dec 24, 2024");
    const from = Date.UTC(2024, 11, 24, 12);
    const path = [
      [from - 60_000, 1, 1],
      [from + 10 * 60_000, 2, 2],
      [from + 31 * 60_000, 3, 3],
      [from + 3_600_000, 4, 4],
    ] as const;
    expect(pointIn(path, from)).toEqual({ lat: 3, lon: 3 });
    expect(pointIn(path, from + 2 * 3_600_000)).toBeUndefined();
  });
});

/** Where the test's ship was at a moment. */
const lonAt = (at: number) => -68.3 + ((at - Date.UTC(2024, 11, 24, 8)) / 600_000) * 0.05;

/** A ship going east from Ushuaia: a point every 10 min from 08:00 UTC, about 3 km apart. */
const TRACK = Array.from({ length: 100 }, (_, i) => {
  const at = Date.UTC(2024, 11, 24, 8) + i * 600_000;
  return [at, -54.8, -68.3 + i * 0.05] as const;
});
/** The GoPro's pictures, at true local times (−03:00), with GPS, the clock 3 h behind, no zone. */
const located = (times: readonly string[]) =>
  times.map((t, i) => {
    const [h, m] = t.split(":").map(Number) as [number, number];
    const truth = Date.UTC(2024, 11, 24, h + 3, m);
    const wall = `${String(h - 3).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    return pic(`GOPR${i}.JPG`, "HERO", {
      taken: `2024-12-24 ${wall}:00`,
      lat: -54.8,
      lon: lonAt(truth),
    });
  });

describe("a camera's clock read against the track", { tags: ["smoke"] }, () => {
  // The R8 shoots at other times of day: no shared moments.
  const apart = r8(["06:01", "06:30"]).concat(r8(["07:10"]));

  test("a GPS point that meets the track only after a shift is a clock off, said as one", () => {
    const streams = streamsOf(
      [...apart, ...located(["10:05", "11:40", "13:15", "14:50"])].map(spotOf),
      "?",
      TRACK,
    );
    const go = streams.find((s) => s.key === "HERO");
    expect(go?.clock).toBe("off");
    expect(go?.fix).toMatchObject({ ms: 3 * 3_600_000, zone: "-03:00", by: "track" });
  });

  test("one that meets it as it is agrees; one with nothing to read against says so", () => {
    const right = located(["10:05", "11:40", "13:15"]).map((p) =>
      pic(p.stack?.files[0]?.file.slice(3) ?? "", "HERO", {
        ...p.facts,
        taken: (p.facts.taken as string).replace(
          / (\d\d)/,
          (_, h: string) => ` ${String(Number(h) + 3).padStart(2, "0")}`,
        ),
        zone: "-03:00",
      }),
    );
    expect(
      streamsOf([...apart, ...right].map(spotOf), "?", TRACK).find((s) => s.key === "HERO")?.clock,
    ).toBe("agrees");
    const lone = streamsOf([...apart, ...gopro(["10:05", "11:40"])].map(spotOf), "?");
    expect(lone.find((s) => s.key === "HERO")?.clock).toBe("unknown");
    expect(lone.find((s) => s.key === "R8")?.clock).toBe("ref");
  });

  test("the only camera, keeping a zone, off by the track, is put right by its own GPS", () => {
    // It keeps a zone, so the others would be read against it: its own GPS puts it right.
    const zoned = located(["10:05", "11:40", "13:15", "14:50"]).map((p) =>
      Object.assign({}, p, { facts: Object.assign({}, p.facts, { zone: "-03:00" }) }),
    );
    expect(streamsOf(zoned.map(spotOf), "?", TRACK)[0]).toMatchObject({
      clock: "off",
      fix: { by: "track" },
    });
  });

  test("a camera the track proves off is no proof against the others", () => {
    // The GoPro has the most pictures and keeps a zone, so the R8 would be read against it:
    // but its own GPS says its clock is 3 h behind, so the R8's right clock is left alone.
    const times = ["09:39", "10:18", "12:26", "14:03", "16:02", "16:40"];
    const zoned = located(times).map((p) =>
      Object.assign({}, p, { facts: Object.assign({}, p.facts, { zone: "-03:00" }) }),
    );
    const streams = streamsOf(
      [...zoned, ...r8(["09:39", "12:26", "14:03", "16:02"])].map(spotOf),
      "?",
      TRACK,
    );
    expect(streams.find((s) => s.key === "HERO")).toMatchObject({
      clock: "off",
      fix: { by: "track", ms: 3 * 3_600_000 },
    });
    const canon = streams.find((s) => s.key === "R8");
    expect(canon?.fix).toBeUndefined();
    expect(canon?.clock).toBe("unknown");
  });

  test("a camera agrees when it shares its moments with any trusted camera, not only the first", () => {
    // The R8 (most pictures) shoots in the morning; a second zoned camera and the GoPro share
    // the afternoon as their clocks read now.
    const morning = r8(["06:01", "06:20", "06:40", "07:00", "07:20", "07:40"]);
    const noon = ["12:00", "12:30", "13:00", "13:30"];
    const second = noon.map((t, i) =>
      pic(`DSC_${i}.ARW`, "A7", { taken: `2024-12-24 ${t}:00`, zone: "-03:00" }),
    );
    const third = noon.map((t, i) =>
      pic(`GX_${i}.MP4`, "HERO", { taken: `2024-12-24 ${t}:20`, zone: "-03:00" }),
    );
    const streams = streamsOf([...morning, ...second, ...third].map(spotOf), "?");
    expect(streams.find((s) => s.key === "HERO")?.clock).toBe("agrees");
    expect(streams.find((s) => s.key === "A7")?.clock).toBe("agrees");
  });

  test("no fix from the track when its points are far, half meet it as they are, it has a gap, or in port", () => {
    const hero = (
      pictures: readonly Picture[],
      track: readonly (readonly [number, number, number])[] = TRACK,
    ) => streamsOf([...apart, ...pictures].map(spotOf), "?", track).find((s) => s.key === "HERO");
    const times = ["10:05", "11:40", "13:15", "14:50"];
    const off = located(times);
    /** The pictures with these longitudes. */
    const at = (lon: (i: number) => number | undefined) =>
      off.map((p, i) => ({ ...p, facts: { ...p.facts, lon: lon(i) ?? p.facts.lon } }) as Picture);
    // Nowhere near the track.
    expect(
      hero(off.map((p) => ({ ...p, facts: { ...p.facts, lat: 10 } }) as Picture))?.fix,
    ).toBeUndefined();
    // Half of them meet it as they are, read in the R8's zone: the clock isn't plainly off.
    const asIs = (i: number) => {
      const [h, m] = (times[i] as string).split(":").map(Number) as [number, number];
      return i < 2 ? lonAt(Date.UTC(2024, 11, 24, h, m)) : undefined;
    };
    expect(hero(at(asIs))?.fix).toBeUndefined();
    // The track has nothing for hours around the pictures' true times.
    const gap = TRACK.filter(
      ([t]) => t < Date.UTC(2024, 11, 24, 12) || t > Date.UTC(2024, 11, 24, 18),
    );
    expect(hero(off, gap)?.fix).toBeUndefined();
    // In port all morning: any shift back into the morning meets it as well as another.
    const port = Array.from({ length: 121 }, (_, i) => {
      const t = Date.UTC(2024, 11, 24) + i * 600_000;
      const out = t - Date.UTC(2024, 11, 24, 10);
      return [t, -54.8, out < 0 ? -68.3 : -68.3 + (out / 600_000) * 0.05] as const;
    });
    expect(
      hero(
        at(() => -68.3),
        port,
      )?.fix,
    ).toBeUndefined();
  });
});

describe("clocks far off", { tags: ["smoke"] }, () => {
  const NOW = Date.UTC(2026, 11, 24);
  test("before 1990, in the future, or a year from the rest", () => {
    const spots = [
      ...r8(R8_TIMES),
      pic("old.jpg", "R8", { taken: "1970-01-01 00:00:00" }),
      pic("ahead.jpg", "R8", { taken: "2031-06-01 12:00:00" }),
      pic("away.jpg", "R8", { taken: "2022-12-24 12:00:00" }),
      pic("none.jpg", "R8", {}),
    ].map(spotOf);
    expect(oddTimes(spots, NOW).map((s) => s.name)).toEqual(["old.jpg", "ahead.jpg", "away.jpg"]);
    expect(oddTimes(r8(R8_TIMES).map(spotOf), NOW)).toEqual([]);
  });

  test("a camera never set doesn't move the middle; with none right, all are off", () => {
    const unset = Array.from({ length: 9 }, (_, i) =>
      pic(`X_${i}.jpg`, "X", { taken: `1970-01-01 0${i}:00:00` }),
    );
    expect(oddTimes([...unset, ...r8(R8_TIMES)].map(spotOf), NOW)).toHaveLength(9);
    expect(oddTimes(unset.map(spotOf), NOW)).toHaveLength(9);
    expect(oddTimes([], NOW)).toEqual([]);
  });
});
