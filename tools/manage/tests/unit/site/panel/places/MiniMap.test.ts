// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The mini map over a stand-in MapLibre: its pin, a click and a drag moving it, zoom, and the
// words it shows with no WebGL.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MiniMap } from "../../../../../src/site/panel/places/MiniMap.tsx";
import { forgetMaps, seen } from "../../../../helpers/maps.ts";

const NEAR_ZOOM = 9;

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/maps.ts")).fakeMapLibre());

beforeEach(() => {
  forgetMaps();
  vi.stubGlobal("fetch", async () => Response.json({ type: "FeatureCollection", features: [] }));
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = (lat: number, lng: number) => ({
  lngLat: { lat, lng },
  preventDefault: vi.fn<() => void>(),
});

describe("the mini map", { tags: ["smoke"] }, () => {
  test("opens near its point and moves the pin on a click or a drag", async () => {
    const onPoint = vi.fn<(p: { lat: number; lon: number }) => void>();
    const drawn = render(createElement(MiniMap, { point: { lat: -54.8, lon: -68.3 }, onPoint }));
    const map = seen.maps[0];
    expect(map?.options).toMatchObject({ center: [-68.3, -54.8], zoom: NEAR_ZOOM });
    await act(async () => map?.fire("load"));
    expect(JSON.stringify(map?.sources["chosen"]?.data)).toContain("-68.3");
    // The street detail is there to place a pin exactly, under the history and the pins.
    expect(map?.sources["streets"]).toBeDefined();
    expect(map?.layers.find((l) => l.id === "roads")?.before).toBe("track-line");
    act(() => map?.fire("click", at(-54.1234567, -68.7654321)));
    expect(onPoint).toHaveBeenLastCalledWith({ lat: -54.123457, lon: -68.765432 });
    // The point it chose itself comes back as its point: the pin moves, the map holds still.
    const eased = map?.easeTo.mock.calls.length;
    drawn.rerender(
      createElement(MiniMap, { point: { lat: -54.123457, lon: -68.765432 }, onPoint }),
    );
    expect(JSON.stringify(map?.sources["chosen"]?.data)).toContain("-68.765432");
    expect(map?.easeTo.mock.calls.length).toBe(eased);
    // A drag: the map holds still, the pin follows, and where it is let go is the point.
    act(() => map?.fire("mouseup", at(1, 1)));
    expect(onPoint).toHaveBeenCalledTimes(1);
    act(() => map?.fire("mousemove", at(1, 1)));
    act(() => map?.fire("mousedown chosen", at(-54.8, -68.3)));
    expect(map?.dragPan.disable).toHaveBeenCalled();
    act(() => map?.fire("mousemove", at(-54.9, -68.4)));
    act(() => map?.fire("mouseup", at(-54.9, -68.4)));
    expect(map?.dragPan.enable).toHaveBeenCalled();
    expect(onPoint).toHaveBeenLastCalledWith({ lat: -54.9, lon: -68.4 });
    // The click that follows the let go is the drag's end: the point is said once.
    act(() => map?.fire("click", at(-54.9001, -68.4001)));
    expect(onPoint).toHaveBeenCalledTimes(2);
    // A press on the pin and a let go with no move leaves it where it is, click and all.
    act(() => map?.fire("mousedown chosen", at(-54.9, -68.4)));
    act(() => map?.fire("mouseup", at(-54.9, -68.4)));
    act(() => map?.fire("click", at(-54.9, -68.4)));
    expect(onPoint).toHaveBeenCalledTimes(2);
    // The next click is a click again.
    act(() => map?.fire("click", at(-54.5, -68.5)));
    expect(onPoint).toHaveBeenLastCalledWith({ lat: -54.5, lon: -68.5 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(map?.easeTo).toHaveBeenCalledWith({ zoom: 4 });
    drawn.rerender(
      createElement(MiniMap, {
        point: { lat: 10, lon: 20 },
        onPoint,
        pins: [{ id: "b", lat: 1, lon: 2, kind: "known" }],
      }),
    );
    expect(map?.easeTo).toHaveBeenLastCalledWith({ center: [20, 10], zoom: 4, duration: 0 });
    expect(JSON.stringify(map?.sources["pins"]?.data)).toContain('"b"');
    drawn.unmount();
    expect(map?.removed).toBe(true);
  });

  test("a pin let go off the map stays where it was last dragged, and the map is let go", async () => {
    const onPoint = vi.fn<(p: { lat: number; lon: number }) => void>();
    render(createElement(MiniMap, { point: { lat: -54.8, lon: -68.3 }, onPoint }));
    const map = seen.maps[0];
    await act(async () => map?.fire("load"));
    act(() => map?.fire("mousedown chosen", at(-54.8, -68.3)));
    act(() => map?.fire("mousemove", at(-54.9, -68.4)));
    // The button comes up outside the map: the window hears it, the map doesn't.
    act(() => {
      window.dispatchEvent(new MouseEvent("mouseup"));
    });
    expect(map?.dragPan.enable).toHaveBeenCalledTimes(1);
    expect(onPoint).toHaveBeenLastCalledWith({ lat: -54.9, lon: -68.4 });
    // The pin no longer follows the mouse.
    const data = JSON.stringify(map?.sources["chosen"]?.data);
    act(() => map?.fire("mousemove", at(1, 1)));
    expect(JSON.stringify(map?.sources["chosen"]?.data)).toBe(data);
    // A press and a let go with no move between changes nothing.
    act(() => map?.fire("mousedown chosen", at(-54.9, -68.4)));
    act(() => {
      window.dispatchEvent(new MouseEvent("mouseup"));
    });
    expect(onPoint).toHaveBeenCalledTimes(1);
  });

  test("the country outlines are set whether they or the map's style come first", async () => {
    const outlines = { type: "FeatureCollection", features: [{ id: "AR" }] };
    vi.stubGlobal("fetch", async () => Response.json(outlines));
    render(createElement(MiniMap, { point: { lat: -54.8, lon: -68.3 } }));
    const map = seen.maps[0];
    // The outlines answer before the style has loaded: nowhere to put them yet.
    await act(async () => {
      await new Promise((r) => {
        setTimeout(r, 10);
      });
    });
    expect(map?.sources["countries"]?.setData).not.toHaveBeenCalled();
    await act(async () => map?.fire("load"));
    expect(map?.sources["countries"]?.setData).toHaveBeenCalledWith(outlines);
  });

  test("with no point, the world; only showing, no pin moves", async () => {
    render(createElement(MiniMap, {}));
    const map = seen.maps[0];
    expect(map?.options).toMatchObject({ center: [0, 0] });
    await act(async () => map?.fire("load"));
    act(() => map?.fire("mousedown chosen", at(0, 0)));
    expect(map?.dragPan.disable).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Map of the place" }).className).toBe("pl-mini");
  });

  test("with no outlines to read, it draws on", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    render(createElement(MiniMap, {}));
    const map = seen.maps[0];
    await act(async () => map?.fire("load"));
    expect(screen.getByRole("region", { name: "Map of the place" })).toBeTruthy();
  });

  test("says so when it can't be drawn", () => {
    seen.noWebGl = true;
    render(createElement(MiniMap, { onPoint: vi.fn<(p: { lat: number; lon: number }) => void>() }));
    expect(screen.getByText("The map can't be drawn here.")).toBeTruthy();
  });
});
