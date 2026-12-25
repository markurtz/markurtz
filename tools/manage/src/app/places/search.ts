// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Finding a place by name as it is typed: the places set by hand before (which this machine
 * remembers, being the names its pictures use), countries and regions from the site's own
 * outlines, and the place service's answers when it is on. Searched names that aren't used are
 * not kept.
 *
 * A query is a name and, after commas, words its region or country must have: "Paris" finds the
 * best known Paris first, "Paris, Texas" the one in Texas. Accents and case don't matter.
 *
 * @module
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GeoNamesService, Named, NotNow } from "../../meta/online.ts";

/** What kind of place a result is. */
export type PlaceKind = "town" | "region" | "named" | "yours";

/** A place found by name. */
export interface FoundPlace {
  readonly kind: PlaceKind;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** A town's own name: set for towns only. */
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  readonly countryCode?: string;
  /** What a named place is, such as "harbour" or "island". */
  readonly feature?: string;
}

/** A named place as the outlines and the remembered places hold it. */
export interface NamedRow {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  readonly country?: string | undefined;
  readonly town?: string | undefined;
  readonly state?: string | undefined;
  readonly countryCode?: string | undefined;
  readonly feature?: string | undefined;
  /** Other names it goes by, searched too. */
  readonly also?: readonly string[];
}

/** A place set by hand, with when it was last used. */
export interface Remembered extends NamedRow {
  readonly used: number;
}

/** How many places set by hand the machine remembers: the oldest used go first. */
export const REMEMBER_MAX = 500;

/** How many results a search gives. */
export const RESULTS = 8;

/** Text as a search compares it: no accents, no case, words split by spaces. */
export const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A row and the folded words it is searched by. */
interface Entry<T> {
  readonly row: T;
  readonly names: readonly string[];
  /** Its region and country words, for the words after a comma. */
  readonly within: string;
}

/** How well a name matches the first part of a query: 3 whole, 2 its start, 1 a word's start. */
const matchOf = (names: readonly string[], q: string): number => {
  let best = 0;
  for (const n of names) {
    if (n === q) return 3;
    if (n.startsWith(q)) best = Math.max(best, 2);
    else if (n.includes(` ${q}`)) best = Math.max(best, 1);
  }
  return best;
};

/** Where the search's places come from. */
export interface SearchSources {
  /** The site's countries, each with a point inside to put it at; read once. */
  readonly regions: () => readonly NamedRow[];
  /** The place service; none, or off, finds only what is on this machine. */
  readonly online?: GeoNamesService | undefined;
  /** The file the places set by hand are remembered in. */
  readonly rememberFile: string;
}

/** What a search found, and whether the place service answered. */
export interface Found {
  readonly places: readonly FoundPlace[];
  /** Why the service wasn't asked or didn't answer, when it wasn't or didn't. */
  readonly offline?: NotNow;
}

/** Searches every list of places by name. */
export class PlaceSearch {
  private readonly sources: SearchSources;
  private regions?: Entry<NamedRow>[];
  private remembered?: Remembered[];

  constructor(sources: SearchSources) {
    this.sources = sources;
  }

  private entries(rows: readonly NamedRow[]): Entry<NamedRow>[] {
    return rows.map((row) => ({
      row,
      names: [row.name, ...(row.also ?? [])].map(fold),
      within: fold(row.country ?? ""),
    }));
  }

  /** The places set by hand, most recently used first. */
  yours(): readonly Remembered[] {
    if (!this.remembered) {
      try {
        const got = JSON.parse(readFileSync(this.sources.rememberFile, "utf8")) as unknown;
        this.remembered = Array.isArray(got)
          ? (got as Remembered[]).filter(
              (r) =>
                typeof r?.name === "string" && Number.isFinite(r.lat) && Number.isFinite(r.lon),
            )
          : [];
      } catch {
        this.remembered = [];
      }
    }
    return this.remembered.toSorted((a, b) => b.used - a.used);
  }

  /** Remembers a place set by hand, by its name: the same name again moves it. */
  remember(place: NamedRow, now = Date.now()): void {
    const name = place.name.trim();
    if (!name) return;
    const key = fold(name);
    const kept = this.yours().filter((r) => fold(r.name) !== key);
    const next: Remembered[] = [
      {
        name,
        lat: place.lat,
        lon: place.lon,
        ...(place.town ? { town: place.town } : {}),
        ...(place.state ? { state: place.state } : {}),
        ...(place.country ? { country: place.country } : {}),
        ...(place.countryCode ? { countryCode: place.countryCode } : {}),
        used: now,
      },
      ...kept,
    ].slice(0, REMEMBER_MAX);
    this.remembered = next;
    const file = this.sources.rememberFile;
    mkdirSync(dirname(file), { recursive: true });
    const part = `${file}.part`;
    writeFileSync(part, `${JSON.stringify(next, null, 1)}\n`);
    renameSync(part, file);
  }

  /** A place's center by its whole name, as the best result names it; none for another name. */
  async locate(name: string): Promise<{ lat: number; lon: number } | undefined> {
    const {
      places: [best],
    } = await this.search(name, false, 1);
    const [head = ""] = name.split(",");
    return best && fold(best.name) === fold(head) ? { lat: best.lat, lon: best.lon } : undefined;
  }

  /**
   * The places a query names, best first: at most RESULTS. With `online`, the place service's
   * answers join those on this machine (each counts a credit, so the panel asks after a pause).
   */
  async search(query: string, online = false, limit = RESULTS): Promise<Found> {
    const [head = "", ...rest] = query.split(",");
    const q = fold(head);
    if (!q) return { places: [] };
    const within = rest.map(fold).filter(Boolean);
    const inside = (e: { within: string }): boolean =>
      within.every((w) => ` ${e.within} `.includes(` ${w}`));
    this.regions ??= this.entries(this.sources.regions());
    const scored: { place: FoundPlace; match: number; rank: number }[] = [];
    // The places set by hand first among equals: they are the ones used again.
    for (const r of this.entries(this.yours())) {
      const match = matchOf(r.names, q);
      if (match && inside(r)) scored.push({ place: namedPlace(r.row, "yours"), match, rank: 4 });
    }
    for (const r of this.regions) {
      const match = matchOf(r.names, q);
      if (match && inside(r)) scored.push({ place: namedPlace(r.row, "region"), match, rank: 3 });
    }
    let offline: NotNow | undefined;
    if (online && q.length >= 3) {
      const got = this.sources.online ? await this.sources.online.search(query, limit) : "off";
      if (typeof got === "string") offline = got;
      else
        got.forEach((n, i) => {
          const place = foundOf(n);
          // The service's own order, after what this machine knows of the same name.
          scored.push({
            place,
            match: Math.max(1, matchOf([fold(place.name)], q)),
            rank: 2 - i / 100,
          });
        });
    }
    const seen = new Set<string>();
    const places = scored
      .toSorted(
        (a, b) => b.match - a.match || b.rank - a.rank || a.place.name.localeCompare(b.place.name),
      )
      .filter((s) => {
        // One of each name in one country: a place remembered and found again.
        const key = `${fold(s.place.name)}|${fold(s.place.country ?? "")}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, limit)
      .map((s) => s.place);
    return { places, ...(offline ? { offline } : {}) };
  }
}

/** A place the service names, as a search result. */
const foundOf = (n: Named): FoundPlace => ({
  kind: n.town ? "town" : "named",
  name: n.location ?? n.town ?? "",
  lat: n.at.lat,
  lon: n.at.lon,
  ...(n.town ? { town: n.town } : {}),
  ...(n.state ? { state: n.state } : {}),
  ...(n.country ? { country: n.country } : {}),
  ...(n.countryCode ? { countryCode: n.countryCode } : {}),
  ...(n.code ? { feature: n.code } : {}),
});

const namedPlace = (r: NamedRow, kind: PlaceKind): FoundPlace => ({
  kind,
  name: r.name,
  lat: r.lat,
  lon: r.lon,
  ...(r.town ? { town: r.town } : {}),
  ...(r.state ? { state: r.state } : {}),
  ...(r.country ? { country: r.country } : {}),
  ...(r.countryCode ? { countryCode: r.countryCode } : {}),
  ...(r.feature ? { feature: r.feature } : {}),
});
