// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import "maplibre-gl/dist/maplibre-gl.css";
import { type GeoJSONSource, LngLatBounds, Map as MapLibre, Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { Previewed, Stack } from "./api.ts";
import { factEdits, named, type Pin, pinsOf } from "./edit.ts";
import { usePreviewing } from "./Editors.tsx";

/** OpenFreeMap's street style: free tiles, no key. */
export const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** The brand's mark teal (--palette-teal-500), for pins: the map's canvas can't read CSS variables. */
const TEAL = "#489d99";

/** Pins as the map's data. */
const dataOf = (pins: readonly Pin[]): Parameters<GeoJSONSource["setData"]>[0] => ({
  type: "FeatureCollection",
  features: pins
    .filter((p) => !p.guess)
    .map((p) => ({
      type: "Feature" as const,
      properties: { id: p.id },
      geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
    })),
});

/** A pin as an element: dashed with its source when guessed, a handle to drag when focused. */
const pinElement = (title: string, guess: boolean): HTMLElement => {
  const el = document.createElement("div");
  el.className = guess ? "pin guess" : "pin";
  el.title = title;
  return el;
};

/**
 * The folder on a map: pins cluster, a click picks one, the focused one drags to a new place, and
 * a click where there is no pin puts the pictures picked there. Every move is previewed first.
 */
export const MapView = (props: {
  /** The folder shown: the map fits its pins once for each folder opened. */
  readonly folder: string;
  readonly stacks: readonly Stack[];
  readonly picked: readonly Stack[];
  readonly focus: string | undefined;
  /** Places a preview guessed, each with why. */
  readonly guesses: readonly { file: string; lat: number; lon: number; reason: string }[];
  readonly onPick: (id: string, how: "one") => void;
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const box = useRef<HTMLElement>(null);
  const map = useRef<MapLibre>(null);
  const markers = useRef<Marker[]>([]);
  const fitted = useRef<string>(undefined);
  const run = usePreviewing(props.onPreview);
  const pins = pinsOf(props.stacks, props.guesses);
  // What the map's handlers read: the latest props, not those of its first render.
  const now = useRef({ props, run });
  now.current = { props, run };

  /** Previews putting stacks at a point. */
  const place = (stacks: readonly Stack[], lat: number, lon: number): void =>
    now.current.run.edit(
      `Place for ${named(stacks)}`,
      factEdits(stacks, {}, { lat: lat.toFixed(6), lon: lon.toFixed(6) }),
    );

  useEffect(() => {
    const m = new MapLibre({
      container: box.current as HTMLElement,
      style: MAP_STYLE,
      center: [0, 20],
      zoom: 1,
    });
    map.current = m;
    m.on("load", () => {
      m.addSource("pins", {
        type: "geojson",
        data: dataOf(pinsOf(now.current.props.stacks)),
        cluster: true,
        clusterRadius: 40,
      });
      m.addLayer({
        id: "clusters",
        type: "circle",
        source: "pins",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": TEAL,
          "circle-opacity": 0.8,
          "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 50, 24],
        },
      });
      m.addLayer({
        id: "counts",
        type: "symbol",
        source: "pins",
        filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 12 },
        paint: { "text-color": "#ffffff" },
      });
      m.addLayer({
        id: "points",
        type: "circle",
        source: "pins",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": TEAL,
          "circle-radius": 6,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
    });
    m.on("click", "clusters", (e) => {
      const at = e.features?.[0]?.geometry;
      if (at?.type === "Point")
        m.easeTo({ center: at.coordinates as [number, number], zoom: m.getZoom() + 2 });
    });
    m.on("click", "points", (e) => {
      const id = e.features?.[0]?.properties["id"];
      if (typeof id === "string") now.current.props.onPick(id, "one");
    });
    m.on("click", (e) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: ["clusters", "points"] });
      const { picked } = now.current.props;
      if (!hit.length && picked.length) place(picked, e.lngLat.lat, e.lngLat.lng);
    });
    return () => {
      m.remove();
      map.current = null;
    };
    // The map is made once; its handlers read the latest props through `now`.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The pins, the guesses and the focused pin's handle, whenever they change.
  const key = JSON.stringify([pins, props.focus]);
  useEffect(() => {
    const m = map.current as MapLibre;
    (m.getSource("pins") as GeoJSONSource | undefined)?.setData(dataOf(pins));
    for (const old of markers.current) old.remove();
    markers.current = [];
    for (const p of pins) {
      const focused = p.id === props.focus;
      if (!p.guess && !focused) continue;
      const stack = props.stacks.find((s) => s.id === p.id) as Stack;
      const marker = new Marker({
        element: pinElement(
          p.guess ? `Guessed: ${p.guess}` : (stack.files[0]?.name ?? ""),
          Boolean(p.guess),
        ),
        draggable: focused && !p.guess,
      })
        .setLngLat([p.lon, p.lat])
        .addTo(m);
      marker.on("dragend", () => {
        const at = marker.getLngLat();
        place([stack], at.lat, at.lng);
      });
      markers.current.push(marker);
    }
    if (fitted.current !== props.folder && pins.length) {
      fitted.current = props.folder;
      const bounds = new LngLatBounds();
      for (const p of pins) bounds.extend([p.lon, p.lat]);
      m.fitBounds(bounds, { padding: 60, maxZoom: 12, duration: 0 });
    }
    // `key` stands for the pins and focus.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const placed = props.stacks.length - pins.filter((p) => !p.guess).length;
  return (
    <div className="map-view">
      <section ref={box} className="map" aria-label="Map" />
      <p className="map-note">
        {placed > 0 && `${placed} with no place. `}
        {props.picked.length > 0
          ? `Click the map to put ${named(props.picked)} there.`
          : "Pick pictures, then click the map to put them there."}
      </p>
      {run.error && <p className="problem">{run.error.message}</p>}
    </div>
  );
};
