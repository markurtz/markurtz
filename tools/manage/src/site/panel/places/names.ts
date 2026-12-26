// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Place names for points: the named place or town at a point, from the places routes, asked once
 * for each spot about a kilometer across and kept for the session. A point with no town within
 * 25 km takes the region it is in; with none known, it reads as degrees such as `64.82°S 63.49°W`.
 *
 * @module
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { media } from "../pictures/model.ts";

/** A point. */
export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

/** The spot a point is asked for by: two decimals, about a kilometer. */
export const spotKey = (p: LatLon): string => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

/** A point in degrees, such as `64.82°S 63.49°W`. */
export const degrees = (p: LatLon): string =>
  `${Math.abs(p.lat).toFixed(2)}°${p.lat < 0 ? "S" : "N"} ${Math.abs(p.lon).toFixed(2)}°${p.lon < 0 ? "W" : "E"}`;

/** A point's name as the places routes give it: a named place, a town or a region. */
export interface NearName {
  readonly location?: string;
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  /** A stand-in from this Mac while the place service can't be asked: ask again later. */
  readonly later?: true;
}

/**
 * A point's name: the named place or town the routes found for it (a town only within 25 km),
 * else the country or region it is in, else its degrees. Never how far it is from a town.
 */
export const nameOf = (name: NearName | null | undefined, p: LatLon): string =>
  name?.location ?? name?.town ?? name?.state ?? name?.country ?? degrees(p);

/** The names asked for so far, by spot: each asked once, even while it is being asked. */
const asked = new Map<string, Promise<string>>();

/** How many names are asked for at once: a long trip's hundreds of spots take their turn. */
export const NAMES_AT_ONCE = 4;

/** The asks on their way now, and those waiting for a turn. */
let running = 0;
const queue: (() => void)[] = [];

/** Runs an ask when a turn is free, and gives the next its turn once it answers. */
const inTurn = <T>(ask: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const go = (): void => {
      running += 1;
      void ask()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          queue.shift()?.();
        });
    };
    if (running < NAMES_AT_ONCE) go();
    else queue.push(go);
  });

/** Forgets the names asked for, for the tests. */
export const forgetNames = (): void => asked.clear();

/** A point's name, asked for once. */
export const placeName = (p: LatLon): Promise<string> => {
  const key = spotKey(p);
  let name = asked.get(key);
  if (!name) {
    name = inTurn(() =>
      media<{ name: NearName | null }>(
        `/places/near?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`,
        undefined,
      ),
    )
      .then((got) => {
        // A stand-in given while the place service is out is shown, not kept: asked again next
        // time, it may have the place's own name.
        if (got.name?.later) asked.delete(key);
        return nameOf(got.name, p);
      })
      // A name that can't be asked reads as degrees, and is asked again next time.
      .catch(() => {
        asked.delete(key);
        return degrees(p);
      });
    asked.set(key, name);
  }
  return name;
};

/**
 * The names of some points, by spot: degrees until each is known. Asks only for the spots it
 * hasn't asked for yet.
 */
export const usePlaceNames = (points: readonly LatLon[]): ((p: LatLon) => string) => {
  const keys = useMemo(() => [...new Set(points.map(spotKey))].toSorted().join(";"), [points]);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    if (!keys) return undefined;
    let live = true;
    const spots = keys.split(";").map((k) => {
      const [lat, lon] = k.split(",").map(Number);
      return { key: k, p: { lat: lat as number, lon: lon as number } };
    });
    // Each name shows as it comes: one slow answer doesn't keep the rest as degrees.
    for (const s of spots)
      void placeName(s.p).then((name) => {
        if (live) setNames((had) => new Map(had).set(s.key, name));
        return name;
      });
    return () => {
      live = false;
    };
  }, [keys]);
  // The same function until a name arrives, so what is worked out from it holds between draws.
  return useCallback((p: LatLon) => names.get(spotKey(p)) ?? degrees(p), [names]);
};
