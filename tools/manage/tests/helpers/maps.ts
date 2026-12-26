// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A stand-in for MapLibre (jsdom has no WebGL): it records what it was asked and fires its events
 * on asking.
 *
 * @module
 */

import { vi } from "vitest";

/** What the stand-in map was asked, and what it answers a query for rendered features with. */
export const seen = {
  maps: [] as FakeMap[],
  hits: [] as unknown[],
  /** What a cluster holds, as a source's getClusterLeaves answers. */
  leaves: [] as unknown[],
  workerUrl: undefined as string | undefined,
  /** Whether making a map fails, as with no WebGL. */
  noWebGl: false,
};

/** Forgets what the stand-in map was asked. */
export const forgetMaps = (): void => {
  seen.maps = [];
  seen.hits = [];
  seen.leaves = [];
  seen.noWebGl = false;
};

/** A stand-in for MapLibre's map: it keeps its sources and handlers, and fires them on asking. */
export class FakeMap {
  readonly options: Record<string, unknown>;
  readonly sources: Record<
    string,
    {
      data: unknown;
      setData: (d: unknown) => void;
      getClusterLeaves: (id: number, n: number, from: number) => Promise<unknown[]>;
    }
  > = {};
  readonly layers: { id: string; before?: string | undefined }[] = [];
  readonly images = new Map<string, unknown>();
  readonly handlers = new Map<string, ((e: unknown) => void)[]>();
  readonly canvas = document.createElement("canvas");
  removed = false;
  /** Whether its style has loaded: as MapLibre's, its style's sources are there only then. */
  styled = false;
  zoom = 3;
  readonly easeTo = vi.fn<(o: unknown) => void>();
  readonly jumpTo = vi.fn<(o: { zoom?: number }) => void>((o) => {
    if (o.zoom !== undefined) this.zoom = o.zoom;
  });
  readonly resize = vi.fn<() => void>();
  readonly fitBounds = vi.fn<(b: unknown, o: unknown) => void>();
  readonly queryRenderedFeatures = vi.fn<(p: unknown, o: unknown) => unknown[]>(() => seen.hits);
  readonly dragPan = { enable: vi.fn<() => void>(), disable: vi.fn<() => void>() };
  constructor(options: Record<string, unknown>) {
    if (seen.noWebGl) throw new Error("Failed to initialize WebGL");
    this.options = options;
    const style = options["style"] as
      | { sources?: Record<string, { data?: unknown }>; layers?: { id: string }[] }
      | undefined;
    for (const [id, source] of Object.entries(style?.sources ?? {}))
      this.addSource(id, { data: source.data });
    for (const layer of style?.layers ?? []) this.layers.push(layer);
    seen.maps.push(this);
  }
  on(type: string, layer: string | ((e: unknown) => void), fn?: (e: unknown) => void): void {
    const key = typeof layer === "string" ? `${type} ${layer}` : type;
    const run = (typeof layer === "string" ? fn : layer) as (e: unknown) => void;
    this.handlers.set(key, [...(this.handlers.get(key) ?? []), run]);
  }
  once(type: string, layer: string | ((e: unknown) => void), fn?: (e: unknown) => void): void {
    const then = (typeof layer === "string" ? fn : layer) as (e: unknown) => void;
    const run = (e: unknown): void => {
      if (typeof layer === "string") this.off(type, layer, run);
      else this.off(type, run);
      then(e);
    };
    if (typeof layer === "string") this.on(type, layer, run);
    else this.on(type, run);
  }
  off(type: string, layer: string | ((e: unknown) => void), fn?: (e: unknown) => void): void {
    const key = typeof layer === "string" ? `${type} ${layer}` : type;
    const gone = typeof layer === "string" ? fn : layer;
    this.handlers.set(
      key,
      (this.handlers.get(key) ?? []).filter((f) => f !== gone),
    );
  }
  fire(key: string, e: unknown = {}): void {
    if (key === "load") this.styled = true;
    for (const run of this.handlers.get(key) ?? []) run(e);
  }
  addSource(id: string, source: { data?: unknown }): void {
    const own = {
      ...source,
      data: source.data,
      setData: vi.fn<(d: unknown) => void>((d) => {
        own.data = d;
      }),
      getClusterLeaves: vi.fn<(id: number, n: number, from: number) => Promise<unknown[]>>(
        async () => seen.leaves,
      ),
    };
    this.sources[id] = own;
  }
  getSource(id: string) {
    return this.styled ? this.sources[id] : undefined;
  }
  removeSource(id: string): void {
    delete this.sources[id];
  }
  addLayer(layer: { id: string }, before?: string): void {
    this.layers.push({ ...layer, before });
  }
  getLayer(id: string) {
    return this.layers.find((l) => l.id === id);
  }
  removeLayer(id: string): void {
    const at = this.layers.findIndex((l) => l.id === id);
    if (at !== -1) this.layers.splice(at, 1);
  }
  hasImage(id: string): boolean {
    return this.images.has(id);
  }
  addImage(id: string, image: unknown): void {
    this.images.set(id, image);
  }
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }
  getZoom(): number {
    return this.zoom;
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

/** The stand-in module, for `vi.mock("maplibre-gl", …)`. */
export const fakeMapLibre = () => ({
  Map: FakeMap,
  setWorkerUrl: (url: string): void => {
    seen.workerUrl = url;
  },
  LngLatBounds: class {
    readonly points: unknown[] = [];
    extend(p: unknown): this {
      this.points.push(p);
      return this;
    }
  },
});
