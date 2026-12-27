// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map of Time and place over a stand-in MapLibre: its pins, picked ones apart, the location
// history's line, the country outlines whenever they come, a pin's click, and no WebGL.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Pin } from "../../../../../src/site/panel/map/pins.ts";
import { DARK, LIGHT } from "../../../../../src/site/panel/map/style.ts";
import { PlaceMap } from "../../../../../src/site/panel/places/PlaceMap.tsx";
import { type FakeMap, forgetMaps, seen } from "../../../../helpers/maps.ts";

const FIT_PADDING = 40;

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/maps.ts")).fakeMapLibre());

const PINS: Pin[] = [
  { id: "a", lat: -64.8, lon: -63.5, kind: "known" },
  { id: "b", lat: -54.8, lon: -68.3, kind: "guess" },
];

let countries: () => Promise<Response>;
beforeEach(() => {
  forgetMaps();
  countries = async () => Response.json({ type: "FeatureCollection", features: [{}] });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly run: () => void;
      constructor(run: () => void) {
        this.run = run;
      }
      observe(): void {
        this.run();
      }
      disconnect(): void {}
    },
  );
  vi.stubGlobal("fetch", () => countries());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetMaps();
});

/** Draws the map; what a pin's click picked. */
const draw = (picked: ReadonlySet<string> = new Set(), pins: readonly Pin[] = PINS) => {
  const onPick = vi.fn<(id: string) => void>();
  const path: [number, number, number][] = [[0, -64.8, -63.5]];
  const view = render(createElement(PlaceMap, { pins, picked, path, onPick }));
  return { onPick, view, path };
};

/** The ids in one of the map's sources. */
const idsIn = (m: FakeMap, source: string): unknown[] =>
  (m.sources[source] as { data: { features: { properties: { id: string } }[] } }).data.features.map(
    (f) => f.properties.id,
  );

/** The background color a map was made with. */
const paper = (m: FakeMap): unknown =>
  (m.options["style"] as { layers: { paint: Record<string, unknown> }[] }).layers[0]?.paint[
    "background-color"
  ];

describe("the map", { tags: ["smoke"] }, () => {
  test("its pins, the picked apart, fitted once; the history's line; a click picks", async () => {
    const { onPick, view, path } = draw(new Set(["b"]));
    const m = seen.maps[0] as FakeMap;
    expect(m.resize).toHaveBeenCalled();
    act(() => m.fire("load"));
    expect(m.sources["streets"]).toBeTruthy();
    expect(idsIn(m, "pins")).toEqual(["a"]);
    expect(idsIn(m, "chosen")).toEqual(["b"]);
    expect(m.fitBounds.mock.calls[0]?.[1]).toMatchObject({ padding: FIT_PADDING });
    expect(m.sources["track"]?.setData).toHaveBeenCalled();
    await waitFor(() => expect(m.sources["countries"]?.setData).toHaveBeenCalled());
    act(() => m.fire("click points", { features: [{ properties: { id: "a" } }] }));
    act(() => m.fire("click chosen", { features: [] }));
    expect(onPick.mock.calls).toEqual([["a"]]);
    view.rerender(createElement(PlaceMap, { pins: PINS, picked: new Set<string>(), path, onPick }));
    expect(idsIn(m, "pins")).toEqual(["a", "b"]);
    expect(m.fitBounds).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "Map of the pictures with a place" })).toBeTruthy();
  });

  test("with no pins, nothing to fit", async () => {
    draw(new Set(), []);
    const m = seen.maps[0] as FakeMap;
    act(() => m.fire("load"));
    await waitFor(() => expect(m.sources["countries"]?.setData).toHaveBeenCalled());
    expect(m.fitBounds).not.toHaveBeenCalled();
  });

  test("outlines that come after it goes are let go; with none it draws on", async () => {
    let answer: ((r: Response) => void) | undefined;
    countries = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    draw();
    const m = seen.maps[0] as FakeMap;
    cleanup();
    expect(m.removed).toBe(true);
    answer?.(Response.json({ type: "FeatureCollection", features: [{}] }));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    countries = async () => Response.json({ error: "no" }, { status: 500 });
    draw();
    const again = seen.maps[1] as FakeMap;
    act(() => again.fire("load"));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(again.sources["countries"]?.setData).not.toHaveBeenCalled();
  });

  test("a theme switched with the map open makes it again in the new colors", async () => {
    const heard: (() => void)[] = [];
    const dropped: (() => void)[] = [];
    let dark = false;
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return dark;
      },
      addEventListener: (_: string, run: () => void) => heard.push(run),
      removeEventListener: (_: string, run: () => void) => dropped.push(run),
    }));
    const { view } = draw();
    const first = seen.maps[0] as FakeMap;
    expect(paper(first)).toBe(LIGHT.bg);
    // The site's own switch.
    document.documentElement.dataset["theme"] = "dark";
    await waitFor(() => expect(seen.maps).toHaveLength(2));
    expect(first.removed).toBe(true);
    expect(paper(seen.maps[1] as FakeMap)).toBe(DARK.bg);
    // With no switch set, the system's.
    delete document.documentElement.dataset["theme"];
    await waitFor(() => expect(seen.maps).toHaveLength(3));
    dark = true;
    act(() => heard.at(-1)?.());
    await waitFor(() => expect(seen.maps).toHaveLength(4));
    expect(paper(seen.maps[3] as FakeMap)).toBe(DARK.bg);
    view.unmount();
    expect(dropped.length).toBeGreaterThan(0);
  });

  test("a group asked for as the map goes is let go", async () => {
    const onCluster = vi.fn<(ids: readonly string[]) => void>();
    const view = render(
      createElement(PlaceMap, {
        pins: PINS,
        picked: new Set<string>(),
        path: [],
        onPick: vi.fn<(id: string) => void>(),
        onCluster,
      }),
    );
    const m = seen.maps[0] as FakeMap;
    act(() => m.fire("load"));
    seen.leaves = [{ properties: { id: "a" } }];
    const click = {
      features: [{ properties: { cluster_id: 1, point_count: 1 } }],
      lngLat: { lat: 0, lng: 0 },
    };
    await act(async () => m.fire("click clusters", click));
    expect(onCluster).toHaveBeenCalledTimes(1);
    // Asked again, and the map is gone before the answer.
    m.fire("click clusters", click);
    view.unmount();
    await new Promise((r) => setTimeout(r, 0));
    expect(onCluster).toHaveBeenCalledTimes(1);
  });

  test("with no WebGL, a line says so", () => {
    seen.noWebGl = true;
    draw();
    expect(screen.getByText(/The map can't be drawn here/)).toBeTruthy();
  });
});
