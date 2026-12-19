// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map: the pictures shown, at their places, on a map drawn like the site's Studio map. Count
 * pins merge until zoomed; a click picks (Shift a range, Cmd to add), Shift and a drag picks every
 * pin in a box. Places waiting in Changes show dashed (suggested, with why) or amber (by hand).
 * The pictures picked can be dragged to a new place, or put where the map is clicked; pictures
 * with no place wait in a strip under the map, to drag onto it. A box above finds a town or a
 * point. Every place goes into Changes for the one review.
 *
 * @module
 */

import "maplibre-gl/dist/maplibre-gl.css";
import {
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibre,
  type MapMouseEvent,
  Marker,
} from "maplibre-gl";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { answer, api, type Picture } from "../../api.ts";
import { PlaceTools, placeAt, usePutPlace } from "../../places/index.tsx";
import { layOver, namedPictures } from "../../places/model.ts";
import { pickOf, pictureThumb } from "../../shared/Tile.tsx";
import { useShell } from "../../shell/context.ts";
import { nameOf, usePicked, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";
import { colorsNow, mapStyle } from "./style.ts";
import {
  type Box,
  type Countries,
  type Pin,
  pinData,
  pinsInBox,
  pinsOf,
  visitedOf,
} from "./pins.ts";
import "./map.css";

/** The most pins drawn as their own marks (waiting places and the picked ones). */
export const MOST_MARKS = 300;

/** The kind of data a strip picture carries when dragged. */
export const DRAG_TYPE = "application/x-media-pictures";

/** Over the map, a strip picture may be dropped. */
const over = (e: DragEvent): void => {
  if (e.dataTransfer?.types.includes(DRAG_TYPE)) e.preventDefault();
};

/** A waiting or picked pin as an element: dashed when suggested, amber when changed by hand. */
const markElement = (pin: Pin, picked: boolean, name: string): HTMLElement => {
  const el = document.createElement("div");
  el.className = `pin-mark ${pin.state}${picked ? " picked" : ""}`;
  el.title =
    pin.state === "suggested"
      ? `${name}: suggested${pin.reason ? `, ${pin.reason}` : ""}`
      : pin.state === "changed"
        ? `${name}: changed, not saved`
        : name;
  return el;
};

export const MapView = () => {
  const shown = useShown();
  const picked = usePicked();
  const [changes] = useStore((s) => s.changes);
  const [album, store] = useStore((s) => s.album);
  const [selected] = useStore((s) => s.selected);
  const { tell } = useShell();
  const put = usePutPlace();
  const box = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(null);
  const marks = useRef<Marker[]>([]);
  const fitted = useRef<string>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [countries, setCountries] = useState<Countries>();
  const [drawing, setDrawing] = useState<Box>();
  /**
   * A click on the map with pictures picked: where, waiting for a yes before they go there. It
   * holds for the pictures picked then: picking others, or none, lets it go.
   */
  const [offer, setOffer] = useState<{
    lat: number;
    lon: number;
    x: number;
    y: number;
    for: ReadonlySet<string>;
  }>();
  /** Why street detail can't load, such as no network: the map shows the outlines alone. */
  const [offline, setOffline] = useState<string>();
  const laid = useMemo(() => layOver(shown, changes), [shown, changes]);
  const pins = useMemo(() => pinsOf(laid), [laid]);
  const unplaced = laid.filter((p) => p.lat === undefined && p.picture.where !== "cloud");
  const byId = useMemo(() => new Map(shown.map((p) => [p.id, p])), [shown]);

  /** Puts pictures at a point, named by its nearest town. */
  const placeHere = async (pictures: readonly Picture[], lat: number, lon: number) => {
    try {
      put(pictures, await placeAt(lat, lon));
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    }
  };

  // What the map's handlers read: the latest values, not those of its first render.
  const latest = useEffectEvent(() => ({
    pins,
    picked,
    shown,
    store,
    placeHere,
    setOffer,
    selected,
    setOffline,
  }));

  useEffect(() => {
    let live = true;
    void answer(api.places.countries.$get())
      .then((c) => live && setCountries(c as Countries))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const c = colorsNow();
    const m = new MapLibre({
      container: box.current as HTMLElement,
      style: mapStyle(c),
      center: [0, 20],
      zoom: 1,
      boxZoom: false,
      attributionControl: { compact: true },
    });
    map.current = m;
    m.on("load", () => {
      m.addSource("pins", {
        type: "geojson",
        data: pinData([], new Set()),
        cluster: true,
        clusterRadius: 40,
        clusterMaxZoom: 14,
      });
      m.addLayer({
        id: "clusters",
        type: "circle",
        source: "pins",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": c.ink,
          "circle-stroke-color": c.teal,
          "circle-stroke-width": 2.4,
          "circle-radius": ["step", ["get", "point_count"], 11, 10, 14, 100, 18],
        },
      });
      m.addLayer({
        id: "counts",
        type: "symbol",
        source: "pins",
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 10,
          "text-font": ["Noto Sans Bold"],
        },
        paint: { "text-color": c.bg },
      });
      m.addLayer({
        id: "points",
        type: "circle",
        source: "pins",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["get", "picked"], c.teal, c.ink],
          "circle-stroke-color": c.teal,
          "circle-stroke-width": 2,
          "circle-radius": 5,
        },
      });
      setLoaded(true);
    });
    m.on(
      "click",
      "clusters",
      (
        e: MapMouseEvent & { features?: { geometry: { type: string; coordinates?: unknown } }[] },
      ) => {
        const at = e.features?.[0]?.geometry;
        if (at?.type === "Point")
          m.easeTo({ center: at.coordinates as [number, number], zoom: m.getZoom() + 2 });
      },
    );
    m.on(
      "click",
      "points",
      (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
        const id = e.features?.[0]?.properties["id"];
        const { store: s, shown: all } = latest();
        if (typeof id === "string")
          s.pick(
            id,
            pickOf(e.originalEvent),
            all.map((p) => p.id),
          );
      },
    );
    m.on("click", (e: MapMouseEvent) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: ["clusters", "points"] });
      const { picked: chosen, selected: now } = latest();
      // A stray click must not move a whole selection: it offers the spot, and waits for a yes.
      latest().setOffer(
        !hit.length && chosen.length && !e.originalEvent.shiftKey
          ? { lat: e.lngLat.lat, lon: e.lngLat.lng, x: e.point.x, y: e.point.y, for: now }
          : undefined,
      );
    });
    // The offer sits where the click was on the screen: once the map moves, it goes.
    m.on("movestart", () => latest().setOffer(undefined));
    // With no network the street tiles and names don't come: the outlines and pins still show.
    m.on("error", (e) => {
      const { sourceId, error } = e as { sourceId?: string; error?: { message?: string } };
      const message = error?.message ?? "no answer";
      if (sourceId === "streets" || /fonts|glyph|pbf/i.test(message)) latest().setOffline(message);
    });
    // Whatever was tied to this map goes with it: one made again (React does so in development,
    // and when a hidden view comes back) loads, takes the pins and fits the view afresh.
    return () => {
      m.remove();
      map.current = null;
      marks.current = [];
      fitted.current = undefined;
      setLoaded(false);
    };
  }, []);

  // The outlines, and the parts with pins tinted.
  useEffect(() => {
    const m = map.current as MapLibre;
    if (!loaded || !countries) return;
    (m.getSource("countries") as GeoJSONSource).setData(countries as never);
    (m.getSource("visited") as GeoJSONSource).setData(visitedOf(countries, pins) as never);
  }, [loaded, countries, pins]);

  // The pins, the waiting and picked marks, and the view fitted once for each album.
  useEffect(() => {
    const m = map.current as MapLibre;
    if (!loaded) return;
    // Past the most marks, the rest join the count pins rather than go unseen.
    const own = pins.filter((p) => p.state !== "file" || selected.has(p.id)).slice(0, MOST_MARKS);
    const marked = new Set(own.map((p) => p.id));
    (m.getSource("pins") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => p.state === "file" || !marked.has(p.id)),
        selected,
      ) as never,
    );
    for (const old of marks.current) old.remove();
    marks.current = [];
    for (const pin of own) {
      const chosen = selected.has(pin.id);
      const marker = new Marker({
        element: markElement(pin, chosen, nameOf(byId.get(pin.id) as Picture)),
        draggable: chosen,
      })
        .setLngLat([pin.lon, pin.lat])
        .addTo(m);
      marker.getElement().addEventListener("click", (e) => {
        e.stopPropagation();
        store.pick(
          pin.id,
          pickOf(e),
          shown.map((p) => p.id),
        );
      });
      marker.on("dragend", () => {
        const at = marker.getLngLat();
        void latest().placeHere(latest().picked, at.lat, at.lng);
      });
      marks.current.push(marker);
    }
    if (fitted.current !== album && pins.length) {
      fitted.current = album;
      const bounds = new LngLatBounds();
      for (const p of pins) bounds.extend([p.lon, p.lat]);
      m.fitBounds(bounds, { padding: 60, maxZoom: 12, duration: 0 });
    }
  }, [loaded, pins, selected, album, byId, shown, store]);

  /** Shift and a drag draws a box; letting go picks the pins in it (Cmd adds them). */
  const boxDown = (e: MouseEvent): void => {
    if (!e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const r = (area.current as HTMLDivElement).getBoundingClientRect();
    const at = { x0: e.clientX - r.left, y0: e.clientY - r.top };
    map.current?.dragPan.disable();
    setDrawing({ ...at, x1: at.x0, y1: at.y0 });
  };
  const boxMove = (e: MouseEvent): void => {
    if (!drawing) return;
    const r = (area.current as HTMLDivElement).getBoundingClientRect();
    // Past the map's edge the box stops at it.
    const x1 = Math.min(Math.max(e.clientX - r.left, 0), r.width);
    const y1 = Math.min(Math.max(e.clientY - r.top, 0), r.height);
    setDrawing({ ...drawing, x1, y1 });
  };
  const boxUp = (e: MouseEvent): void => {
    if (!drawing) return;
    const m = map.current as MapLibre;
    m.dragPan.enable();
    setDrawing(undefined);
    const ids = pinsInBox(pins, drawing, (p) => m.project([p.lon, p.lat]));
    store.select(ids, e.metaKey || e.ctrlKey);
  };

  /** A strip picture dropped on the map: it, or the pictures picked with it, go there. */
  const drop = (e: DragEvent): void => {
    const ids = e.dataTransfer?.getData(DRAG_TYPE);
    if (!ids) return;
    e.preventDefault();
    const r = (area.current as HTMLDivElement).getBoundingClientRect();
    const at = (map.current as MapLibre).unproject([e.clientX - r.left, e.clientY - r.top]);
    const want = new Set(JSON.parse(ids) as string[]);
    void placeHere(
      shown.filter((p) => want.has(p.id)),
      at.lat,
      at.lng,
    );
  };

  // The map's own mouse and drop handlers, the latest of each (the map's area takes no clicks of
  // its own, so they are listened for here rather than on an element that looks interactive).
  const handlers = useEffectEvent(() => ({ boxDown, boxMove, boxUp, drop, over }));
  useEffect(() => {
    const el = area.current as HTMLDivElement;
    const on: [string, (e: never) => void, boolean][] = [
      ["mousedown", (e: MouseEvent) => handlers().boxDown(e), true],
      ["dragover", (e: DragEvent) => handlers().over(e), false],
      ["drop", (e: DragEvent) => handlers().drop(e), false],
    ];
    // A box is drawn and let go of anywhere in the window, so one let go past the map ends too.
    const outside: [string, (e: never) => void][] = [
      ["mousemove", (e: MouseEvent) => handlers().boxMove(e)],
      ["mouseup", (e: MouseEvent) => handlers().boxUp(e)],
    ];
    for (const [type, run, capture] of on) el.addEventListener(type, run as EventListener, capture);
    for (const [type, run] of outside) globalThis.addEventListener(type, run as EventListener);
    return () => {
      for (const [type, run, capture] of on)
        el.removeEventListener(type, run as EventListener, capture);
      for (const [type, run] of outside) globalThis.removeEventListener(type, run as EventListener);
    };
  }, []);

  const placed = shown.length - unplaced.length;
  return (
    <div className="map-pane">
      <div className="map-tools">
        <PlaceTools pictures={picked} />
        <p className="muted">
          {picked.length
            ? `Click the map, or drag a picked pin, to put ${namedPictures(picked)} somewhere.`
            : "Pick pins to place them; Shift and drag to pick a box."}
        </p>
        {offline !== undefined && (
          <p className="muted" title={offline}>
            Street detail can&apos;t load (no network?): the map shows countries and pins only.
          </p>
        )}
      </div>
      <div ref={area} className="map-box">
        <section ref={box} className="map" aria-label="Map" />
        {offer?.for === selected && picked.length > 0 && (
          <dialog
            open
            className="map-offer"
            aria-label="Put here?"
            style={{ left: offer.x, top: offer.y }}
          >
            <button
              type="button"
              className="btn btn--sm btn--primary"
              onClick={() => {
                setOffer(undefined);
                void placeHere(picked, offer.lat, offer.lon);
              }}
            >
              Put {namedPictures(picked)} here
            </button>
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={() => setOffer(undefined)}
            >
              Cancel
            </button>
          </dialog>
        )}
        {drawing && (
          <div
            className="map-drawn"
            style={{
              left: Math.min(drawing.x0, drawing.x1),
              top: Math.min(drawing.y0, drawing.y1),
              width: Math.abs(drawing.x1 - drawing.x0),
              height: Math.abs(drawing.y1 - drawing.y0),
            }}
          />
        )}
      </div>
      {unplaced.length > 0 && (
        <section className="map-strip" aria-label="No place yet">
          <h3>
            No place yet <small>{unplaced.length}</small>
            <small className="muted"> · {placed} placed · drag onto the map</small>
          </h3>
          <ol>
            {unplaced.map(({ picture: p }) => {
              const src = pictureThumb(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    draggable
                    aria-pressed={selected.has(p.id)}
                    title={nameOf(p)}
                    onClick={(e) =>
                      store.pick(
                        p.id,
                        pickOf(e),
                        unplaced.map((u) => u.picture.id),
                      )
                    }
                    onDragStart={(e) => {
                      const ids = selected.has(p.id) ? [...selected] : [p.id];
                      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                  >
                    {src ? <img src={src} alt="" loading="lazy" /> : <span className="tile-none" />}
                    <span className="vh">{nameOf(p)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
};
