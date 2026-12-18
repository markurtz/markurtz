// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * For the map, timeline, place and time tests: an album whose pictures have places, cameras and
 * zones, the places routes the stand-in server answers, and a stand-in for MapLibre (jsdom has no
 * WebGL) that records what it was asked.
 *
 * @module
 */

import { vi } from "vitest";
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
  routes["POST /places/zones"] = ({ body }) => [
    200,
    { zones: (body as { points: unknown[] }).points.map((_, i) => (i === 0 ? "-05:00" : null)) },
  ];
};

/** What the stand-in map and its markers were asked. */
export const seen = {
  maps: [] as FakeMap[],
  markers: [] as FakeMarker[],
  hits: [] as unknown[],
};

/** Forgets what the stand-in map was asked. */
export const forgetMaps = (): void => {
  seen.maps = [];
  seen.markers = [];
  seen.hits = [];
};

/** A stand-in for MapLibre's map: it keeps its sources and handlers, and fires them on asking. */
export class FakeMap {
  readonly options: Record<string, unknown>;
  readonly sources: Record<string, { data: unknown; setData: (d: unknown) => void }> = {};
  readonly layers: { id: string }[] = [];
  readonly handlers = new Map<string, ((e: unknown) => void)[]>();
  removed = false;
  readonly easeTo = vi.fn<(o: unknown) => void>();
  readonly fitBounds = vi.fn<(b: unknown, o: unknown) => void>();
  readonly queryRenderedFeatures = vi.fn<(p: unknown, o: unknown) => unknown[]>(() => seen.hits);
  readonly dragPan = { enable: vi.fn<() => void>(), disable: vi.fn<() => void>() };
  constructor(options: Record<string, unknown>) {
    this.options = options;
    const style = options["style"] as { sources?: Record<string, { data?: unknown }> } | undefined;
    for (const [id, source] of Object.entries(style?.sources ?? {}))
      this.addSource(id, { data: source.data });
    seen.maps.push(this);
  }
  on(type: string, layer: string | ((e: unknown) => void), fn?: (e: unknown) => void): void {
    const key = typeof layer === "string" ? `${type} ${layer}` : type;
    const run = (typeof layer === "string" ? fn : layer) as (e: unknown) => void;
    this.handlers.set(key, [...(this.handlers.get(key) ?? []), run]);
  }
  fire(key: string, e: unknown = {}): void {
    for (const run of this.handlers.get(key) ?? []) run(e);
  }
  addSource(id: string, source: { data: unknown }): void {
    const own = {
      ...source,
      setData: vi.fn<(d: unknown) => void>((d) => {
        own.data = d;
      }),
    };
    this.sources[id] = own;
  }
  getSource(id: string) {
    return this.sources[id];
  }
  addLayer(layer: { id: string }): void {
    this.layers.push(layer);
  }
  getZoom(): number {
    return 3;
  }
  /** A point on the screen: a pixel for each degree, from the top left. */
  project([lon, lat]: [number, number]) {
    return { x: lon + 180, y: 90 - lat };
  }
  unproject([x, y]: [number, number]) {
    return { lng: x - 180, lat: 90 - y };
  }
  remove(): void {
    this.removed = true;
  }
}

/** A stand-in for MapLibre's marker. */
export class FakeMarker {
  readonly options: { element: HTMLElement; draggable: boolean };
  at: [number, number] = [0, 0];
  readonly handlers = new Map<string, () => void>();
  removed = false;
  constructor(options: { element: HTMLElement; draggable: boolean }) {
    this.options = options;
    seen.markers.push(this);
  }
  setLngLat(at: [number, number]): this {
    this.at = at;
    return this;
  }
  addTo(): this {
    document.body.append(this.options.element);
    return this;
  }
  getElement(): HTMLElement {
    return this.options.element;
  }
  on(type: string, run: () => void): this {
    this.handlers.set(type, run);
    return this;
  }
  fire(type: string): void {
    this.handlers.get(type)?.();
  }
  getLngLat() {
    return { lng: -68.25, lat: -54.75 };
  }
  remove(): void {
    this.removed = true;
    this.options.element.remove();
  }
}

/** The stand-in module, for `vi.mock("maplibre-gl", …)`. */
export const fakeMapLibre = () => ({
  Map: FakeMap,
  Marker: FakeMarker,
  LngLatBounds: class {
    readonly points: unknown[] = [];
    extend(p: unknown): this {
      this.points.push(p);
      return this;
    }
  },
});
