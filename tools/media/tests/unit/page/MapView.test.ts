// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map: clustered pins, a click picks one, the focused one drags, a click elsewhere places the
// pictures picked; guesses show dashed. MapLibre stands in, as jsdom has no WebGL.
import { act, screen, waitFor } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Previewed, Stack } from "../../../src/page/api.ts";
import { MAP_STYLE, MapView } from "../../../src/page/MapView.tsx";
import { type Call, fakeBrowser, show, stack, tidyPage } from "../../helpers/page.ts";

/** What the stand-in map and its markers were asked. */
const seen = vi.hoisted(() => ({
  maps: [] as {
    options: Record<string, unknown>;
    sources: Record<string, { data: unknown; setData: (d: unknown) => void }>;
    layers: { id: string }[];
    fire: (key: string, e: unknown) => void;
    easeTo: (o: unknown) => void;
    fitBounds: (b: unknown, o: unknown) => void;
    queryRenderedFeatures: (p: unknown, o: unknown) => unknown[];
    removed: boolean;
  }[],
  markers: [] as {
    options: { element: HTMLElement; draggable: boolean };
    at: [number, number];
    fire: (key: string) => void;
    removed: boolean;
  }[],
  hits: [] as unknown[],
}));

vi.mock("maplibre-gl", () => {
  class FakeMap {
    options: Record<string, unknown>;
    sources: Record<string, { data: unknown; setData: (d: unknown) => void }> = {};
    layers: { id: string }[] = [];
    handlers = new Map<string, ((e: unknown) => void)[]>();
    removed = false;
    easeTo = vi.fn<(o: unknown) => void>();
    fitBounds = vi.fn<(b: unknown, o: unknown) => void>();
    queryRenderedFeatures = vi.fn<(p: unknown, o: unknown) => unknown[]>(() => seen.hits);
    constructor(options: Record<string, unknown>) {
      this.options = options;
      seen.maps.push(this);
    }
    on(type: string, layer: string | ((e: unknown) => void), fn?: (e: unknown) => void): void {
      const key = typeof layer === "string" ? `${type} ${layer}` : type;
      const run = (typeof layer === "string" ? fn : layer) as (e: unknown) => void;
      this.handlers.set(key, [...(this.handlers.get(key) ?? []), run]);
    }
    fire(key: string, e: unknown): void {
      for (const run of this.handlers.get(key) ?? []) run(e);
    }
    addSource(id: string, source: { data: unknown }): void {
      const own: { data: unknown; setData: (d: unknown) => void } = {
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
    remove(): void {
      this.removed = true;
    }
  }
  class Marker {
    options: { element: HTMLElement; draggable: boolean };
    at: [number, number] = [0, 0];
    handlers = new Map<string, () => void>();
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
      return this;
    }
    on(type: string, run: () => void): this {
      this.handlers.set(type, run);
      return this;
    }
    fire(type: string): void {
      this.handlers.get(type)?.();
    }
    getLngLat() {
      return { lng: 10.5, lat: 20.25 };
    }
    remove(): void {
      this.removed = true;
    }
  }
  class LngLatBounds {
    points: unknown[] = [];
    extend(p: unknown): this {
      this.points.push(p);
      return this;
    }
  }
  return { Map: FakeMap, Marker, LngLatBounds };
});

let calls: Call[];

beforeEach(() => {
  seen.maps.length = 0;
  seen.markers.length = 0;
  seen.hits = [];
  calls = fakeBrowser({
    "POST /edits": ({ body }) => [
      200,
      { id: "1", title: (body as { title: string }).title, changes: [], guesses: [] },
    ],
  });
});

afterEach(tidyPage);

const placed = (name: string, lat: number, lon: number): Stack => {
  const s = stack(name, "2024-12-28 09:00:00");
  return { ...s, facts: { ...s.facts, lat, lon } };
};

const A = placed("a.jpg", -54.8, -68.3);
const B = placed("b.jpg", -64.8, -62.9);
const C = stack("c.jpg", undefined);

type Props = Parameters<typeof MapView>[0];

/** Changes the map's props, as its parent would. */
let setProps: (props: Props) => void = () => {};

/** The map's parent. */
const Host = (first: Props) => {
  const [props, set] = useState(first);
  setProps = set;
  return createElement(MapView, props);
};

/** Shows the map. */
const draw = (props: Partial<Props> = {}) => {
  const onPick = vi.fn<(id: string, how: "one") => void>();
  const previews: Previewed[] = [];
  const all = {
    folder: "/pics/trip",
    stacks: [A, B, C],
    picked: [] as Stack[],
    focus: undefined,
    guesses: [],
    onPick,
    onPreview: (p: Previewed) => previews.push(p),
    ...props,
  };
  const view = show(createElement(Host, all));
  return { onPick, previews, view, all };
};

/** How many pins the map's data has. */
const pinsIn = (m: (typeof seen.maps)[number]): unknown[] =>
  ((m.sources["pins"] as { data: unknown }).data as { features: unknown[] }).features;

/** The map, once loaded. */
const loaded = () => {
  const m = seen.maps[0] as (typeof seen.maps)[number];
  act(() => m.fire("load", {}));
  return m;
};

describe("map", { tags: ["smoke"] }, () => {
  test("clusters the pins, picks one on a click, and zooms into a cluster", () => {
    const { onPick, view, all } = draw();
    const m = loaded();
    expect(m.options["style"]).toBe(MAP_STYLE);
    expect(m.layers.map((l) => l.id)).toEqual(["clusters", "counts", "points"]);
    expect(pinsIn(m)).toHaveLength(2);
    expect(screen.getByText(/1 with no place\. Pick pictures/)).toBeTruthy();
    m.fire("click points", { features: [{ properties: { id: "/pics/trip/a.jpg" } }] });
    m.fire("click points", { features: [] });
    expect(onPick).toHaveBeenCalledTimes(1);
    m.fire("click clusters", { features: [{ geometry: { type: "Point", coordinates: [1, 2] } }] });
    m.fire("click clusters", { features: [] });
    expect(m.easeTo).toHaveBeenCalledWith({ center: [1, 2], zoom: 5 });
    expect(m.easeTo).toHaveBeenCalledTimes(1);
    // A click with nothing picked places nothing.
    m.fire("click", { point: {}, lngLat: { lat: 1, lng: 2 } });
    // The pins follow the folder; the view fits them once.
    act(() => setProps({ ...all, stacks: [A] }));
    expect(pinsIn(m)).toHaveLength(1);
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
    // Another folder's pins are fitted again.
    act(() => setProps({ ...all, folder: "/pics/other", stacks: [B] }));
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(m.removed).toBe(true);
    expect(calls.filter((c) => c.path === "/edits")).toEqual([]);
  });

  test("places the pictures picked where the map is clicked, and drags the focused pin", async () => {
    const { previews, all } = draw({ picked: [B, C], focus: "/pics/trip/a.jpg" });
    const m = loaded();
    expect(screen.getByText(/Click the map to put 2 pictures there\./)).toBeTruthy();
    seen.hits = [{}];
    m.fire("click", { point: {}, lngLat: { lat: 1, lng: 2 } });
    seen.hits = [];
    m.fire("click", { point: {}, lngLat: { lat: 1.5, lng: 2.25 } });
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(calls.at(-1)?.body).toEqual({
      title: "Place for 2 pictures",
      edits: [
        { files: ["/pics/trip/b.jpg"], set: { lat: "1.500000", lon: "2.250000" } },
        { files: ["/pics/trip/c.jpg"], set: { lat: "1.500000", lon: "2.250000" } },
      ],
    });
    const pin = seen.markers.at(-1) as (typeof seen.markers)[number];
    expect(pin.options.draggable).toBe(true);
    expect(pin.options.element.title).toBe("a.jpg");
    pin.fire("dragend");
    await waitFor(() => expect(previews).toHaveLength(2));
    expect(calls.at(-1)?.body).toEqual({
      title: "Place for a.jpg",
      edits: [{ files: ["/pics/trip/a.jpg"], set: { lat: "20.250000", lon: "10.500000" } }],
    });
    // A new focus moves the handle.
    act(() => setProps({ ...all, focus: "/pics/trip/b.jpg" }));
    expect(pin.removed).toBe(true);
  });

  test("shows the places a preview guessed, dashed with why", () => {
    draw({
      guesses: [{ file: "/pics/trip/c.jpg", lat: 3, lon: 4, reason: "near b.jpg" }],
      focus: "/pics/trip/c.jpg",
    });
    loaded();
    const guess = seen.markers.find((p) => p.options.element.classList.contains("guess"));
    expect(guess?.options.element.title).toBe("Guessed: near b.jpg");
    expect(guess?.options.draggable).toBe(false);
  });

  test("says why a move couldn't be previewed, and leaves a map with no pins where it is", async () => {
    tidyPage();
    calls = fakeBrowser({ "POST /edits": () => [400, { error: "lat out of range" }] });
    const { all } = draw({ stacks: [C], picked: [C] });
    void all;
    const m = loaded();
    expect(m.fitBounds).not.toHaveBeenCalled();
    m.fire("click", { point: {}, lngLat: { lat: 1, lng: 2 } });
    expect(await screen.findByText("lat out of range")).toBeTruthy();
  });

  test("a pin whose picture has no name, before the map loads", () => {
    const nameless = { ...A, files: [] };
    draw({ stacks: [nameless], focus: nameless.id });
    expect(seen.markers.at(-1)?.options.element.title).toBe("");
  });
});
