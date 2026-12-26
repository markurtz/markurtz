// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A small map of one place: its pin, and other pins faintly around it. Given `onPoint`, it is a
 * working map: a click puts the pin there, the pin drags, and two buttons zoom. Without it, it
 * only shows the place. The point typed in the picker does all the map does, by keyboard too.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import {
  type GeoJSONSource,
  Map as MapLibre,
  type MapLayerMouseEvent,
  type MapMouseEvent,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Icon } from "../kit/icons.tsx";
import { PIXEL_RATIO, pinImages } from "../map/images.ts";
import { type Pin, pinData } from "../map/pins.ts";
import { mapStyle, STREETS, streetLayers, useMapColors } from "../map/style.ts";
import { MANAGE_API, readJson } from "../api.ts";
import { PICK_WORDS as W } from "./words.ts";

setWorkerUrl(workerUrl);

/** How near the map opens on a point, and with none, on the whole world. */
export const NEAR_ZOOM = 9;
const WORLD_ZOOM = 0.6;

/** A point. */
export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

/** What the mini map shows. */
export interface MiniMapProps {
  /** The place's point; none shows the world, waiting for a click. */
  readonly point?: LatLon | undefined;
  /** Other pins around it, drawn faintly. */
  readonly pins?: readonly Pin[];
  /** Moves the point: on a click, or once the pin is dragged. */
  readonly onPoint?: (p: LatLon) => void;
}

/** A point to six places, as a click gives it. */
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** No other pins. */
const NO_PINS: readonly Pin[] = [];

/** The mini map. */
export const MiniMap = ({ point, pins = NO_PINS, onPoint }: MiniMapProps) => {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(undefined);
  const move = useRef(onPoint);
  useEffect(() => {
    move.current = onPoint;
  }, [onPoint]);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const help = useId();
  const c = useMapColors();
  // The last point this map's own click or drag said, as "lat,lon".
  const mine = useRef<string>(undefined);
  const editable = onPoint !== undefined;

  useEffect(() => {
    let m: MapLibre;
    try {
      m = new MapLibre({
        container: box.current as HTMLElement,
        style: mapStyle(c),
        center: point ? [point.lon, point.lat] : [0, 0],
        zoom: point ? NEAR_ZOOM : WORLD_ZOOM,
        boxZoom: false,
        attributionControl: { compact: true },
      });
    } catch {
      // No WebGL: MapLibre says so only by failing here.
      // oxlint-disable-next-line react/set-state-in-effect -- a map that can't be made, once
      setBroken(true);
      return undefined;
    }
    map.current = m;
    let gone = false;
    // The country outlines, when they come before the style has them a source to go in.
    let outlines: unknown;
    for (const [id, image] of pinImages(c)) m.addImage(id, image, { pixelRatio: PIXEL_RATIO });
    m.on("load", () => {
      // The street detail, for placing a pin exactly: under the pins, as on the big map.
      m.addSource("streets", STREETS);
      for (const layer of streetLayers(c)) m.addLayer(layer, "track-line");
      if (outlines !== undefined)
        (m.getSource("countries") as GeoJSONSource | undefined)?.setData(outlines as never);
      setLoaded(true);
    });
    /** Says a point chosen on this map, and keeps it: the map need not move to its own point. */
    const tell = (lat: number, lon: number): void => {
      const p = { lat: round6(lat), lon: round6(lon) };
      mine.current = `${p.lat},${p.lon}`;
      move.current?.(p);
    };
    // The click a browser sends after a drag is let go on the map: the drag has said the point.
    let dropped = false;
    // A click puts the pin there.
    m.on("click", (e: MapMouseEvent) => {
      if (dropped) {
        dropped = false;
        return;
      }
      tell(e.lngLat.lat, e.lngLat.lng);
    });
    // The pin drags: the map holds still while it does.
    let dragging = false;
    // Where the pin was last dragged to: where it stays if the button is let go off the map.
    let last: { lat: number; lon: number } | undefined;
    // Let go anywhere, on the map or off it, ends the drag: the map never stays held.
    const drop = (): void => {
      window.removeEventListener("mouseup", drop);
      dragging = false;
      m.dragPan.enable();
      if (last) tell(last.lat, last.lon);
      last = undefined;
    };
    m.on("mousedown", "chosen", (e: MapLayerMouseEvent) => {
      if (!move.current) return;
      e.preventDefault();
      dragging = true;
      m.dragPan.disable();
      window.addEventListener("mouseup", drop);
    });
    m.on("mousemove", (e: MapMouseEvent) => {
      if (!dragging) return;
      last = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      (m.getSource("chosen") as GeoJSONSource | undefined)?.setData(
        pinData(
          [{ id: "here", lat: e.lngLat.lat, lon: e.lngLat.lng, kind: "moved" }],
          new Set(["here"]),
        ) as never,
      );
    });
    m.on("mouseup", () => {
      if (!dragging) return;
      // Let go on the map, a click follows: it is the drag's end, not a new point. A press on
      // the pin with no move between leaves the pin where it is.
      dropped = true;
      drop();
    });
    const sized = new ResizeObserver(() => m.resize());
    sized.observe(box.current as HTMLElement);
    void readJson<unknown>("/places/countries", undefined, MANAGE_API)
      .then((read) => {
        // Whichever is first, the style or the outlines: set now, or once the style has loaded.
        outlines = read;
        if (!gone) (m.getSource("countries") as GeoJSONSource | undefined)?.setData(read as never);
        return read;
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      window.removeEventListener("mouseup", drop);
      sized.disconnect();
      m.remove();
      map.current = undefined;
      setLoaded(false);
    };
    // Made again when the theme changes: its colors are written into its style and images.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- the map is made once a theme; the point moves it below
  }, [c]);

  // The pin, and the map on it when it comes from elsewhere.
  const lat = point?.lat;
  const lon = point?.lon;
  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("chosen") as GeoJSONSource).setData(
      pinData(
        lat === undefined || lon === undefined ? [] : [{ id: "here", lat, lon, kind: "moved" }],
        new Set(["here"]),
      ) as never,
    );
    // A point chosen on this map is already in view: only one from elsewhere moves the map.
    if (lat !== undefined && lon !== undefined && mine.current !== `${lat},${lon}`)
      m.easeTo({ center: [lon, lat], zoom: Math.max(m.getZoom(), 4), duration: 0 });
  }, [loaded, lat, lon]);

  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("pins") as GeoJSONSource).setData(pinData(pins, new Set()) as never);
  }, [loaded, pins]);

  const zoom = (by: number): void => {
    const m = map.current;
    if (m) m.easeTo({ zoom: m.getZoom() + by });
  };

  if (broken) return <p className="quiet">{W.noMap}</p>;
  return (
    <section
      className={editable ? "pl-mini editable" : "pl-mini"}
      aria-label={W.mapLabel}
      aria-describedby={editable ? help : undefined}
    >
      <div ref={box} className="pl-mini-box" />
      <span className="pl-mini-zoom">
        <button
          type="button"
          className="k-icon-button"
          aria-label={W.zoomIn}
          title={W.zoomIn}
          onClick={() => zoom(1)}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="k-icon-button"
          aria-label={W.zoomOut}
          title={W.zoomOut}
          onClick={() => zoom(-1)}
        >
          <Icon name="minus" />
        </button>
      </span>
      {editable ? (
        <p id={help} className="vh">
          {W.mapHelp}
        </p>
      ) : null}
    </section>
  );
};
