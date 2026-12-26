// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Place names from the GeoNames web service (secure.geonames.org, CC BY 4.0): a name searched as
 * it is typed, and the named place nearest a picture's point. Only the typed words or a rounded
 * point leave the machine, with the account name from the local settings.
 *
 * - The name for a spot (a grid about 5 km across) is asked once and kept in a file beside the
 *   settings: only spots pictures have are asked, so only their names are kept. Searches are kept
 *   for the session only.
 * - The service's free credits are counted here (search 1, nearby 4, ocean 1) and the tool stops
 *   short of its hourly and daily limits, or when the service says they are used up; then it
 *   answers "not now" until the hour or day turns, and the caller falls back to what it knows.
 * - Automatic names come only from place-like kinds, each within a distance that fits it: a
 *   harbour within 5 km, an island or bay within 25, a sea or ocean at any distance.
 *
 * @module
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { meters } from "./geo.ts";

/** The service's address. */
export const GEONAMES = "https://secure.geonames.org";

/** The credit the service asks for, where its names show. */
export const GEONAMES_CREDIT = "Place names from GeoNames (CC BY 4.0)";

/** What each call costs, in the service's credits. */
export const CREDITS = { search: 1, nearby: 4, ocean: 1 } as const;

/** How far below the service's limits the tool stops: 1,000 an hour and 10,000 a day. */
export const HOUR_LIMIT = 900;
export const DAY_LIMIT = 9000;

/** How long a call may take before the caller falls back. */
export const ASK_MS = 4000;

/** How many calls go to the service at once; the rest wait their turn. */
export const IN_FLIGHT = 2;

/** How many spots' names are kept: the least recently asked go first. */
export const SPOTS_KEPT = 20_000;

/** How many searches' answers are kept for the session: the oldest go first. */
export const SEARCHES_KEPT = 200;

/** A place the service names. */
export interface Named {
  /** The named place, such as "Neko Harbor" or "Drake Passage": set when it isn't a town. */
  readonly location?: string;
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  readonly countryCode?: string;
  /** The named place's own point. */
  readonly at: { readonly lat: number; readonly lon: number };
  /** What kind of place it is, by the service's feature code, such as HBR or SEA. */
  readonly code?: string;
  /** How far it is from the point asked about, in km. */
  readonly km?: number;
}

/** Why there is no answer now: no account name, lookups off, credits used up, or no service. */
export type NotNow = "off" | "limit" | "unreachable";

/** How far a kind of place may be and still name a point, in km, by feature code; none for kinds never used. */
export const NAME_KM: Readonly<Record<string, number>> = {
  // Towns and villages: never past 25 km.
  PPL: 10,
  PPLA: 25,
  PPLA2: 25,
  PPLA3: 15,
  PPLA4: 10,
  PPLC: 25,
  PPLG: 25,
  PPLL: 5,
  PPLS: 5,
  PPLX: 3,
  STLMT: 5,
  // Coasts and water.
  HBR: 5,
  COVE: 5,
  INLT: 5,
  ANCH: 5,
  PRT: 5,
  BCH: 3,
  LK: 3,
  LKS: 5,
  RSV: 3,
  STM: 2,
  FJD: 25,
  BAY: 25,
  BAYS: 50,
  LGN: 10,
  GLCR: 25,
  SD: 100,
  CHN: 100,
  STRT: 300,
  GULF: 300,
  SEA: 1000,
  OCN: 5000,
  // Land.
  ISL: 25,
  ISLS: 50,
  ATOL: 25,
  ISLET: 3,
  PEN: 50,
  CAPE: 10,
  PT: 5,
  PK: 5,
  MT: 5,
  MTS: 50,
  PASS: 5,
  VLC: 10,
  VAL: 10,
  CNYN: 10,
  DSRT: 200,
  PLAT: 50,
  CRTR: 5,
  HDLD: 5,
  // Parks and named sites.
  PRK: 10,
  RESN: 10,
  RESW: 10,
  RESF: 10,
  RES: 10,
  OAS: 5,
  ANS: 1,
  HSTS: 1,
  RUIN: 1,
  CSTL: 1,
  MNMT: 1,
  MUS: 1,
  TMPL: 1,
  PAL: 1,
  PYR: 1,
  LTHSE: 1,
  STNB: 2,
  OBS: 1,
  AIRP: 3,
};

/** The feature classes a nearby lookup asks for: places, water, land, parks, sites. */
const NEAR_CLASSES = ["P", "H", "T", "L", "S"] as const;

/**
 * A spot as the names are kept by: a grid of 0.01°, about 1 km, the point a lookup sends. A
 * landmark names only what is within a km or two of it, so a wider grid would give its name, or
 * its "nothing here", to pictures several km away.
 */
export const spotOf = (p: { readonly lat: number; readonly lon: number }): string =>
  `${(Math.round(p.lat * 100) / 100).toFixed(2)},${(Math.round(p.lon * 100) / 100).toFixed(2)}`;

/** A GeoNames row, as its JSON calls give one. */
interface Row {
  readonly name?: string;
  readonly toponymName?: string;
  readonly lat?: string;
  readonly lng?: string;
  readonly fcode?: string;
  readonly fcl?: string;
  readonly countryName?: string;
  readonly countryCode?: string;
  readonly adminName1?: string;
  readonly population?: number;
  readonly distance?: string;
}

/** A row as a place: a town's names for a populated place, else the place's own name. */
export const namedOf = (row: Row, from?: { lat: number; lon: number }): Named | undefined => {
  const name = row.name || row.toponymName;
  const lat = Number(row.lat);
  const lon = Number(row.lng);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  const town = row.fcl === "P";
  const km = from ? meters(from, { lat, lon }) / 1000 : undefined;
  return {
    ...(town ? { town: name } : { location: name }),
    ...(row.adminName1 ? { state: row.adminName1 } : {}),
    ...(row.countryName ? { country: row.countryName } : {}),
    ...(row.countryCode ? { countryCode: row.countryCode } : {}),
    at: { lat, lon },
    ...(row.fcode ? { code: row.fcode } : {}),
    ...(km !== undefined ? { km: Math.round(km * 10) / 10 } : {}),
  };
};

/**
 * The best name for a point among nearby places: the one nearest for its kind (its distance over
 * the distance its kind may name from), only kinds that name places.
 */
export const bestOf = (rows: readonly Row[], at: { lat: number; lon: number }): Named | undefined =>
  rows
    .flatMap((r) => {
      const limit = r.fcode ? NAME_KM[r.fcode] : undefined;
      const named = limit === undefined ? undefined : namedOf(r, at);
      if (!named || limit === undefined || (named.km ?? 0) > limit) return [];
      return [{ named, score: (named.km ?? 0) / limit, pop: r.population ?? 0 }];
    })
    .toSorted((a, b) => a.score - b.score || b.pop - a.pop)
    .at(0)?.named;

/** The credits used this hour and this day. */
interface Use {
  hour: number;
  inHour: number;
  day: string;
  inDay: number;
  /** Until when the service said its credits were used up, in ms. */
  stopped?: number;
}

/** What the lookups need from outside: the account name, the files they keep, the network. */
export interface OnlineSetup {
  /** The GeoNames account name, from the local settings; none turns lookups off. */
  readonly account: () => string | undefined;
  /** The file kept spots' names go in. */
  readonly file: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

/** The kept file's shape. */
interface Kept {
  use?: Use;
  spots?: [string, Named | null][];
}

/** The GeoNames web service, within its limits, with each spot's name kept. */
export class GeoNamesService {
  private readonly setup: OnlineSetup;
  private readonly spots = new Map<string, Named | null>();
  private readonly asking = new Map<string, Promise<Named | null | NotNow>>();
  private readonly searches = new Map<string, Promise<Named[] | NotNow>>();
  private use: Use;
  /** Calls under way, and those waiting their turn: at most IN_FLIGHT at once. */
  private flying = 0;
  private readonly waiting: (() => void)[] = [];
  private saving: ReturnType<typeof setTimeout> | undefined;

  constructor(setup: OnlineSetup) {
    this.setup = setup;
    let kept: Kept = {};
    try {
      kept = JSON.parse(readFileSync(setup.file, "utf8")) as Kept;
    } catch {
      // Nothing kept yet.
    }
    // A file with no spots, or one that isn't a list, starts with none.
    const spots = Array.isArray(kept?.spots) ? kept.spots : [];
    for (const [k, v] of spots.slice(-SPOTS_KEPT)) this.spots.set(k, v);
    this.use = kept?.use ?? { hour: 0, inHour: 0, day: "", inDay: 0 };
  }

  private now(): number {
    return this.setup.now?.() ?? Date.now();
  }

  /** Whether lookups are on, and if not, why. */
  state(): "on" | NotNow {
    if (!this.setup.account()) return "off";
    this.roll();
    const u = this.use;
    if ((u.stopped ?? 0) > this.now()) return "limit";
    if (u.inHour >= HOUR_LIMIT || u.inDay >= DAY_LIMIT) return "limit";
    return "on";
  }

  /** When asking can start again after the limit, in ms; none when it can now. */
  resumes(): number | undefined {
    if (this.state() !== "limit") return undefined;
    const u = this.use;
    if ((u.stopped ?? 0) > this.now()) return u.stopped;
    if (u.inDay >= DAY_LIMIT) return Date.parse(`${u.day}T00:00:00Z`) + 86_400_000;
    return u.hour + 3_600_000;
  }

  /** Starts a new hour or day of credits when one has turned. */
  private roll(): void {
    const now = this.now();
    const hour = Math.floor(now / 3_600_000) * 3_600_000;
    const day = new Date(now).toISOString().slice(0, 10);
    if (this.use.hour !== hour) this.use = { ...this.use, hour, inHour: 0 };
    if (this.use.day !== day) this.use = { ...this.use, day, inDay: 0 };
  }

  /** One call to the service: its rows, or why not now. */
  private async call(path: string, query: readonly (readonly [string, string])[], cost: number) {
    const account = this.setup.account();
    if (!account) return "off" as const;
    if (this.state() !== "on") return "limit" as const;
    // A call that waits is handed the place of the one that ends, so a call that comes in
    // between can never take it as well.
    if (this.flying >= IN_FLIGHT) await new Promise<void>((go) => this.waiting.push(go));
    else this.flying += 1;
    try {
      return await this.send(path, query, cost, account);
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.flying -= 1;
    }
  }

  private async send(
    path: string,
    query: readonly (readonly [string, string])[],
    cost: number,
    account: string,
  ) {
    // Waiting its turn, the limit may have been reached.
    if (this.state() !== "on") return "limit" as const;
    this.use.inHour += cost;
    this.use.inDay += cost;
    this.later();
    const params = new URLSearchParams([
      ...query.map(([k, v]): [string, string] => [k, v]),
      ["username", account],
    ]);
    const url = `${GEONAMES}/${path}?${params}`;
    try {
      const res = await (this.setup.fetch ?? fetch)(url, {
        headers: { "User-Agent": "site-manager" },
        signal: AbortSignal.timeout(ASK_MS),
      });
      if (!res.ok) return "unreachable" as const;
      const body = (await res.json()) as Record<string, unknown> & {
        status?: { value?: number; message?: string };
      };
      // 18, 19 and 20: the daily, hourly or weekly credits are used up.
      const v = body.status?.value;
      if (v === 18 || v === 19 || v === 20) {
        this.use.stopped = v === 19 ? this.use.hour + 3_600_000 : this.now() + 86_400_000;
        this.later();
        return "limit" as const;
      }
      if (body.status) return "unreachable" as const;
      return body;
    } catch {
      return "unreachable" as const;
    }
  }

  /** Places by name, as typed: at most `limit`, or why not now. Kept for the session only. */
  search(q: string, limit = 8): Promise<Named[] | NotNow> {
    // Nothing typed asks nothing, and spends no credit.
    if (!q.trim()) return Promise.resolve([]);
    const key = `${limit} ${q.trim().toLowerCase()}`;
    let got = this.searches.get(key);
    if (!got) {
      got = this.call(
        "searchJSON",
        [
          ["q", q.trim()],
          ["maxRows", String(limit)],
          ["style", "MEDIUM"],
          ["lang", "en"],
          ["orderby", "relevance"],
        ],
        CREDITS.search,
      ).then((body) => {
        if (typeof body === "string") {
          this.searches.delete(key);
          return body;
        }
        const rows = (body["geonames"] ?? []) as Row[];
        return rows.flatMap((r) => namedOf(r) ?? []);
      });
      this.searches.set(key, got);
      while (this.searches.size > SEARCHES_KEPT)
        this.searches.delete(this.searches.keys().next().value as string);
    }
    return got;
  }

  /** A spot's kept name: the named place, null when the service has none, undefined when not asked. */
  kept(p: { readonly lat: number; readonly lon: number }): Named | null | undefined {
    return this.spots.get(spotOf(p));
  }

  /**
   * The named place nearest a point: a town within 25 km, a harbour, an island, a sea; null when
   * the service names nothing there, or why not now. One spot is asked once, however many
   * pictures it has.
   */
  nameAt(p: { readonly lat: number; readonly lon: number }): Promise<Named | null | NotNow> {
    const key = spotOf(p);
    const had = this.spots.get(key);
    if (had !== undefined) return Promise.resolve(had);
    let got = this.asking.get(key);
    if (!got) {
      got = this.lookUp(p).then((found) => {
        this.asking.delete(key);
        if (typeof found !== "string") this.keep(key, found);
        return found;
      });
      this.asking.set(key, got);
    }
    return got;
  }

  private async lookUp(p: { readonly lat: number; readonly lon: number }) {
    // Only a point rounded to about a kilometer leaves this machine.
    const at = { lat: Number(p.lat.toFixed(2)), lon: Number(p.lon.toFixed(2)) };
    const near = await this.call(
      "findNearbyJSON",
      [
        ["lat", String(at.lat)],
        ["lng", String(at.lon)],
        ["radius", "25"],
        ["maxRows", "40"],
        ["style", "MEDIUM"],
        ["lang", "en"],
        ...NEAR_CLASSES.map((c): [string, string] => ["featureClass", c]),
      ],
      CREDITS.nearby,
    );
    if (typeof near === "string") return near;
    const best = bestOf((near["geonames"] ?? []) as Row[], at);
    if (best) return best;
    // Nothing near: the sea or ocean it is in.
    const sea = await this.call(
      "oceanJSON",
      [
        ["lat", String(at.lat)],
        ["lng", String(at.lon)],
        ["lang", "en"],
      ],
      CREDITS.ocean,
    );
    if (typeof sea === "string") return sea;
    const ocean = sea["ocean"] as { name?: string; geonameId?: number } | undefined;
    return ocean?.name ? { location: ocean.name, at, code: "OCN" } : null;
  }

  private keep(key: string, named: Named | null): void {
    this.spots.delete(key);
    this.spots.set(key, named);
    while (this.spots.size > SPOTS_KEPT)
      this.spots.delete(this.spots.keys().next().value as string);
    this.later();
  }

  /** Writes what is kept soon, so a burst writes once. */
  private later(): void {
    if (this.saving) return;
    this.saving = setTimeout(() => this.save(), 1000);
    this.saving.unref?.();
  }

  /** Writes what is kept if a write is still waiting: asked as the tool stops. */
  flush(): void {
    if (this.saving) this.save();
  }

  /** Writes what is kept now. */
  save(): void {
    clearTimeout(this.saving);
    this.saving = undefined;
    const file = this.setup.file;
    mkdirSync(dirname(file), { recursive: true });
    const part = `${file}.part`;
    writeFileSync(part, JSON.stringify({ use: this.use, spots: [...this.spots] } satisfies Kept));
    renameSync(part, file);
  }
}
