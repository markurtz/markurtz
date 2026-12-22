// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map view in the window: it draws the outlines and pins from the app and lays street detail
// on (or says it couldn't, with Retry); pins known, estimated or moved, each with a card on
// hover; selecting by a pin or a box; placing by dragging any pin, a click on the map, a picture
// dropped from the No place tray, or a search; and the location history for the dates in view
// or set by hand. MapLibre stands in (jsdom has no WebGL).
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { changeOf } from "../../../../../src/page/places/model.ts";
import type { Store } from "../../../../../src/page/store/store.ts";
import {
  CARD_LINGER_MS,
  cardSpot,
  DRAG_TYPE,
  FIT_PADDING,
  foundText,
} from "../../../../../src/page/views/map/index.tsx";
import { server, withChanges } from "../../../../helpers/changes.ts";
import { forgetMaps, PLACED, placesRoutes, seen, shot } from "../../../../helpers/places.ts";
import { open, useWindow, view, win } from "../../../../helpers/window.ts";

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/places.ts")).fakeMapLibre());

useWindow();

const [a, b, phone] = PLACED.pictures as Picture[];

beforeEach(() => {
  placesRoutes(win.routes);
  withChanges();
  forgetMaps();
});

afterEach(() => {
  forgetMaps();
  vi.useRealTimers();
});

/** The map: the last one made. */
const map = () => seen.maps.at(-1) as NonNullable<(typeof seen.maps)[number]>;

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

/** A click on the map itself at a spot. */
const click = (lat: number, lng: number, more: Record<string, unknown> = {}) =>
  act(() =>
    map().fire("click", { point: { x: 10, y: 20 }, lngLat: { lat, lng }, originalEvent: more }),
  );

/** A source's last data. */
const dataOf = (id: string) =>
  (map().sources[id] as { data: unknown }).data as {
    features: { properties: Record<string, unknown>; geometry: { coordinates: unknown } }[];
  };

/** The ids of the pins a source was given last. */
const idsOf = (source: string): unknown[] => dataOf(source).features.map((f) => f.properties["id"]);

/** A pin's layer event for a picture. */
const onPin = (id: string | undefined, more: Record<string, unknown> = {}) => ({
  features: [{ properties: { id } }],
  point: { x: 0, y: 0 },
  originalEvent: {
    button: 0,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    preventDefault: vi.fn<() => void>(),
  },
  preventDefault: vi.fn<() => void>(),
  ...more,
});

/** The card over the map. */
const card = () => document.querySelector<HTMLElement>(".map-card");

/** A path answer with some Timeline files left out. */
const answerWith = (unread: string[]) => (): [number, unknown] => [
  200,
  { timeline: true, points: [[1, 2, 3]], zones: [], skipped: 0, unread },
];

describe("the map view", { tags: ["smoke"] }, () => {
  test("draws the outlines and pins from the app, then lays street detail on, and fits once", async () => {
    await openMap();
    expect(seen.workerUrl).toMatch(/maplibre-gl-worker/);
    expect(map().options).toMatchObject({ boxZoom: false });
    expect([...map().images.keys()]).toContain("pin-estimated-picked");
    expect(idsOf("pins")).toEqual([a?.id, phone?.id]);
    expect(idsOf("chosen")).toEqual([]);
    expect(dataOf("visited").features).toHaveLength(1);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
    expect(map().fitBounds.mock.calls[0]?.[1]).toMatchObject({ padding: FIT_PADDING });
    // The street detail goes under the location history and the pins.
    expect(map().sources["streets"]).toBeTruthy();
    expect(map().layers.find((l) => l.id === "roads")?.before).toBe("track-line");
    // A missing image is added when the map asks; one it doesn't know is left.
    map().images.clear();
    act(() => map().fire("styleimagemissing", { id: "pin-known" }));
    act(() => map().fire("styleimagemissing", { id: "other" }));
    expect([...map().images.keys()]).toEqual(["pin-known"]);
    expect(screen.getByRole("region", { name: "No place" }).textContent).toContain("b.jpg");
    const legend = screen.getByRole("complementary", { name: "Legend" });
    expect(legend.textContent).toContain("Known placeEstimatedMoved, not saved");
    expect(legend.textContent).toContain("Drag a pin to move it.");
    // On a narrow map it folds to its Key button, which opens and closes it.
    const key = within(legend).getByRole("button", { name: "Key" });
    expect(key.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(key);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(legend.dataset["open"]).toBe("true");
  });

  test("without the street detail, says so and tries again on Retry", async () => {
    await openMap();
    act(() => map().fire("error", { sourceId: "countries", error: new Error("other") }));
    expect(screen.queryByText(/Street map didn't load/)).toBeNull();
    act(() => map().fire("error", {}));
    expect(screen.queryByText(/Street map didn't load/)).toBeNull();
    act(() => map().fire("error", { error: new Error("fonts/Noto Sans/0-255.pbf: failed") }));
    expect(screen.getByText(/Street map didn't load/)).toBeTruthy();
    act(() => map().fire("error", { sourceId: "streets" }));
    const streets = map().sources["streets"];
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.queryByText(/Street map didn't load/)).toBeNull();
    expect(map().sources["streets"]).not.toBe(streets);
    expect(map().layers.filter((l) => l.id === "roads")).toHaveLength(1);
    // The note can be put away; it stays away.
    act(() => map().fire("error", { sourceId: "streets" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide note" }));
    expect(screen.queryByText(/Street map didn't load/)).toBeNull();
  });

  test("with no WebGL, says the map can't be drawn here", async () => {
    seen.noWebGl = true;
    await open();
    view(4);
    expect(await screen.findByText("Can't draw the map")).toBeTruthy();
  });

  test("a pin, a picture on the path, or a selected pin selects; a cluster zooms in", async () => {
    const store = await openMap();
    act(() => map().fire("click points", onPin(a?.id, { originalEvent: { metaKey: false } })));
    expect(store.get().selected).toEqual(new Set([a?.id]));
    // Selected, it moves to its own source, never merged into a count.
    await waitFor(() => expect(idsOf("chosen")).toEqual([a?.id]));
    expect(dataOf("chosen").features[0]?.properties["image"]).toBe("pin-known-picked");
    act(() => map().fire("click on-track", onPin(phone?.id, { originalEvent: { metaKey: true } })));
    expect(store.get().selected).toEqual(new Set([a?.id, phone?.id]));
    act(() => map().fire("click chosen", { features: [], originalEvent: {} }));
    expect(store.get().selected).toEqual(new Set([a?.id, phone?.id]));
    act(() =>
      map().fire("click clusters", {
        features: [{ geometry: { type: "Point", coordinates: [1, 2] } }],
      }),
    );
    expect(map().easeTo).toHaveBeenCalledWith({ center: [1, 2], zoom: 5 });
    act(() => map().fire("click clusters", { features: [{ geometry: { type: "Polygon" } }] }));
    expect(map().easeTo).toHaveBeenCalledTimes(1);
  });

  test("a click on the map offers the spot to the selection; a yes places them there", async () => {
    const store = await openMap();
    // Nothing selected: a click offers nothing.
    click(1, 2);
    expect(card()).toBeNull();
    act(() => store.select([b?.id as string]));
    // A click on something, or with Shift, offers nothing.
    seen.hits = [{}];
    click(1, 2);
    seen.hits = [];
    click(1, 2, { shiftKey: true });
    expect(card()).toBeNull();
    click(-54.9, -68.1);
    const offer = screen.getByRole("dialog", { name: "Place here?" });
    // The ring marks the spot; the card is placed beside it, inside the map (here no size).
    expect((document.querySelector(".map-spot") as HTMLElement).style.left).toBe("10px");
    expect(offer.style.left).toBe("8px");
    fireEvent.click(within(offer).getByRole("button", { name: "Cancel" }));
    expect(card()).toBeNull();
    expect(store.get().changes).toEqual([]);
    click(-54.9, -68.1);
    fireEvent.click(screen.getByRole("button", { name: "Place b.jpg here" }));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.900000", town: "Ushuaia" });
    expect(win.calls.find((c) => c.path === "/places/near")?.query).toEqual({
      lat: "-54.9",
      lon: "-68.1",
    });
    expect(await screen.findByText(/added to unsaved edits/)).toBeTruthy();
    // Now an unsaved edit, it is a moved pin.
    await waitFor(() => expect(idsOf("chosen")).toEqual([b?.id]));
    expect(dataOf("chosen").features[0]?.properties["kind"]).toBe("moved");
  });

  test("an offer goes when the map moves, or the selection changes, and stays gone", async () => {
    const store = await openMap();
    act(() => store.select([b?.id as string]));
    click(-54.9, -68.1);
    expect(card()).toBeTruthy();
    act(() => map().fire("movestart"));
    expect(card()).toBeNull();
    click(-54.9, -68.1);
    act(() => store.clear());
    act(() => store.select([b?.id as string]));
    expect(card()).toBeNull();
  });

  test("a failed look-up says why", async () => {
    win.routes["GET /places/near"] = () => [500, { error: "exiftool is gone" }];
    const store = await openMap();
    act(() => store.select([b?.id as string]));
    click(1, 2);
    fireEvent.click(screen.getByRole("button", { name: "Place b.jpg here" }));
    expect(await screen.findByText("exiftool is gone")).toBeTruthy();
  });

  test("any pin drags to a new place; a selected one takes the whole selection", async () => {
    const store = await openMap();
    const canvas = map().getCanvas();
    // Shift, another button, or no pin: the map's own.
    const shifted = onPin(a?.id, { originalEvent: { button: 0, shiftKey: true } });
    act(() => map().fire("mousedown points", shifted));
    act(() => map().fire("mousedown points", onPin(a?.id, { originalEvent: { button: 2 } })));
    act(() => map().fire("mousedown points", onPin(undefined)));
    expect(shifted.preventDefault).not.toHaveBeenCalled();
    // A press that hardly moves is a click, not a drag.
    act(() => map().fire("mousedown points", onPin(a?.id)));
    act(() => map().fire("mousemove", { point: { x: 1, y: 1 }, lngLat: { lat: 0, lng: 0 } }));
    act(() => map().fire("mouseup", { point: { x: 1, y: 1 }, lngLat: { lat: 0, lng: 0 } }));
    expect(store.get().changes).toEqual([]);
    // A real drag: a ghost follows, and the picture goes where it is let go.
    const press = onPin(a?.id);
    act(() => map().fire("mousedown points", press));
    expect(press.preventDefault).toHaveBeenCalled();
    expect(press.originalEvent.preventDefault).toHaveBeenCalled();
    act(() => map().fire("mousemove", { point: { x: 30, y: 0 }, lngLat: { lat: -54, lng: -67 } }));
    act(() => map().fire("mousemove", { point: { x: 40, y: 0 }, lngLat: { lat: -54, lng: -67 } }));
    expect(canvas.style.cursor).toBe("grabbing");
    expect(map().sources["dragging"]?.data).toMatchObject({
      properties: { image: "pin-known-picked" },
      geometry: { coordinates: [-67, -54] },
    });
    act(() => map().fire("mouseup", { point: { x: 40, y: 0 }, lngLat: { lat: -54, lng: -67 } }));
    expect(map().sources["dragging"]?.data).toEqual({ type: "FeatureCollection", features: [] });
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.targets).toHaveLength(1);
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.000000", lon: "-67.000000" });
    // Selected with others, they all go.
    act(() => store.select([a?.id as string, phone?.id as string, b?.id as string]));
    act(() => map().fire("mousedown chosen", onPin(phone?.id)));
    act(() => map().fire("mousemove", { point: { x: 30, y: 0 }, lngLat: { lat: -53, lng: -66 } }));
    act(() => map().fire("mouseup", { point: { x: 30, y: 0 }, lngLat: { lat: -53, lng: -66 } }));
    await waitFor(() => expect(store.get().changes.some((c) => c.targets.length === 3)).toBe(true));
    // A pin whose picture has left the view by the time it lands is let go.
    act(() => map().fire("mousedown points", onPin("gone")));
    act(() => map().fire("mousemove", { point: { x: 30, y: 0 }, lngLat: { lat: 1, lng: 1 } }));
    act(() => map().fire("mouseup", { point: { x: 30, y: 0 }, lngLat: { lat: 1, lng: 1 } }));
    expect(store.get().changes).toHaveLength(2);
    // Let go off the map, the pin stays put, and the next release over the map moves nothing.
    const off = { point: { x: 30, y: 0 }, lngLat: { lat: 2, lng: 2 } };
    act(() => map().fire("mousedown points", onPin(a?.id)));
    act(() => map().fire("mousemove", off));
    act(() => void globalThis.dispatchEvent(new MouseEvent("mouseup")));
    expect(map().sources["dragging"]?.data).toEqual({ type: "FeatureCollection", features: [] });
    act(() => map().fire("mousemove", off));
    act(() => map().fire("mouseup", off));
    // Esc takes a pin back too, and leaves the selection alone; other keys don't.
    act(() => map().fire("mousedown points", onPin(a?.id)));
    act(() => map().fire("mousemove", off));
    fireEvent.keyDown(document, { key: "a" });
    expect(map().sources["dragging"]?.data).toMatchObject({ type: "Feature" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(store.get().selected.size).toBe(3);
    act(() => map().fire("mouseup", off));
    expect(store.get().changes).toHaveLength(2);
  });

  test("a pin's card on hover: the picture, how its place is known, and where", async () => {
    await openMap();
    const canvas = map().getCanvas();
    act(() => map().fire("mouseenter points", onPin(a?.id)));
    expect(canvas.style.cursor).toBe("grab");
    expect(card()?.textContent).toContain("a.jpg");
    expect(card()?.textContent).toContain("Known place · Ushuaia");
    // Leaving the pin for the card keeps it; leaving the card closes it.
    vi.useFakeTimers();
    act(() => map().fire("mouseleave points"));
    expect(canvas.style.cursor).toBe("");
    fireEvent.mouseEnter(card() as HTMLElement);
    act(() => vi.advanceTimersByTime(CARD_LINGER_MS + 1));
    expect(card()).toBeTruthy();
    fireEvent.mouseLeave(card() as HTMLElement);
    expect(card()).toBeNull();
    // Leaving the pin and not reaching the card closes it after a moment.
    act(() => map().fire("mouseenter points", onPin(a?.id)));
    act(() => map().fire("mouseleave points"));
    expect(card()).toBeTruthy();
    act(() => vi.advanceTimersByTime(CARD_LINGER_MS + 1));
    expect(card()).toBeNull();
    // A pin the map no longer has, or none, opens nothing.
    act(() => map().fire("mouseenter points", onPin("gone")));
    act(() => map().fire("mouseenter points", onPin(undefined)));
    expect(card()).toBeNull();
    vi.useRealTimers();
  });

  test("pins on one spot offer to select them all; Esc closes a card and keeps the selection", async () => {
    const store = await openMap();
    const at = { point: { x: 30, y: 0 }, lngLat: { lat: -50, lng: -60 } };
    for (const id of [a?.id, b?.id]) {
      act(() => map().fire("mousedown points", onPin(id)));
      act(() => map().fire("mousemove", at));
      act(() => map().fire("mouseup", at));
    }
    await waitFor(() => expect(store.get().changes).toHaveLength(2));
    act(() => map().fire("mouseenter points", onPin(a?.id)));
    expect(card()?.textContent).toContain("2 pictures here.");
    fireEvent.click(within(card() as HTMLElement).getByRole("button", { name: "Select all 2" }));
    expect([...store.get().selected].toSorted()).toEqual([a?.id, b?.id].toSorted());
    expect(card()).toBeNull();
    click(1, 2);
    expect(card()).toBeTruthy();
    fireEvent.keyDown(document, { key: "a" });
    expect(card()).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(card()).toBeNull();
    expect(store.get().selected.size).toBe(2);
  });

  test("a pin's card goes once its picture leaves the view; a spot's stays as the pointer leaves", async () => {
    const store = await openMap();
    act(() => map().fire("mouseenter points", onPin(a?.id)));
    expect(card()).toBeTruthy();
    act(() => store.setFilter({ words: "b.jpg" }));
    await waitFor(() => expect(card()).toBeNull());
    act(() => store.setFilter({ words: "" }));
    act(() => store.select([b?.id as string]));
    click(1, 2);
    fireEvent.mouseLeave(card() as HTMLElement);
    expect(card()).toBeTruthy();
    // A pin's mouse leaving lets only a pin's card go.
    vi.useFakeTimers();
    act(() => map().fire("mouseleave points"));
    act(() => vi.advanceTimersByTime(CARD_LINGER_MS + 1));
    expect(card()).toBeTruthy();
  });

  test("an estimate says why, and Accept makes it a move; a move by hand can be undone", async () => {
    const store = await openMap();
    const suggestion = {
      ...changeOf("fill", "Place", [b as Picture], { lat: "-54.7", lon: "-68.2" }),
      source: "suggestion" as const,
      reason: "Timeline",
    };
    act(() => store.addChange(suggestion));
    await waitFor(() => expect(idsOf("pins")).toContain(b?.id));
    act(() => map().fire("mouseenter points", onPin(b?.id)));
    expect(card()?.textContent).toContain("Estimated");
    expect(card()?.textContent).toContain("From Timeline");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(server.kept.verdicts).toEqual({ [suggestion.id]: "accepted" }));
    expect(card()).toBeNull();
    await waitFor(() =>
      expect(
        dataOf("pins").features.find((f) => f.properties["id"] === b?.id)?.properties["kind"],
      ).toBe("moved"),
    );
    // Accepted, it waits to be saved: no Undo here.
    act(() => map().fire("mouseenter points", onPin(b?.id)));
    expect(card()?.textContent).toContain("Moved, not saved");
    expect(screen.queryByRole("button", { name: "Undo move" })).toBeNull();
    act(() =>
      store.addChange(changeOf("place", "Place", [phone as Picture], { lat: "-54", lon: "-68" })),
    );
    act(() => map().fire("mouseenter points", onPin(phone?.id)));
    fireEvent.click(screen.getByRole("button", { name: "Undo move" }));
    await waitFor(() => expect(store.get().changes.map((c) => c.id)).toEqual([suggestion.id]));
    expect(card()).toBeNull();
  });

  test("Shift and a drag selects the pins in a box; Cmd adds them", async () => {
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

  test("a picture dragged from the tray goes where it's dropped, with the selected", async () => {
    const store = await openMap();
    const tray = screen.getByRole("region", { name: "No place" });
    const tile = tray.querySelector("button") as HTMLButtonElement;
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
    // Not selected, it goes alone; selected, with the others selected.
    act(() => store.select([phone?.id as string]));
    fireEvent.dragStart(tile, { dataTransfer });
    expect(JSON.parse(data.get(DRAG_TYPE) as string)).toEqual([b?.id]);
    act(() => store.select([b?.id as string]));
    const box = document.querySelector(".map-box") as HTMLElement;
    fireEvent.dragOver(box, { dataTransfer });
    fireEvent.dragOver(box, { dataTransfer: { types: ["text/plain"] } });
    // Something else dropped does nothing; nor do pictures no longer in the album.
    fireEvent.drop(box, { dataTransfer: { getData: () => "" } });
    fireEvent.drop(box, { dataTransfer: { getData: () => '["gone"]' } });
    const dropped = createEvent.drop(box, { dataTransfer });
    Object.defineProperties(dropped, { clientX: { value: 111 }, clientY: { value: 145 } });
    fireEvent(box, dropped);
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-55.000000", lon: "-69.000000" });
  });

  test("a picture with no preview still shows in the tray; none unplaced, no tray", async () => {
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
    await waitFor(() => expect(document.querySelector(".map-tray .tile-none")).toBeTruthy());
    win.routes["GET /albums/media"] = () => [200, { ...PLACED, pictures: [a] }];
  });

  test("the search finds a town or a point, goes there, and offers it", async () => {
    const store = await openMap();
    const box = screen.getByRole("searchbox", { name: "Find a place" });
    // Nothing typed, nothing asked.
    fireEvent.submit(box);
    expect(win.calls.some((c) => c.path === "/places/town")).toBe(false);
    fireEvent.change(box, { target: { value: "Ushuaia" } });
    fireEvent.submit(box);
    await waitFor(() =>
      expect(map().jumpTo).toHaveBeenCalledWith({ center: [-68.3, -54.8], zoom: 11 }),
    );
    act(() => map().fire("moveend"));
    expect(card()?.textContent).toContain("Ushuaia, Argentina");
    expect(card()?.textContent).toContain("Select pictures to place them here.");
    // With pictures selected, the spot is theirs to take.
    act(() => store.select([b?.id as string]));
    fireEvent.submit(box);
    await waitFor(() => expect(map().jumpTo).toHaveBeenCalledTimes(2));
    act(() => map().fire("moveend"));
    fireEvent.click(screen.getByRole("button", { name: "Place b.jpg here" }));
    expect(store.get().changes[0]?.set).toMatchObject({ town: "Ushuaia", lat: "-54.800000" });
    // A pasted point is named by its numbers, near its town.
    fireEvent.change(box, { target: { value: "-54.9, -68.1" } });
    fireEvent.submit(box);
    await waitFor(() => expect(map().jumpTo).toHaveBeenCalledTimes(3));
    act(() => map().fire("moveend"));
    expect(card()?.textContent).toContain("-54.9000, -68.1000 · near Ushuaia, Argentina");
    expect(foundText({ lat: 1, lon: 2, point: true })).toBe("1.0000, 2.0000");
    // Nothing by that name, or no answer.
    fireEvent.change(box, { target: { value: "Atlantis" } });
    fireEvent.submit(box);
    expect(await screen.findByText(/Nothing found/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "Atlantis!" } });
    expect(screen.queryByText(/Nothing found/)).toBeNull();
    win.routes["GET /places/town"] = () => [500, { error: "no gazetteer" }];
    fireEvent.submit(box);
    expect(await screen.findByText("no gazetteer")).toBeTruthy();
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

/** The path's asks with a span. */
const asked = () =>
  win.calls.filter((c) => c.path === "/places/path" && c.query["from"] !== undefined);

describe("the location history on the map", { tags: ["smoke"] }, () => {
  test("draws the path for the album's dates, with each picture where the path was then", async () => {
    await openMap();
    expect(screen.queryByRole("button", { name: /Album ·/ })).toBeNull();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    await waitFor(() => expect(asked()).toHaveLength(1));
    expect(asked()[0]?.query).toEqual({
      from: String(Date.UTC(2024, 11, 24) - 14 * 3_600_000),
      to: String(Date.UTC(2024, 11, 25) + 14 * 3_600_000),
    });
    await waitFor(() => expect(dataOf("track-points").features).toHaveLength(2));
    expect(dataOf("track").features).toHaveLength(1);
    // The path runs 11:00 to 13:00 UTC: a (10:00 at -03:00), p (08:31 at -03:00) and the cloud's
    // (12:00, no zone, read as UTC) fall on it; b (10:30 at -03:00) is past its end, n untimed.
    expect(idsOf("on-track")).toEqual([a?.id, phone?.id, PLACED.pictures[4]?.id]);
    expect(screen.getByRole("button", { name: "Album · Dec 24, 2024" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Legend" }).textContent).toContain(
      "Picture on the path",
    );
    fireEvent.click(screen.getByRole("switch", { name: "Location history" }));
    await waitFor(() => expect(dataOf("track").features).toEqual([]));
  });

  test("follows the selection, else the filtered pictures; or dates set by hand", async () => {
    const store = await openMap();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    act(() => store.select([a?.id as string]));
    expect(await screen.findByRole("button", { name: "Selection · Dec 24, 2024" })).toBeTruthy();
    act(() => store.clear());
    act(() => store.setFilter({ words: "a.jpg" }));
    const dates = await screen.findByRole("button", { name: "Filtered pictures · Dec 24, 2024" });
    fireEvent.click(dates);
    const pop = screen.getByRole("dialog", { name: "Location history dates" });
    expect(pop.textContent).toContain("Now: Filtered pictures, Dec 24, 2024.");
    await waitFor(() => expect(within(pop).getByRole("status").textContent).toBe("2 points"));
    const [from, to] = within(pop).getAllByDisplayValue("2024-12-24") as HTMLInputElement[];
    expect(from?.disabled).toBe(true);
    fireEvent.click(within(pop).getByRole("radio", { name: /Custom dates/ }));
    expect(from?.disabled).toBe(false);
    fireEvent.change(to as HTMLInputElement, { target: { value: "2024-12-26" } });
    expect(
      screen.getByRole("button", { name: "Custom dates · Dec 24 to Dec 26, 2024" }),
    ).toBeTruthy();
    // A start past the end moves the end with it; a cleared box changes nothing.
    fireEvent.change(from as HTMLInputElement, { target: { value: "2024-12-28" } });
    expect(screen.getByRole("button", { name: "Custom dates · Dec 28, 2024" })).toBeTruthy();
    fireEvent.change(to as HTMLInputElement, { target: { value: "2024-12-27" } });
    expect(screen.getByRole("button", { name: "Custom dates · Dec 27, 2024" })).toBeTruthy();
    fireEvent.change(to as HTMLInputElement, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Custom dates · Dec 27, 2024" })).toBeTruthy();
    await waitFor(() =>
      expect(asked().at(-1)?.query["from"]).toBe(String(Date.UTC(2024, 11, 27) - 14 * 3_600_000)),
    );
    fireEvent.click(within(pop).getByRole("radio", { name: /Follow the pictures/ }));
    expect(screen.getByRole("button", { name: "Filtered pictures · Dec 24, 2024" })).toBeTruthy();
  });

  test("custom dates start from today when the pictures have no times; no points, says so", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      { ...PLACED, pictures: [shot("n.jpg", undefined)] },
    ];
    win.routes["GET /places/path"] = ({ query }) => [
      200,
      { timeline: true, points: [], zones: [], skipped: query["from"] ? 0 : 0 },
    ];
    const store = await open(null);
    act(() => store.openAlbum("studio/albums/antarctica"));
    view(4);
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    fireEvent.click(screen.getByRole("button", { name: "Album" }));
    const pop = screen.getByRole("dialog", { name: "Location history dates" });
    expect(within(pop).getByRole("status").textContent).toBe(
      "No capture times here. Set dates by hand.",
    );
    vi.setSystemTime(new Date("2025-03-04T12:00:00Z"));
    fireEvent.click(within(pop).getByRole("radio", { name: /Custom dates/ }));
    vi.useRealTimers();
    expect(screen.getByRole("button", { name: "Custom dates · Mar 4, 2025" })).toBeTruthy();
    await waitFor(() =>
      expect(within(pop).getByRole("status").textContent).toBe(
        "No location history for these dates.",
      ),
    );
  });

  test("a long span's path says how many points it passed over; a failed read says why", async () => {
    win.routes["GET /places/path"] = ({ query }) =>
      query["from"]
        ? [200, { timeline: true, points: [[1, 2, 3]], zones: [], skipped: 1204, unread: [] }]
        : [200, { timeline: true, points: [], zones: [], skipped: 0 }];
    await openMap();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    fireEvent.click(screen.getByRole("button", { name: "Album · Dec 24, 2024" }));
    const pop = screen.getByRole("dialog", { name: "Location history dates" });
    await waitFor(() =>
      expect(within(pop).getByRole("status").textContent).toBe(
        "1 of 1,205 points shown, for speed",
      ),
    );
    win.routes["GET /places/path"] = () => [400, { error: "the file is gone" }];
    fireEvent.click(within(pop).getByRole("radio", { name: /Custom dates/ }));
    const [from] = within(pop).getAllByDisplayValue("2024-12-24") as HTMLInputElement[];
    fireEvent.change(from as HTMLInputElement, { target: { value: "2024-12-20" } });
    await waitFor(() =>
      expect(within(pop).getByRole("status").textContent).toBe(
        "Can't read location history: the file is gone",
      ),
    );
    expect(screen.getByText("Can't read location history.")).toBeTruthy();
  });

  test("a Timeline file that didn't read is left out and named; the others still draw", async () => {
    win.routes["GET /places/path"] = answerWith(["old.json has no timed points"]);
    await openMap();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    expect(
      await screen.findByText("Can't read 1 location history file; its days are missing."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Album · Dec 24, 2024" }));
    const pop = screen.getByRole("dialog", { name: "Location history dates" });
    expect(within(pop).getByRole("status").textContent).toBe(
      "1 point · Left out: old.json has no timed points",
    );
    win.routes["GET /places/path"] = answerWith(["a has no timed points", "b is neither"]);
    fireEvent.click(within(pop).getByRole("radio", { name: /Custom dates/ }));
    const [from] = within(pop).getAllByDisplayValue("2024-12-24") as HTMLInputElement[];
    fireEvent.change(from as HTMLInputElement, { target: { value: "2024-12-20" } });
    expect(
      await screen.findByText("Can't read 2 location history files; their days are missing."),
    ).toBeTruthy();
  });

  test("a point of the path gives its time, and places the selected pictures there", async () => {
    const store = await openMap();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    await waitFor(() => expect(dataOf("track-points").features).toHaveLength(2));
    const point = {
      features: [
        {
          properties: { at: Date.UTC(2024, 11, 24, 11) },
          geometry: { type: "Point", coordinates: [-68.3, -54.8] },
        },
      ],
    };
    act(() => map().fire("click track-points", { features: [] }));
    act(() =>
      map().fire("click track-points", {
        features: [{ properties: { at: "x" }, geometry: { type: "Point" } }],
      }),
    );
    expect(card()).toBeNull();
    act(() => map().fire("click track-points", point));
    expect(card()?.textContent).toContain("Tue, Dec 24, 2024, 8:00 AM UTC−03:00");
    expect(card()?.textContent).toContain("Select pictures to place them here.");
    act(() => store.select([b?.id as string]));
    act(() => map().fire("click track-points", point));
    fireEvent.click(screen.getByRole("button", { name: "Place b.jpg here" }));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.800000", lon: "-68.300000" });
    expect(card()).toBeNull();
  });

  test("a point's card stays while the path is asked for again", async () => {
    await openMap();
    fireEvent.click(await screen.findByRole("switch", { name: "Location history" }));
    await waitFor(() => expect(dataOf("track-points").features).toHaveLength(2));
    act(() =>
      map().fire("click track-points", {
        features: [
          {
            properties: { at: Date.UTC(2024, 11, 24, 11) },
            geometry: { type: "Point", coordinates: [-68.3, -54.8] },
          },
        ],
      }),
    );
    expect(card()?.textContent).toContain("UTC−03:00");
    // The path asked for other dates has no answer: the card's time reads as UTC, with no crash.
    win.routes["GET /places/path"] = () => [400, { error: "not yet" }];
    fireEvent.click(screen.getByRole("button", { name: "Album · Dec 24, 2024" }));
    const pop = screen.getByRole("dialog", { name: "Location history dates" });
    fireEvent.click(within(pop).getByRole("radio", { name: /Custom dates/ }));
    const [, to] = within(pop).getAllByDisplayValue("2024-12-24") as HTMLInputElement[];
    fireEvent.change(to as HTMLInputElement, { target: { value: "2024-12-26" } });
    await waitFor(() => expect(card()?.textContent).toContain("Tue, Dec 24, 2024, 11:00 AM UTC"));
  });

  test("with no Timeline file, offers to add one in Settings", async () => {
    win.routes["GET /places/path"] = () => [
      200,
      { timeline: false, points: [], zones: [], skipped: 0 },
    ];
    await openMap();
    const add = await screen.findByRole("button", { name: "Add location history" });
    // The top bar opens Settings at Location history.
    fireEvent.click(add);
    const panel = await screen.findByRole("dialog", { name: "Settings" });
    expect(within(panel).getByRole("heading", { name: "Location history" })).toBeTruthy();
    expect(screen.queryByText(/Add your Timeline file in Settings/)).toBeNull();
  });
});

describe("where a card goes", { tags: ["sanity"] }, () => {
  const size = { width: 200, height: 100 };
  const box = { width: 1000, height: 600 };
  test("centered above its point", () => {
    expect(cardSpot({ x: 500, y: 300 }, size, box)).toEqual({ left: 400, top: 186 });
  });
  test("kept inside the map at its sides, and below the point near the top", () => {
    expect(cardSpot({ x: 20, y: 50 }, size, box)).toEqual({ left: 8, top: 64 });
    expect(cardSpot({ x: 990, y: 300 }, size, box)).toEqual({ left: 792, top: 186 });
    // A map narrower than the card keeps its left edge in.
    expect(cardSpot({ x: 50, y: 300 }, size, { width: 100, height: 600 }).left).toBe(8);
  });
});
