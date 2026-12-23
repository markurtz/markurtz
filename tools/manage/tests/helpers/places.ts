// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * For the map, timeline, place and time tests: an album whose pictures have places, cameras and
 * zones, the places routes the stand-in server answers, and a stand-in for MapLibre (jsdom has no
 * WebGL) that records what it was asked and fires its events on asking.
 *
 * @module
 */

import type { AlbumMedia, Picture } from "../../src/page/api.ts";
import { ANT, cloudPicture, picture, type Routes, stack, TRIP_MEDIA } from "./page.ts";

/** A picture of the trip with a camera, a zone and maybe a place. */
export const shot = (
  name: string,
  taken: string | undefined,
  more: { camera?: string; zone?: string; lat?: number; lon?: number; town?: string } = {},
  where: Picture["where"] = "local",
): Picture => {
  const p = picture(stack(name, taken, { standings: [{ to: ANT, status: "ready" }] }), where);
  const st = p.stack as NonNullable<Picture["stack"]>;
  const { camera, ...facts } = more;
  return {
    ...p,
    facts: { ...p.facts, ...facts },
    stack: { ...st, facts: { ...st.facts, ...facts }, ...(camera ? { camera } : {}) },
  };
};

/** The camera and the phone of the trip. */
export const CANON = "Canon EOS R8 #9012";
export const PHONE = "Apple iPhone 16 Pro";

/** The trip with places: two by the camera (one placed), one by the phone (placed), one with none. */
export const PLACED: AlbumMedia = {
  ...TRIP_MEDIA,
  pictures: [
    shot("a.jpg", "2024-12-24 10:00:00", {
      camera: CANON,
      zone: "-03:00",
      lat: -54.8,
      lon: -68.3,
      town: "Ushuaia",
    }),
    shot("b.jpg", "2024-12-24 10:30:00", { camera: CANON, zone: "-03:00" }),
    shot("p.jpg", "2024-12-24 08:31:00", {
      camera: PHONE,
      zone: "-03:00",
      lat: -54.81,
      lon: -68.31,
    }),
    shot("n.jpg", undefined),
    cloudPicture(9, "2024-12-24 12:00:00"),
  ],
};

/** The place routes, answering for Ushuaia; with the album's media set to `media`. */
export const placesRoutes = (routes: Routes, media: AlbumMedia = PLACED): void => {
  routes["GET /albums/media"] = ({ query }) =>
    query["id"] === ANT ? [200, media] : [400, { error: "no such album" }];
  routes["GET /places/town"] = ({ query }) => [
    200,
    query["q"] === "Ushuaia"
      ? {
          town: {
            town: "Ushuaia",
            country: "Argentina",
            countryCode: "AR",
            state: "Tierra del Fuego",
            at: { lat: -54.8, lon: -68.3 },
          },
        }
      : { town: null },
  ];
  routes["GET /places/near"] = () => [
    200,
    { town: { town: "Ushuaia", country: "Argentina", countryCode: "AR" } },
  ];
  routes["GET /places/countries"] = () => [
    200,
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "Argentina" },
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [-70, -56],
                  [-66, -56],
                  [-66, -53],
                  [-70, -53],
                  [-70, -56],
                ],
              ],
            ],
          },
        },
      ],
    },
  ];
  routes["GET /places/history"] = () => [
    200,
    {
      timeline: true,
      stays: [
        {
          from: Date.UTC(2024, 11, 24, 11),
          to: Date.UTC(2024, 11, 24, 12),
          lat: -54.8,
          lon: -68.3,
          town: "Ushuaia",
        },
        {
          from: Date.UTC(2024, 11, 24, 12),
          to: Date.UTC(2024, 11, 24, 13),
          lat: 0,
          lon: 0,
          moving: true,
        },
        { from: Date.UTC(2024, 11, 24, 13), to: Date.UTC(2024, 11, 24, 13, 20), lat: 0, lon: 0 },
      ],
      zones: [],
      left: 3,
    },
  ];
  // The path: a Timeline file named; along the trip's morning when asked for a span.
  routes["GET /places/path"] = ({ query }) => [
    200,
    {
      timeline: true,
      points:
        query["from"] === undefined
          ? []
          : [
              [Date.UTC(2024, 11, 24, 11), -54.8, -68.3],
              [Date.UTC(2024, 11, 24, 13), -54.9, -68.1],
            ],
      zones: [{ from: Date.UTC(2024, 11, 24), to: Date.UTC(2024, 11, 25), minutes: -180 }],
      skipped: 0,
    },
  ];
  routes["POST /places/zones"] = ({ body }) => [
    200,
    {
      zones: (body as { points: unknown[] }).points.map((_, i) => (i === 0 ? "-05:00" : null)),
      names: (body as { points: unknown[] }).points.map((_, i) =>
        i === 0 ? "America/Lima" : null,
      ),
    },
  ];
};

export { FakeMap, fakeMapLibre, forgetMaps, seen } from "./maps.ts";
