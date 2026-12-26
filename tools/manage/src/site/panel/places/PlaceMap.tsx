// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map of Places and times: the pictures with a place as pins (a picked one marked, one whose
 * place waits for Save edits drawn as moved), the site's country outlines, the street detail from
 * OpenFreeMap, and the location history's path over the pictures' days. A pin picks its picture;
 * a cluster gives its pictures, to select or place together. It fits the main group of pins, and
 * `focus` moves it to one far from them. The table beside it does all the map does, by keyboard too.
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
import { Icon } from "../kit/icons.tsx";
import { lineData, mainOf, type Pin, pinData } from "../map/pins.ts";
import { mapStyle, STREETS, streetLayers, useMapColors } from "../map/style.ts";
import { MANAGE_API, readJson } from "../api.ts";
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
  /** A cluster clicked: its pictures, and where it is. */
  readonly onCluster?: (ids: readonly string[], at: { lat: number; lon: number }) => void;
  /** A point to move to, such as a picture far from the rest. */
  readonly focus?: { readonly lat: number; readonly lon: number } | undefined;
}

/** The map, or a line saying why it can't be drawn. */
export const PlaceMap = ({ pins, picked, path, onPick, onCluster, focus }: PlaceMapProps) => {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(undefined);
  const pick = useRef(onPick);
  const cluster = useRef(onCluster);
  useEffect(() => {
    pick.current = onPick;
    cluster.current = onCluster;
  }, [onPick, onCluster]);
  const [loaded, setLoaded] = useState(false);
  // The country outlines, once read: drawn once the map has loaded its style, whichever is first.
  const [countries, setCountries] = useState<unknown>();
  const [broken, setBroken] = useState(false);
  const fitted = useRef(false);
  const help = useId();
  const c = useMapColors();

  useEffect(() => {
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
    // A cluster gives its pictures.
    m.on("click", "clusters", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      const id = f?.properties["cluster_id"];
      const n = f?.properties["point_count"];
      if (typeof id !== "number" || !cluster.current) return;
      const at = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      void (m.getSource("pins") as GeoJSONSource)
        // Every picture it holds: a group that said fewer than the cluster's own count would lie.
        .getClusterLeaves(id, typeof n === "number" ? n : Infinity, 0)
        .then((leaves) => {
          const ids = leaves.flatMap((l) => {
            const pid = l.properties?.["id"];
            return typeof pid === "string" ? [pid] : [];
          });
          // A map gone while it was asked has no group to show.
          if (!gone) cluster.current?.(ids, at);
          return leaves;
        })
        .catch(() => undefined);
    });
    // The map takes the panel's width as it changes, Wide or not.
    const sized = new ResizeObserver(() => m.resize());
    sized.observe(box.current as HTMLElement);
    void readJson<unknown>("/places/countries", undefined, MANAGE_API)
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
    // Made again when the theme changes: its colors are written into its style and images.
  }, [c]);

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
        pins,
      ) as never,
    );
    (m.getSource("chosen") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => picked.has(p.id)),
        picked,
        pins,
      ) as never,
    );
    if (!fitted.current && pins.length) {
      fitted.current = true;
      const bounds = new LngLatBounds();
      for (const p of mainOf(pins).main) bounds.extend([p.lon, p.lat]);
      m.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 12, duration: 0 });
    }
  }, [loaded, pins, picked]);

  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("track") as GeoJSONSource).setData(lineData(path) as never);
  }, [loaded, path]);

  const flat = focus?.lat;
  const flon = focus?.lon;
  useEffect(() => {
    const m = map.current;
    if (!loaded || !m || flat === undefined || flon === undefined) return;
    m.easeTo({ center: [flon, flat], zoom: Math.max(m.getZoom(), 8) });
  }, [loaded, flat, flon]);

  const zoom = (by: number): void => {
    const m = map.current;
    if (m) m.easeTo({ zoom: m.getZoom() + by });
  };

  if (broken) return <p className="quiet">{W.noMap}</p>;
  return (
    <section className="pl-map" aria-label={W.map} aria-describedby={help}>
      <div ref={box} className="pl-map-box" />
      <span className="pl-mini-zoom">
        <button
          type="button"
          className="k-icon-button"
          aria-label={W.zoomIn}
          onClick={() => zoom(1)}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="k-icon-button"
          aria-label={W.zoomOut}
          onClick={() => zoom(-1)}
        >
          <Icon name="minus" />
        </button>
      </span>
      <p id={help} className="vh">
        {W.mapHelp}
      </p>
    </section>
  );
};
