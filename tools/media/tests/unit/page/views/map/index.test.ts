// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map view in the window: count pins for places in the files, dashed or amber marks for places
// waiting in Changes, picking by a pin or a box, placing the picked by a click, a drag, or a
// picture dropped from the strip of those with no place. MapLibre stands in (jsdom has no WebGL).
import { act, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { changeOf } from "../../../../../src/page/places/model.ts";
import type { Store } from "../../../../../src/page/store/store.ts";
import { DRAG_TYPE, MOST_MARKS } from "../../../../../src/page/views/map/index.tsx";
import { forgetMaps, PLACED, placesRoutes, seen, shot } from "../../../../helpers/places.ts";
import { open, useWindow, view, win } from "../../../../helpers/window.ts";

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/places.ts")).fakeMapLibre());

useWindow();

const [a, b, phone] = PLACED.pictures as Picture[];

beforeEach(() => {
  placesRoutes(win.routes);
  forgetMaps();
});

afterEach(forgetMaps);

/** Opens the window on the map, loaded, with its outlines read. */
const openMap = async (): Promise<Store> => {
  const store = await open();
  view(4);
  // In StrictMode the first map is made and removed at once: the one left is the map.
  await waitFor(() => expect(seen.maps.filter((m) => !m.removed)).toHaveLength(1));
  act(() => map().fire("load"));
  await waitFor(() => expect(map().sources["countries"]?.setData).toHaveBeenCalled());
  return store;
};

/** The map: the last one made. */
const map = () => seen.maps.at(-1) as NonNullable<(typeof seen.maps)[number]>;

/** A click on the map at a spot. */
const click = (lat: number, lng: number) =>
  act(() =>
    map().fire("click", { point: { x: 10, y: 20 }, lngLat: { lat, lng }, originalEvent: {} }),
  );

/** The pins the map was given last. */
const pinIds = (): string[] =>
  (
    (map().sources["pins"] as { data: unknown }).data as {
      features: { properties: { id: string } }[];
    }
  ).features.map((f) => f.properties.id);

describe("the map view", { tags: ["smoke"] }, () => {
  test("draws pins for places in the files, tints the parts with pins, and fits them once", async () => {
    await openMap();
    expect(map().options).toMatchObject({ boxZoom: false });
    expect(map().layers.map((l) => l.id)).toEqual(["clusters", "counts", "points"]);
    expect(pinIds()).toEqual([a?.id, phone?.id]);
    expect(
      ((map().sources["visited"] as { data: unknown }).data as { features: unknown[] }).features,
    ).toHaveLength(1);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region", { name: "No place yet" }).textContent).toContain("b.jpg");
    expect(screen.getByText(/Pick pins to place them/)).toBeTruthy();
  });

  test("a pin picks, Cmd adds; a cluster zooms in", async () => {
    const store = await openMap();
    act(() =>
      map().fire("click points", {
        features: [{ properties: { id: a?.id } }],
        originalEvent: { metaKey: false, shiftKey: false, ctrlKey: false },
      }),
    );
    expect(store.get().selected).toEqual(new Set([a?.id]));
    act(() =>
      map().fire("click points", {
        features: [{ properties: { id: phone?.id } }],
        originalEvent: { metaKey: true, shiftKey: false, ctrlKey: false },
      }),
    );
    expect(store.get().selected).toEqual(new Set([a?.id, phone?.id]));
    act(() => map().fire("click points", { features: [], originalEvent: {} }));
    act(() =>
      map().fire("click clusters", {
        features: [{ geometry: { type: "Point", coordinates: [1, 2] } }],
      }),
    );
    expect(map().easeTo).toHaveBeenCalledWith({ center: [1, 2], zoom: 5 });
    act(() => map().fire("click clusters", { features: [{ geometry: { type: "Polygon" } }] }));
    expect(map().easeTo).toHaveBeenCalledTimes(1);
    // The picked ones show as their own marks, to drag.
    await waitFor(() => expect(document.querySelectorAll(".pin-mark.picked")).toHaveLength(2));
  });

  test("a click on the map offers the spot; a yes puts the picked there, named by its nearest town", async () => {
    const store = await openMap();
    // Nothing picked: a click does nothing.
    act(() => map().fire("click", { point: {}, lngLat: { lat: 1, lng: 2 }, originalEvent: {} }));
    act(() => store.select([b?.id as string]));
    seen.hits = [{}];
    act(() => map().fire("click", { point: {}, lngLat: { lat: 1, lng: 2 }, originalEvent: {} }));
    seen.hits = [];
    act(() =>
      map().fire("click", {
        point: {},
        lngLat: { lat: 1, lng: 2 },
        originalEvent: { shiftKey: true },
      }),
    );
    expect(store.get().changes).toEqual([]);
    expect(
      screen.getByText(/Click the map, or drag a picked pin, to put b\.jpg somewhere/),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Put here?" })).toBeNull();
    // A click only offers the spot: Cancel lets it go, and nothing is collected.
    click(-54.9, -68.1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Put here?" })).toBeNull();
    expect(store.get().changes).toEqual([]);
    click(-54.9, -68.1);
    const offer = screen.getByRole("dialog", { name: "Put here?" });
    expect(offer.style.left).toBe("10px");
    fireEvent.click(screen.getByRole("button", { name: "Put b.jpg here" }));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.900000", town: "Ushuaia" });
    expect(win.calls.find((c) => c.path === "/places/near")?.query).toEqual({
      lat: "-54.9",
      lon: "-68.1",
    });
    // Now waiting in Changes, its place shows as an amber mark, not a count pin.
    await waitFor(() => expect(document.querySelector(".pin-mark.changed.picked")).toBeTruthy());
    expect(pinIds()).toEqual([a?.id, phone?.id]);
  });

  test("an offer goes when the map moves, or other pictures are picked, and stays gone", async () => {
    const store = await openMap();
    act(() => store.select([b?.id as string]));
    click(-54.9, -68.1);
    expect(screen.getByRole("dialog", { name: "Put here?" })).toBeTruthy();
    act(() => map().fire("movestart"));
    expect(screen.queryByRole("dialog", { name: "Put here?" })).toBeNull();
    click(-54.9, -68.1);
    act(() => store.clear());
    act(() => store.select([b?.id as string]));
    expect(screen.queryByRole("dialog", { name: "Put here?" })).toBeNull();
  });

  test("with no network, says the street detail can't load", async () => {
    await openMap();
    act(() => map().fire("error", { sourceId: "countries", error: new Error("other") }));
    expect(screen.queryByText(/Street detail can't load/)).toBeNull();
    act(() => map().fire("error", { error: new Error("fonts/Noto Sans/0-255.pbf: failed") }));
    expect(screen.getByText(/Street detail can't load/)).toBeTruthy();
  });

  test("a failed look-up says why", async () => {
    win.routes["GET /places/near"] = () => [500, { error: "exiftool is gone" }];
    const store = await openMap();
    act(() => store.select([b?.id as string]));
    act(() => map().fire("click", { point: {}, lngLat: { lat: 1, lng: 2 }, originalEvent: {} }));
    fireEvent.click(screen.getByRole("button", { name: "Put b.jpg here" }));
    expect(await screen.findByText("exiftool is gone")).toBeTruthy();
  });

  test("dragging a picked pin puts every picked picture there", async () => {
    const store = await openMap();
    act(() => store.select([a?.id as string, phone?.id as string]));
    const marker = await waitFor(() => {
      const m = seen.markers.find((x) => !x.removed && x.options.draggable);
      if (!m) throw new Error("no draggable mark");
      return m;
    });
    act(() => marker.fire("dragend"));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.targets).toHaveLength(2);
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.750000", lon: "-68.250000" });
  });

  test("a mark picks as a pin does, and a suggested one says why", async () => {
    const store = await openMap();
    act(() =>
      store.addChange({
        ...changeOf("fill", "Place", [b as Picture], { lat: "-54.7", lon: "-68.2" }),
        source: "suggestion",
        reason: "Timeline",
      }),
    );
    const mark = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(".pin-mark.suggested");
      if (!m) throw new Error("no mark");
      return m;
    });
    expect(mark.title).toBe("b.jpg: suggested, Timeline");
    fireEvent.click(mark);
    expect(store.get().selected).toEqual(new Set([b?.id]));
    act(() =>
      store.addChange(
        changeOf("place", "Place", [phone as Picture], { lat: "-54.7", lon: "-68.2" }),
      ),
    );
    act(() => store.clear());
    await waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>(".pin-mark")].map((m) => m.title),
      ).toContain("p.jpg: changed, not saved"),
    );
    act(() => store.select([a?.id as string]));
    await waitFor(() =>
      expect(document.querySelector<HTMLElement>(".pin-mark.file.picked")?.title).toBe("a.jpg"),
    );
    expect(MOST_MARKS).toBe(300);
  });

  test("Shift and a drag picks the pins in a box; Cmd adds them", async () => {
    const store = await openMap();
    const box = document.querySelector(".map-box") as HTMLElement;
    // A plain drag pans the map, as MapLibre does.
    fireEvent.mouseDown(box, { clientX: 0, clientY: 0 });
    fireEvent.mouseMove(box, { clientX: 5, clientY: 5 });
    fireEvent.mouseUp(box);
    expect(map().dragPan.disable).not.toHaveBeenCalled();
    act(() => store.select([b?.id as string]));
    // The stand-in puts (lon, lat) at (lon + 180, 90 - lat): a and p around (111.7, 144.8).
    fireEvent.mouseDown(box, { clientX: 10, clientY: 10, shiftKey: true });
    fireEvent.mouseDown(box, { clientX: 10, clientY: 10, shiftKey: true, button: 2 });
    fireEvent.mouseMove(box, { clientX: 20, clientY: 20 });
    expect(document.querySelector(".map-drawn")).toBeTruthy();
    fireEvent.mouseUp(box);
    expect(map().dragPan.enable).toHaveBeenCalled();
    expect(store.get().selected).toEqual(new Set());
    act(() => store.select([b?.id as string]));
    fireEvent.mouseDown(box, { clientX: 112, clientY: 145, shiftKey: true });
    fireEvent.mouseMove(box, { clientX: 111, clientY: 144 });
    // Let go past the map, the box ends all the same.
    fireEvent.mouseUp(globalThis.window, { metaKey: true });
    expect(store.get().selected).toEqual(new Set([b?.id, a?.id, phone?.id]));
    expect(document.querySelector(".map-drawn")).toBeNull();
  });

  test("a picture dragged from the strip goes where it's dropped, with the picked", async () => {
    const store = await openMap();
    const strip = screen.getByRole("region", { name: "No place yet" });
    const tile = strip.querySelector("button") as HTMLButtonElement;
    fireEvent.click(tile);
    expect(store.get().selected).toEqual(new Set([b?.id]));
    const data = new Map<string, string>();
    const dataTransfer = {
      types: [] as string[],
      setData: (k: string, v: string) => {
        data.set(k, v);
        dataTransfer.types.push(k);
      },
      getData: (k: string) => data.get(k) ?? "",
      effectAllowed: "",
    };
    fireEvent.dragStart(tile, { dataTransfer });
    expect(JSON.parse(data.get(DRAG_TYPE) as string)).toEqual([b?.id]);
    const box = document.querySelector(".map-box") as HTMLElement;
    fireEvent.dragOver(box, { dataTransfer });
    fireEvent.dragOver(box, { dataTransfer: { types: ["text/plain"] } });
    // Something else dropped does nothing.
    fireEvent.drop(box, { dataTransfer: { getData: () => "" } });
    const dropped = createEvent.drop(box, { dataTransfer });
    Object.defineProperties(dropped, { clientX: { value: 111 }, clientY: { value: 145 } });
    fireEvent(box, dropped);
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-55.000000", lon: "-69.000000" });
    // Not picked, it goes alone.
    act(() => store.clear());
    fireEvent.dragStart(tile, { dataTransfer });
    expect(JSON.parse(data.get(DRAG_TYPE) as string)).toEqual([b?.id]);
  });

  test("a picture with no thumbnail still shows in the strip; none unplaced, no strip", async () => {
    const x = shot("x.pdf", undefined);
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...PLACED,
        pictures: [
          { ...x, stack: { ...(x.stack as NonNullable<Picture["stack"]>), files: [] } },
          a,
        ],
      },
    ];
    const store = await open(null);
    act(() => store.openAlbum("studio/albums/antarctica"));
    view(4);
    await waitFor(() => expect(document.querySelector(".map-strip .tile-none")).toBeTruthy());
    win.routes["GET /albums/media"] = () => [200, { ...PLACED, pictures: [a] }];
  });

  test("the outlines that can't be read leave the map as it is", async () => {
    win.routes["GET /places/countries"] = () => [500, { error: "gone" }];
    await open();
    view(4);
    await waitFor(() => expect(seen.maps.filter((m) => !m.removed)).toHaveLength(1));
    act(() => map().fire("load"));
    await waitFor(() => expect(map().sources["pins"]?.setData).toHaveBeenCalled());
    expect(map().sources["countries"]?.setData).not.toHaveBeenCalled();
  });

  test("leaving the map removes it", async () => {
    await openMap();
    view(1);
    expect(map().removed).toBe(true);
  });
});
