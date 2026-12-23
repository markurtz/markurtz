// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map of Places and times: the pictures with a place as pins (a picked one marked, one whose
 * place waits for Save edits drawn as moved), the site's country outlines, the street detail from
 * OpenFreeMap, and the location history's path over the pictures' days. A pin picks its picture.
 * The table beside it does all the map does, by keyboard too.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import {
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibre,
  type MapLayerMouseEvent,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { PIXEL_RATIO, pinImages } from "../map/images.ts";
import { lineData, type Pin, pinData } from "../map/pins.ts";
import { colorsNow, mapStyle, STREETS, streetLayers } from "../map/style.ts";
import { MEDIA_API, readJson } from "../api.ts";
import { PLACE_WORDS as W } from "../words.ts";

// The map draws in a worker, from the file as the dev server serves it.
setWorkerUrl(workerUrl);

/** Room kept around the pins when the map fits them. */
export const FIT_PADDING = 40;

/** What the map shows. */
export interface PlaceMapProps {
  readonly pins: readonly Pin[];
  readonly picked: ReadonlySet<string>;
  /** The location history's points over the pictures' days, as [ms, lat, lon]. */
  readonly path: readonly (readonly [number, number, number])[];
  readonly onPick: (id: string) => void;
}

/** The map, or a line saying why it can't be drawn. */
export const PlaceMap = ({ pins, picked, path, onPick }: PlaceMapProps) => {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(undefined);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);
  const [loaded, setLoaded] = useState(false);
  // The country outlines, once read: drawn once the map has loaded its style, whichever is first.
  const [countries, setCountries] = useState<unknown>();
  const [broken, setBroken] = useState(false);
  const fitted = useRef(false);
  const help = useId();

  useEffect(() => {
    const c = colorsNow();
    let m: MapLibre;
    try {
      m = new MapLibre({
        container: box.current as HTMLElement,
        style: mapStyle(c),
        center: [0, 20],
        zoom: 1,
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
    // The pin images go in before any pin is laid out, or a pin stays blank.
    const images = new Map(pinImages(c));
    for (const [id, image] of images) m.addImage(id, image, { pixelRatio: PIXEL_RATIO });
    m.on("load", () => {
      // The street detail goes under the location history and the pins.
      m.addSource("streets", STREETS);
      for (const layer of streetLayers(c)) m.addLayer(layer, "track-line");
      setLoaded(true);
    });
    for (const layer of ["points", "chosen"])
      m.on("click", layer, (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties["id"];
        if (typeof id === "string") pick.current(id);
      });
    // The map takes the panel's width as it changes, Wide or not.
    const sized = new ResizeObserver(() => m.resize());
    sized.observe(box.current as HTMLElement);
    void readJson<unknown>("/places/countries", undefined, MEDIA_API)
      .then((read) => {
        if (!gone) setCountries(read);
        return read;
      })
      // A map with no outlines still places pictures; streets still show.
      .catch(() => undefined);
    return () => {
      gone = true;
      sized.disconnect();
      m.remove();
      map.current = undefined;
      // A map made again (React's strict mode makes each one twice) loads and fits anew.
      fitted.current = false;
      setLoaded(false);
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!loaded || !m || countries === undefined) return;
    (m.getSource("countries") as GeoJSONSource).setData(countries as never);
  }, [loaded, countries]);

  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("pins") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => !picked.has(p.id)),
        picked,
      ) as never,
    );
    (m.getSource("chosen") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => picked.has(p.id)),
        picked,
      ) as never,
    );
    if (!fitted.current && pins.length) {
      fitted.current = true;
      const bounds = new LngLatBounds();
      for (const p of pins) bounds.extend([p.lon, p.lat]);
      m.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 12, duration: 0 });
    }
  }, [loaded, pins, picked]);

  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("track") as GeoJSONSource).setData(lineData(path) as never);
  }, [loaded, path]);

  if (broken) return <p className="quiet">{W.noMap}</p>;
  return (
    <section className="pl-map" aria-label={W.map} aria-describedby={help}>
      <div ref={box} className="pl-map-box" />
      <p id={help} className="vh">
        {W.mapHelp}
      </p>
    </section>
  );
};
