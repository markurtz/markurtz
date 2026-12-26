// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a file was taken: GPS tracks, distances, neighbors, and towns from exiftool's own
 * offline geolocation database (towns of 2,000 or more people). Nothing is looked up online.
 *
 * @module
 */

import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ExifTool } from "../shared/exiftool.ts";

import { meters, type Outline, regionAt } from "./geo.ts";
import type { GeoNamesService, Named } from "./online.ts";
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

/**
 * How close a town must be to lend its name (km), and its region and country. Past TOWN_KM a
 * point is named by its region or its degrees, never by a far town.
 */
export const TOWN_KM = 25;
export const REGION_KM = 250;

/** A coordinate to six places, about 10 cm. */
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * A longitude part of the way from one to another, the short way round: across the date line a
 * point between 179° and -179° is at 180°, not at 0°.
 */
const lonBetween = (a: number, b: number, f: number): number => {
  const lon = a + (((b - a + 540) % 360) - 180) * f;
  return lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon;
};

/** The points of a GPX file's tracks, in time order. */
export const parseGpx = (xml: string): TrackPoint[] => {
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(/<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g)) {
    const [, attrs = "", body = ""] = m;
    // Either kind of quote, as XML allows; a point needs two real numbers and a time.
    const lat = Number(/\blat=(["'])([^"']+)\1/.exec(attrs)?.[2] ?? Number.NaN);
    const lon = Number(/\blon=(["'])([^"']+)\1/.exec(attrs)?.[2] ?? Number.NaN);
    const time = /<time>([^<]+)<\/time>/.exec(body)?.[1];
    const at = time ? Date.parse(time) : Number.NaN;
    if (Number.isFinite(lat) && Number.isFinite(lon) && !Number.isNaN(at))
      points.push({ lat, lon, at });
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
  return { lat: round6(a.lat + (b.lat - a.lat) * f), lon: round6(lonBetween(a.lon, b.lon, f)) };
};

export { meters };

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
  /** When it was taken, in ms, when the line is file numbers. */
  readonly when?: number;
  /** The day it was taken on, `YYYY-MM-DD`, by its own clock. */
  readonly day?: string;
}

/** When and on which day the file to place was taken. */
export interface Moment {
  readonly when: number;
  /** None for a film that kept only UTC: then only the gap in time counts. */
  readonly day?: string | undefined;
}

/** The longest gap in time a neighbor may lend its place across, whatever the line. */
export const NEIGHBOR_GAP_MS = 2 * 3_600_000;

/** Where a neighbor puts a file, and why. */
export interface Lent extends Point {
  readonly reason: string;
}

/** A time apart for people: `40 min`, `1 h 20 min`. */
export const apart = (ms: number): string => {
  const m = Math.round(Math.abs(ms) / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
};

/** A gap in file numbers for people. */
const numbers = (n: number): string => `${n} file${n === 1 ? "" : "s"}`;

/**
 * The place the nearest placed things on a line lend a file: between the nearest before and
 * after it, if both are close enough on the line and to each other; else the nearer one alone, if
 * it is close enough on the line. With the file's moment, a neighbor lends only on the same day
 * and within NEIGHBOR_GAP_MS, and the reason says how far apart in time they are.
 */
const lend = (
  at: number,
  all: readonly Placed[],
  max: number,
  meterLimit: number,
  say: (gap: number) => string,
  moment?: Moment,
): Lent | undefined => {
  const placed = moment
    ? all.filter(
        (p) =>
          (moment.day === undefined || p.day === undefined || p.day === moment.day) &&
          Math.abs((p.when ?? p.at) - moment.when) <= NEIGHBOR_GAP_MS,
      )
    : all;
  /** How far a neighbor is, in time when known, else on the line. */
  const gap = (p: Placed): string =>
    moment ? apart((p.when ?? p.at) - moment.when) : say(Math.abs(p.at - at));
  const side = (p: Placed): string =>
    (moment ? (p.when ?? p.at) <= moment.when : p.at <= at) ? "before" : "after";
  const before = placed.findLast((p) => p.at <= at && at - p.at <= max);
  const after = placed.find((p) => p.at > at && p.at - at <= max);
  if (before && after && meters(before, after) <= meterLimit) {
    const f = (at - before.at) / (after.at - before.at);
    return {
      lat: round6(before.lat + (after.lat - before.lat) * f),
      lon: round6(lonBetween(before.lon, after.lon, f)),
      reason: `between ${before.name} (${gap(before)} ${side(before)}) and ${after.name} (${gap(after)} ${side(after)})`,
    };
  }
  const one =
    before && after ? (at - before.at <= after.at - at ? before : after) : (before ?? after);
  if (!one) return undefined;
  return {
    lat: one.lat,
    lon: one.lon,
    reason: `from ${one.name}, ${gap(one)} ${side(one)}`,
  };
};

/**
 * The place the files taken nearest in time lend a file (placed sorted by time, each with its
 * day): only from the same day, so a picture never takes the place of the day before.
 */
export const fromNeighbors = (
  at: number,
  placed: readonly Placed[],
  near: Near,
  day?: string,
): Lent | undefined => lend(at, placed, near.ms, near.meters, apart, { when: at, day });

/**
 * The place the same camera's nearest file numbers lend a file (placed sorted by number): a
 * camera numbers its files in the order it takes them, whatever its clock says. With the file's
 * moment, only a neighbor of the same day, within NEIGHBOR_GAP_MS, lends.
 */
export const fromNumbers = (
  n: number,
  placed: readonly Placed[],
  near: Near,
  moment?: Moment,
): Lent | undefined =>
  lend(
    n,
    moment ? placed.filter((p) => p.when !== undefined) : placed,
    near.files,
    near.meters,
    numbers,
    moment,
  );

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

/**
 * A point's name: from the place service (a town within 25 km, a harbour, an island, a sea), or,
 * offline or past its limits, the country or region the site's outlines put it in, marked to be
 * looked up again.
 */
export interface PlaceAt extends Named {
  readonly source: "online" | "town" | "outline";
  /** A fallback: asked again once the service answers. */
  readonly later?: true;
}

/** Finds a named place's center by its whole name: the places search, which the app sets. */
export type Locate = (name: string) => Promise<Point | undefined>;

/** How many answers the gazetteer keeps: the least recently asked go first. */
export const GAZETTEER_KEEP = 20_000;

/** How long after an answer the kept answers are written, so a burst writes once. */
const SAVE_MS = 2000;

/**
 * Asks exiftool's geolocation database, with a small file to ask through. Answers are kept, at
 * most GAZETTEER_KEEP of them, and in a file when one is given, so the next launch has them too.
 */
export class Gazetteer {
  private readonly tool: ExifTool;
  private readonly cache = new Map<string, Promise<Town | undefined>>();
  private readonly known = new Map<string, Town | null>();
  private readonly file: string | undefined;
  private saving: ReturnType<typeof setTimeout> | undefined;
  /** Finds named places; none until the app gives it the places search. */
  locate: Locate | undefined;
  /** The place service; none leaves names to the outlines. */
  online: GeoNamesService | undefined;
  /** The site's country outlines, for a name offline. */
  outlines: (() => readonly Outline[]) | undefined;

  constructor(tool: ExifTool, file?: string) {
    this.tool = tool;
    this.file = file;
    if (file)
      try {
        const kept = JSON.parse(readFileSync(file, "utf8")) as [string, Town | null][];
        for (const [q, town] of kept.slice(-GAZETTEER_KEEP)) this.known.set(q, town);
      } catch {
        // None kept yet, or a file that can't be read: it is written again from the answers.
      }
  }

  /** How many answers are kept now. */
  get size(): number {
    return this.known.size;
  }

  /** One question, asked once: the same one asked again, even meanwhile, shares the answer. */
  private ask(query: string): Promise<Town | undefined> {
    const had = this.known.get(query);
    if (had !== undefined) {
      // Asked again: the most recently asked last, so the oldest go first.
      this.known.delete(query);
      this.known.set(query, had);
      return Promise.resolve(had ?? undefined);
    }
    let answer = this.cache.get(query);
    if (!answer) {
      answer = this.lookUp(query).then(
        (town) => {
          this.cache.delete(query);
          this.keep(query, town);
          return town;
        },
        (error: unknown) => {
          // A question exiftool couldn't answer is asked again next time.
          this.cache.delete(query);
          throw error;
        },
      );
      this.cache.set(query, answer);
    }
    return answer;
  }

  private keep(query: string, town: Town | undefined): void {
    this.known.set(query, town ?? null);
    while (this.known.size > GAZETTEER_KEEP)
      this.known.delete(this.known.keys().next().value as string);
    if (!this.file || this.saving) return;
    this.saving = setTimeout(() => this.save(), SAVE_MS);
    this.saving.unref?.();
  }

  /** Writes the kept answers, and the online service's, if a write still waits: as the tool stops. */
  flush(): void {
    if (this.saving) this.save();
    this.online?.flush();
  }

  /** Writes the kept answers now. */
  save(): void {
    clearTimeout(this.saving);
    this.saving = undefined;
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const part = `${this.file}.part`;
    writeFileSync(part, JSON.stringify([...this.known]));
    renameSync(part, this.file);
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

  /**
   * A named place's center by its name, such as "Neko Harbor": from the places search, which
   * knows named places and the ones set by hand; none without it, or for a name it doesn't know.
   */
  async located(name: string): Promise<Town | undefined> {
    const at = await this.locate?.(name);
    return at ? { at } : undefined;
  }

  /**
   * A point's name: the place service's, once per spot, else the outline it is in. Only the
   * point, rounded, is sent.
   */
  async nameAt(p: Point): Promise<PlaceAt | undefined> {
    const got = this.online ? await this.online.nameAt(p) : "off";
    if (got && typeof got === "object") return { ...got, source: "online" };
    // Asked and nothing named there keeps the fallback for good; else it is asked again.
    const later = got === null ? {} : { later: true as const };
    // Without a name from the service, exiftool's own towns within 25 km, which it has offline:
    // in a city the service may list only buildings near a point, and name nothing.
    const town = await this.nearest(p);
    if (town?.town && (town.km ?? 0) <= TOWN_KM)
      return {
        town: town.town,
        ...(town.state ? { state: town.state } : {}),
        ...(town.country ? { country: town.country } : {}),
        ...(town.countryCode ? { countryCode: town.countryCode } : {}),
        at: town.at ?? { lat: p.lat, lon: p.lon },
        ...(town.km !== undefined ? { km: town.km } : {}),
        source: "town",
        ...later,
      };
    const region = this.outlines ? regionAt(this.outlines(), p) : undefined;
    if (!region) return undefined;
    return { country: region, at: { lat: p.lat, lon: p.lon }, source: "outline", ...later };
  }

  /**
   * The point a picture's place is pinned at on the site: the named place's or the town's own
   * center, never the picture's spot. A named place is found among the places set by hand, else as
   * the place service named the picture's spot; a town by name in exiftool's towns, else the town
   * nearest the picture's point.
   */
  async pinOf(facts: {
    readonly location?: string | undefined;
    readonly town?: string | undefined;
    readonly country?: string | undefined;
    readonly countryCode?: string | undefined;
    readonly lat?: number | undefined;
    readonly lon?: number | undefined;
  }): Promise<Point | undefined> {
    const spot =
      facts.lat === undefined || facts.lon === undefined
        ? undefined
        : { lat: facts.lat, lon: facts.lon };
    if (facts.location) {
      const kept = spot ? this.online?.kept(spot) : undefined;
      if (kept?.location === facts.location) return kept.at;
      const own = (await this.located(facts.location))?.at;
      if (own || !facts.town) return own;
    }
    if (!facts.town) return undefined;
    const town = await this.named(
      [facts.town, facts.countryCode ?? facts.country].filter(Boolean).join(","),
    );
    if (town?.at) return town.at;
    const kept = spot ? this.online?.kept(spot) : undefined;
    if (kept?.town === facts.town) return kept.at;
    // The nearest town only when it is near: a far city is no pin for a village not listed.
    const near = spot ? await this.nearest(spot) : undefined;
    return near && (near.km ?? 0) <= TOWN_KM ? near.at : undefined;
  }

  /** A town by name, such as `Ushuaia` or `Paris,FR`. */
  named(name: string): Promise<Town | undefined> {
    return this.ask(name);
  }
}
