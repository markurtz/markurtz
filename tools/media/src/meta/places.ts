// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a file was taken: GPS tracks, distances, neighbors, and towns from exiftool's own
 * offline geolocation database (towns of 2,000 or more people). Nothing is looked up online.
 *
 * @module
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExifTool } from "../shared/exiftool.ts";

/** A point on the earth. */
export interface Point {
  readonly lat: number;
  readonly lon: number;
}

/** A point of a GPS track and when it was there, in ms. */
export interface TrackPoint extends Point {
  readonly at: number;
  /** For a Timeline visit's start and end: the visit, by its start, so they span it. */
  readonly stay?: number;
}

/** The longest gap a track may have around a time and still place it: exiftool's default. */
export const TRACK_GAP_MS = 30 * 60_000;

/** A town's name, region and country, as far as the database knows them. */
export interface Town {
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  readonly countryCode?: string;
  /** The IANA time zone there. */
  readonly timeZone?: string;
  /** How far the town is from the point asked about, in km. */
  readonly km?: number;
  /** The town's center. */
  readonly at?: Point;
}

/** How close a town must be to lend its name (km), and its region and country. */
export const TOWN_KM = 50;
export const REGION_KM = 250;

/** A coordinate to six places, about 10 cm. */
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** The points of a GPX file's tracks, in time order. */
export const parseGpx = (xml: string): TrackPoint[] => {
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(/<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g)) {
    const [, attrs = "", body = ""] = m;
    const lat = /\blat="([^"]+)"/.exec(attrs)?.[1];
    const lon = /\blon="([^"]+)"/.exec(attrs)?.[1];
    const time = /<time>([^<]+)<\/time>/.exec(body)?.[1];
    const at = time ? Date.parse(time) : Number.NaN;
    if (lat && lon && !Number.isNaN(at)) points.push({ lat: Number(lat), lon: Number(lon), at });
  }
  return points.toSorted((a, b) => a.at - b.at);
};

/**
 * The index of the first of a time-ordered list at or after a time (its length when none is),
 * found by halves: a Timeline of years has millions of points.
 */
export const firstFrom = (list: readonly { readonly at: number }[], at: number): number => {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as { at: number }).at < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** How near a Timeline visit's start and end are to be one place. */
export const SAME_PLACE_METERS = 100;

/**
 * Where a track was at a time: between two points no more than TRACK_GAP_MS apart, or any time
 * of a Timeline visit (its start and end, at one place). A gap in a logger's track, however
 * near its ends are, places nothing.
 */
export const trackAt = (track: readonly TrackPoint[], at: number): Point | undefined => {
  const firstPoint = track[0];
  const lastPoint = track.at(-1);
  if (!firstPoint || !lastPoint) return undefined;
  if (at <= firstPoint.at) return firstPoint.at - at <= TRACK_GAP_MS ? firstPoint : undefined;
  if (at >= lastPoint.at) return at - lastPoint.at <= TRACK_GAP_MS ? lastPoint : undefined;
  const i = firstFrom(track, at);
  const b = track[i] as TrackPoint;
  const a = track[i - 1] as TrackPoint;
  const stay = a.stay !== undefined && a.stay === b.stay && meters(a, b) <= SAME_PLACE_METERS;
  if (b.at - a.at > TRACK_GAP_MS && !stay) return undefined;
  const f = b.at === a.at ? 0 : (at - a.at) / (b.at - a.at);
  return { lat: round6(a.lat + (b.lat - a.lat) * f), lon: round6(a.lon + (b.lon - a.lon) * f) };
};

/** The distance between two points, in meters. */
export const meters = (a: Point, b: Point): number => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** How close a neighbor must be: in time, in distance, and in the camera's file numbers. */
export interface Near {
  readonly ms: number;
  readonly meters: number;
  readonly files: number;
}

/** The default: 30 minutes, 2 km, 10 file numbers. */
export const NEAR_DEFAULT: Near = { ms: 30 * 60_000, meters: 2000, files: 10 };

/** A placed thing and where it falls on a line: when it was taken, or its file number. */
export interface Placed extends Point {
  readonly at: number;
  readonly name: string;
}

/** Where a neighbor puts a file, and why. */
export interface Lent extends Point {
  readonly reason: string;
}

/** A time for people, in whole minutes. */
const min = (ms: number): string => `${Math.round(ms / 60_000)} min`;

/** A gap in file numbers for people. */
const numbers = (n: number): string => `${n} file${n === 1 ? "" : "s"}`;

/**
 * The place the nearest placed things on a line lend a file: between the nearest before and
 * after it, if both are close enough on the line and to each other; else the nearer one alone, if
 * it is close enough on the line.
 */
const lend = (
  at: number,
  placed: readonly Placed[],
  max: number,
  meterLimit: number,
  say: (gap: number) => string,
): Lent | undefined => {
  const before = placed.findLast((p) => p.at <= at && at - p.at <= max);
  const after = placed.find((p) => p.at > at && p.at - at <= max);
  if (before && after && meters(before, after) <= meterLimit) {
    const f = (at - before.at) / (after.at - before.at);
    return {
      lat: round6(before.lat + (after.lat - before.lat) * f),
      lon: round6(before.lon + (after.lon - before.lon) * f),
      reason: `between ${before.name} (${say(at - before.at)} before) and ${after.name} (${say(after.at - at)} after)`,
    };
  }
  const one =
    before && after ? (at - before.at <= after.at - at ? before : after) : (before ?? after);
  if (!one) return undefined;
  return {
    lat: one.lat,
    lon: one.lon,
    reason: `from ${one.name}, ${say(Math.abs(one.at - at))} ${one.at <= at ? "before" : "after"}`,
  };
};

/** The place the files taken nearest in time lend a file (placed sorted by time). */
export const fromNeighbors = (
  at: number,
  placed: readonly Placed[],
  near: Near,
): Lent | undefined => lend(at, placed, near.ms, near.meters, min);

/**
 * The place the same camera's nearest file numbers lend a file (placed sorted by number): a
 * camera numbers its files in the order it takes them, whatever its clock says.
 */
export const fromNumbers = (n: number, placed: readonly Placed[], near: Near): Lent | undefined =>
  lend(n, placed, near.files, near.meters, numbers);

let probeFile: string | undefined;

/**
 * The small file every question to the geolocation database goes through: written once per run,
 * never rewritten while exiftool may be reading it, and deleted when the run ends.
 */
const probe = (): string => {
  if (probeFile === undefined) {
    const dir = mkdtempSync(join(tmpdir(), "media-geo-"));
    /* v8 ignore next -- runs as the process exits */
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    probeFile = join(dir, "probe.txt");
    writeFileSync(probeFile, "probe\n");
  }
  return probeFile;
};

/** Asks exiftool's geolocation database, with a small file to ask through. */
export class Gazetteer {
  private readonly tool: ExifTool;
  private readonly cache = new Map<string, Promise<Town | undefined>>();

  constructor(tool: ExifTool) {
    this.tool = tool;
  }

  /** One question, asked once: the same one asked again, even meanwhile, shares the answer. */
  private ask(query: string): Promise<Town | undefined> {
    let answer = this.cache.get(query);
    if (!answer) {
      answer = this.lookUp(query);
      this.cache.set(query, answer);
    }
    return answer;
  }

  private async lookUp(query: string): Promise<Town | undefined> {
    const [row = {}] = await this.tool.json<Record<string, unknown>>([
      "-n",
      "-api",
      `geolocation=${query}`,
      "-Geolocation*",
      probe(),
    ]);
    const s = (k: string): string | undefined =>
      typeof row[k] === "string" && row[k] !== "" ? (row[k] as string) : undefined;
    const pos = s("GeolocationPosition")?.split(" ").map(Number);
    const town: Town | undefined = s("GeolocationCity")
      ? {
          town: s("GeolocationCity") as string,
          ...(s("GeolocationRegion") ? { state: s("GeolocationRegion") as string } : {}),
          ...(s("GeolocationCountry") ? { country: s("GeolocationCountry") as string } : {}),
          ...(s("GeolocationCountryCode")
            ? { countryCode: s("GeolocationCountryCode") as string }
            : {}),
          ...(s("GeolocationTimeZone") ? { timeZone: s("GeolocationTimeZone") as string } : {}),
          ...(typeof row["GeolocationDistance"] === "number"
            ? { km: row["GeolocationDistance"] }
            : {}),
          ...(pos?.length === 2 ? { at: { lat: pos[0] as number, lon: pos[1] as number } } : {}),
        }
      : undefined;
    return town;
  }

  /** The nearest town to a point, as far as the database knows it. */
  nearest(p: Point): Promise<Town | undefined> {
    return this.ask(`${p.lat.toFixed(4)},${p.lon.toFixed(4)}`);
  }

  /** A town by name, such as `Ushuaia` or `Paris,FR`. */
  named(name: string): Promise<Town | undefined> {
    return this.ask(name);
  }
}
