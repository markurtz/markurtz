// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Place names for points, so no screen shows raw coordinates: the town nearest a point, from the
 * places routes, asked once for each spot about a kilometer across and kept for the session. A
 * point with no town near says how far the nearest one is; with none known, it reads as degrees
 * such as `64.8°S 63.5°W`.
 *
 * @module
 */

import { useEffect, useMemo, useState } from "react";
import { media } from "../pictures/model.ts";
import type { Town } from "./model.ts";

/** How close a town must be to name a point by itself, in km. */
export const NAMED_KM = 25;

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

/** The nearest town as a point's name: the town, or how far it is, or the degrees. */
export const nameOf = (town: (Town & { km?: number }) | undefined, p: LatLon): string => {
  if (!town?.town) return town?.country ?? degrees(p);
  if (town.km === undefined || town.km <= NAMED_KM) return town.town;
  return `${Math.round(town.km)} km from ${town.town}`;
};

/** The names asked for so far, by spot: each asked once, even while it is being asked. */
const asked = new Map<string, Promise<string>>();

/** Forgets the names asked for, for the tests. */
export const forgetNames = (): void => asked.clear();

/** A point's name, asked for once. */
export const placeName = (p: LatLon): Promise<string> => {
  const key = spotKey(p);
  let name = asked.get(key);
  if (!name) {
    name = media<{ town: (Town & { km?: number }) | null }>(
      `/places/near?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`,
      undefined,
    )
      .then((got) => nameOf(got.town ?? undefined, p))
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
    void Promise.all(spots.map(async (s) => [s.key, await placeName(s.p)] as const)).then(
      (found) => {
        if (live) setNames(new Map(found));
        return found;
      },
    );
    return () => {
      live = false;
    };
  }, [keys]);
  return (p) => names.get(spotKey(p)) ?? degrees(p);
};
