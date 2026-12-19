// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map: the pictures shown, at their places, on a map drawn like the site's Studio map. It
 * always draws: the country outlines and every pin come from the app, and street detail is laid
 * on when it loads (a note with Retry says when it can't). Pins are known (from the file),
 * estimated (a suggestion, with where it came from and Accept on hover) or moved and not saved;
 * close ones merge into counts until zoomed. A click selects (Shift a range, Cmd to add), Shift
 * and a drag selects every pin in a box. Any pin drags to a new place, and with it every selected
 * picture; a click on the map with pictures selected offers to place them there; a picture from
 * the No place yet tray drops onto the map; a search finds a town, coordinates or a map link.
 * Every place is an unsaved edit. The location history draws the Timeline file's path for the
 * dates in view, with each picture where the path was at its capture time.
 *
 * @module
 */

import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import {
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibre,
  type MapLayerMouseEvent,
  type MapMouseEvent,
  setWorkerUrl,
} from "maplibre-gl";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { answer, api, type Picture } from "../../api.ts";
import { useKept, useVerdicts } from "../../changes/index.tsx";
import { findTown, placeAt, placeText, usePutPlace } from "../../places/index.tsx";
import { fileNameOf, layOver, namedPictures, parsePoint, type Place } from "../../places/model.ts";
import { Empty } from "../../shared/Empty.tsx";
import { pickOf, pictureThumb } from "../../shared/Tile.tsx";
import { Truncate } from "../../shared/Tip.tsx";
import { useShell } from "../../shell/context.ts";
import { nameOf, useMedia, usePicked, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";
import { HistoryControl, type PathAnswer, usePath } from "./History.tsx";
import { imageName, PIN_KINDS, type PinKind, pinImages, PIXEL_RATIO } from "./images.ts";
import {
  type DatesOf,
  type Days,
  daysOf,
  offsetAt,
  onPathData,
  pathData,
  pathTimeText,
  spanOf,
} from "./path.ts";
import {
  type Box,
  type Countries,
  pinData,
  pinsInBox,
  pinsOf,
  spotOf,
  stacksOf,
  visitedOf,
} from "./pins.ts";
import { colorsNow, mapStyle, STREETS, streetLayers } from "./style.ts";
import "./map.css";

// The map's drawing runs in a worker. Its own way of naming the worker's file adds a version
// that the app's server takes for a stale copy and refuses, which left the map blank: the file is
// named here as the server serves it.
setWorkerUrl(workerUrl);

/** The kind of data a tray picture carries when dragged. */
export const DRAG_TYPE = "application/x-media-pictures";

/** How far a pin must move before a press is a drag, not a click, in pixels. */
export const DRAG_PX = 4;

/** How long a pin's card waits once the pointer leaves, so the pointer can reach it. */
export const CARD_LINGER_MS = 250;

/** The room kept around the pins when the map fits them, clear of what floats over it. */
/** How far a card keeps from its point, and from the map's edges, in pixels. */
export const CARD_GAP = 14;
export const CARD_EDGE = 8;

/**
 * Where a card goes for a point: centred above it, or below when there's no room above, and
 * kept inside the map near its edges.
 */
export const cardSpot = (
  at: { x: number; y: number },
  card: { width: number; height: number },
  map: { width: number; height: number },
): { left: number; top: number } => {
  const most = Math.max(CARD_EDGE, map.width - card.width - CARD_EDGE);
  const left = Math.min(Math.max(at.x - card.width / 2, CARD_EDGE), most);
  const above = at.y - CARD_GAP - card.height;
  return { left, top: above >= CARD_EDGE ? above : at.y + CARD_GAP };
};

/** How close a found place is shown: nearer with street detail, farther with outlines only. */
export const FOUND_ZOOM = 11;
export const FOUND_ZOOM_BARE = 6;

export const FIT_PADDING = { top: 72, bottom: 96, left: 48, right: 48 };

/** Each kind of pin, in the legend's words. */
export const PIN_WORDS: Readonly<Record<PinKind, string>> = {
  known: "Known place",
  estimated: "Estimated",
  moved: "Moved, not saved",
};

/** The layers a click picks a picture on. */
const PICK_LAYERS = ["points", "chosen", "on-track"] as const;

/** The layers a pin drags from. */
const PIN_DRAG_LAYERS = ["points", "chosen"] as const;

/** Every layer that answers a click, so a click elsewhere is a click on the map itself. */
const CLICK_LAYERS = ["clusters", ...PICK_LAYERS, "track-points"];

/** Over the map, a tray picture may be dropped. */
const over = (e: DragEvent): void => {
  if (e.dataTransfer?.types.includes(DRAG_TYPE)) e.preventDefault();
};

/** What a small card over the map is for, and where on the map's box it sits. */
type Card =
  | { readonly kind: "pin"; readonly id: string; readonly x: number; readonly y: number }
  | {
      readonly kind: "spot";
      readonly lat: number;
      readonly lon: number;
      /** A place found by the search, named. */
      readonly found?: Place & { readonly point?: boolean };
      readonly x: number;
      readonly y: number;
      /** The selection it offers to place; selecting others lets it go. */
      readonly for: ReadonlySet<string>;
    }
  | {
      readonly kind: "track";
      readonly at: number;
      readonly lat: number;
      readonly lon: number;
      readonly x: number;
      readonly y: number;
    };

/** Whether the street detail is on its way, or couldn't load (and why). */
type Streets = { readonly state: "loading" } | { readonly state: "failed"; readonly why: string };

/** A place found by the search, in words: a pasted point by its numbers, near its town. */
export const foundText = (found: Place & { readonly point?: boolean }): string =>
  found.point
    ? `${found.lat.toFixed(4)}, ${found.lon.toFixed(4)}${found.town ? ` · near ${placeText(found)}` : ""}`
    : placeText(found);

/** A picture's small preview, or the placeholder for one with none. */
const Thumb = ({ picture }: { readonly picture: Picture }) => {
  const src = pictureThumb(picture);
  return src ? <img src={src} alt="" loading="lazy" /> : <span className="tile-none" />;
};

export const MapView = () => {
  const shown = useShown();
  const picked = usePicked();
  const media = useMedia();
  const [changes] = useStore((s) => s.changes);
  const [album, store] = useStore((s) => s.album);
  const [selected] = useStore((s) => s.selected);
  const { tell } = useShell();
  const kept = useKept();
  const verdicts = useVerdicts();
  const put = usePutPlace();
  const box = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(null);
  const fitted = useRef<string>(undefined);
  const linger = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Lays the street detail on again, after it couldn't load. */
  const retry = useRef<() => void>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState<string>();
  const [streets, setStreets] = useState<Streets>({ state: "loading" });
  const [countries, setCountries] = useState<Countries>();
  const [drawing, setDrawing] = useState<Box>();
  const [card, setCard] = useState<Card>();
  const cardBox = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [finding, setFinding] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [streetsHidden, setStreetsHidden] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [historyOn, setHistoryOn] = useState(false);
  // Dates set by hand belong to the album they were set in.
  const [byHand, setByHand] = useState<{ album: typeof album; days: Days }>();
  const custom = byHand && byHand.album === album ? byHand.days : undefined;
  const setCustom = (days: Days | undefined): void => setByHand(days ? { album, days } : undefined);

  const laid = useMemo(() => layOver(shown, changes), [shown, changes]);
  const accepted = (id: string): boolean => kept.verdicts[id] === "accepted";
  const pins = useMemo(
    () => pinsOf(laid, (id) => kept.verdicts[id] === "accepted"),
    [laid, kept.verdicts],
  );
  const pinById = useMemo(() => new Map(pins.map((p) => [p.id, p])), [pins]);
  const stacks = useMemo(() => stacksOf(pins), [pins]);
  const laidById = useMemo(() => new Map(laid.map((l) => [l.picture.id, l])), [laid]);
  const unplaced = laid.filter((p) => p.lat === undefined && p.picture.where !== "cloud");

  // The dates the location history follows: the selection, else the filtered pictures, else
  // the album.
  const all = media.data?.pictures ?? [];
  const follows: Exclude<DatesOf, "custom"> = picked.length
    ? "selection"
    : shown.length < all.length
      ? "filtered"
      : "album";
  const followedPictures = follows === "selection" ? picked : shown;
  const followed = useMemo(
    () => daysOf(layOver(followedPictures, changes)),
    [followedPictures, changes],
  );
  const days = custom ?? followed;
  const span = useMemo(() => (days ? spanOf(days) : undefined), [days]);
  const path = usePath(span, historyOn);
  const pathAnswer = path.data as PathAnswer | undefined;
  const trackPoints = useMemo(
    () => (historyOn && span ? (pathAnswer?.points ?? []) : []),
    [historyOn, span, pathAnswer],
  );

  /** Puts pictures at a point, named by its nearest town. */
  const placeHere = async (pictures: readonly Picture[], lat: number, lon: number) => {
    // A drop can name pictures the album no longer has.
    if (!pictures.length) return;
    try {
      put(pictures, await placeAt(lat, lon));
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    }
  };

  /** Where on the map's box a point falls. */
  const screenOf = (lat: number, lon: number): { x: number; y: number } => {
    const p = (map.current as MapLibre).project([lon, lat]);
    return { x: p.x, y: p.y };
  };

  /** A pin let go at a point: it, or every selected picture with it, goes there. */
  const dropPin = (id: string, lat: number, lon: number): void => {
    const own = laidById.get(id)?.picture;
    if (!own) return;
    void placeHere(selected.has(id) ? picked : [own], lat, lon);
  };

  // What the map's handlers read: the latest values, not those of its first render.
  const latest = useEffectEvent(() => ({
    shown,
    store,
    selected,
    picked,
    card,
    pinById,
    setCard,
    setStreets,
    dropPin,
    screenOf,
  }));

  // Esc closes an open card, and only the card: the selection stays.
  useEffect(() => {
    if (!card) return;
    const close = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setCard(undefined);
    };
    globalThis.addEventListener("keydown", close, true);
    return () => globalThis.removeEventListener("keydown", close, true);
  }, [card]);

  // A card takes its place once its size is known.
  useLayoutEffect(() => {
    const el = cardBox.current;
    const within = el?.parentElement;
    if (!el || !within || !card) return;
    const spot = cardSpot(
      card,
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: within.clientWidth, height: within.clientHeight },
    );
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
  }, [card]);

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
    } catch (error) {
      // No WebGL: the browser can't draw a map at all. MapLibre says so only by failing here.
      // oxlint-disable-next-line react/set-state-in-effect
      setBroken((error as Error).message);
      return;
    }
    map.current = m;
    // The pin images go in before any pin is laid out: a pin laid out before its image is there
    // stays blank until it is laid out again.
    const images = new Map(pinImages(c));
    const addImage = (id: string): void => {
      const image = images.get(id);
      if (image && !m.hasImage(id)) m.addImage(id, image, { pixelRatio: PIXEL_RATIO });
    };
    for (const id of images.keys()) addImage(id);
    m.on("styleimagemissing", (e: { id: string }) => addImage(e.id));
    /** Lays the street detail on, afresh: under the location history and the pins. */
    const addStreets = (): void => {
      for (const layer of streetLayers(c)) if (m.getLayer(layer.id)) m.removeLayer(layer.id);
      if (m.getSource("streets")) m.removeSource("streets");
      latest().setStreets({ state: "loading" });
      m.addSource("streets", STREETS);
      for (const layer of streetLayers(c)) m.addLayer(layer, "track-line");
    };
    retry.current = addStreets;
    m.on("load", () => {
      setLoaded(true);
      addStreets();
    });
    // With no network the street tiles and names don't come: the outlines and pins still show.
    m.on("error", (e: { sourceId?: string; error?: { message?: string } }) => {
      const why = e.error?.message ?? "no answer";
      if (e.sourceId === "streets" || /openfreemap|fonts|glyph|pbf/i.test(why))
        latest().setStreets({ state: "failed", why });
    });
    m.on("click", "clusters", (e: MapLayerMouseEvent) => {
      const at = e.features?.[0]?.geometry;
      if (at?.type === "Point")
        m.easeTo({ center: at.coordinates as [number, number], zoom: m.getZoom() + 2 });
    });
    for (const layer of PICK_LAYERS)
      m.on("click", layer, (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties["id"];
        const { store: s, shown: list } = latest();
        if (typeof id === "string")
          s.pick(
            id,
            pickOf(e.originalEvent),
            list.map((p) => p.id),
          );
      });
    m.on("click", "track-points", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      const at = f?.properties["at"];
      if (f?.geometry.type !== "Point" || typeof at !== "number") return;
      const [lon, lat] = f.geometry.coordinates as [number, number];
      latest().setCard({ kind: "track", at, lat, lon, ...latest().screenOf(lat, lon) });
    });
    m.on("click", (e: MapMouseEvent) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: CLICK_LAYERS });
      if (hit.length) return;
      const { picked: chosen, selected: now } = latest();
      // A stray click must not move a whole selection: it offers the spot, and waits for a yes.
      latest().setCard(
        chosen.length && !e.originalEvent.shiftKey
          ? {
              kind: "spot",
              lat: e.lngLat.lat,
              lon: e.lngLat.lng,
              x: e.point.x,
              y: e.point.y,
              for: now,
            }
          : undefined,
      );
    });
    // A card sits where it was on the screen: once the map moves, it goes.
    m.on("movestart", () => latest().setCard(undefined));
    for (const layer of PIN_DRAG_LAYERS) {
      m.on("mouseenter", layer, (e: MapLayerMouseEvent) => {
        m.getCanvas().style.cursor = "grab";
        const id = e.features?.[0]?.properties["id"];
        const pin = typeof id === "string" ? latest().pinById.get(id) : undefined;
        clearTimeout(linger.current);
        if (pin)
          latest().setCard({ kind: "pin", id: pin.id, ...latest().screenOf(pin.lat, pin.lon) });
      });
      m.on("mouseleave", layer, () => {
        m.getCanvas().style.cursor = "";
        linger.current = setTimeout(() => {
          if (latest().card?.kind === "pin") latest().setCard(undefined);
        }, CARD_LINGER_MS);
      });
      // Any pin drags: a press that moves is a drag, one that doesn't is a click.
      m.on("mousedown", layer, (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties["id"];
        if (typeof id !== "string" || e.originalEvent.shiftKey || e.originalEvent.button !== 0)
          return;
        // Neither the map pans nor the page selects text while a pin is dragged.
        e.preventDefault();
        e.originalEvent.preventDefault();
        const start = e.point;
        let moved = false;
        const ghost = m.getSource("dragging") as GeoJSONSource;
        const image = imageName(latest().pinById.get(id)?.kind ?? "known", true);
        const move = (ev: MapMouseEvent): void => {
          if (!moved && Math.hypot(ev.point.x - start.x, ev.point.y - start.y) < DRAG_PX) return;
          if (!moved) latest().setCard(undefined);
          moved = true;
          m.getCanvas().style.cursor = "grabbing";
          ghost.setData({
            type: "Feature",
            properties: { image },
            geometry: { type: "Point", coordinates: [ev.lngLat.lng, ev.lngLat.lat] },
          });
        };
        /** Ends the drag; a pin let go over the map goes there, anywhere else it stays put. */
        const end = (): void => {
          m.off("mousemove", move);
          m.off("mouseup", drop);
          globalThis.removeEventListener("mouseup", end);
          globalThis.removeEventListener("keydown", escape, true);
          m.getCanvas().style.cursor = "";
          ghost.setData({ type: "FeatureCollection", features: [] });
        };
        const drop = (ev: MapMouseEvent): void => {
          end();
          if (moved) latest().dropPin(id, ev.lngLat.lat, ev.lngLat.lng);
        };
        /** Esc takes the pin back, and is the drag's alone. */
        const escape = (ev: KeyboardEvent): void => {
          if (ev.key !== "Escape") return;
          ev.stopPropagation();
          end();
        };
        m.on("mousemove", move);
        m.on("mouseup", drop);
        // The map hears a release over it first; one anywhere else only ends the drag.
        globalThis.addEventListener("mouseup", end);
        globalThis.addEventListener("keydown", escape, true);
      });
    }
    // Whatever was tied to this map goes with it: one made again (React does so in development,
    // and when a hidden view comes back) loads, takes the pins and fits the view afresh.
    return () => {
      m.remove();
      map.current = null;
      fitted.current = undefined;
      setLoaded(false);
    };
  }, []);

  // The outlines, and the parts with pins tinted.
  useEffect(() => {
    const m = map.current;
    if (!loaded || !m || !countries) return;
    (m.getSource("countries") as GeoJSONSource).setData(countries as never);
    (m.getSource("visited") as GeoJSONSource).setData(visitedOf(countries, pins) as never);
  }, [loaded, countries, pins]);

  // The pins: the selected ones on their own, never merged into a count, to drag. The view fits
  // them once for each album.
  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    (m.getSource("pins") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => !selected.has(p.id)),
        selected,
      ) as never,
    );
    (m.getSource("chosen") as GeoJSONSource).setData(
      pinData(
        pins.filter((p) => selected.has(p.id)),
        selected,
      ) as never,
    );
    if (fitted.current !== album && pins.length) {
      fitted.current = album;
      const bounds = new LngLatBounds();
      for (const p of pins) bounds.extend([p.lon, p.lat]);
      // Kept clear of the search and history above and the legend below.
      m.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 12, duration: 0 });
    }
  }, [loaded, pins, selected, album]);

  // The location history: the path, its points, and each picture where the path was then.
  useEffect(() => {
    const m = map.current;
    if (!loaded || !m) return;
    const drawn = pathData(trackPoints);
    (m.getSource("track") as GeoJSONSource).setData(drawn.line as never);
    (m.getSource("track-points") as GeoJSONSource).setData(drawn.points as never);
    (m.getSource("on-track") as GeoJSONSource).setData(onPathData(laid, trackPoints) as never);
  }, [loaded, trackPoints, laid]);

  /** Shift and a drag draws a box; letting go selects the pins in it (Cmd adds them). */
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

  /** A tray picture dropped on the map: it, or the pictures selected with it, go there. */
  const drop = (e: DragEvent): void => {
    const ids = e.dataTransfer?.getData(DRAG_TYPE);
    if (!ids) return;
    e.preventDefault();
    const r = (area.current as HTMLDivElement).getBoundingClientRect();
    const at = (map.current as MapLibre).unproject([e.clientX - r.left, e.clientY - r.top]);
    const want = new Set(JSON.parse(ids) as string[]);
    void placeHere(
      all.filter((p) => want.has(p.id)),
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

  /** A town by name, or a pasted point or map link: the map goes there and offers it. */
  const find = async (): Promise<void> => {
    const text = q.trim();
    if (!text) return;
    setFinding(true);
    setNotFound(false);
    try {
      const point = parsePoint(text);
      const found = point
        ? { ...(await placeAt(point.lat, point.lon)), point: true }
        : await findTown(text);
      // The search shows only with a map.
      const m = map.current as MapLibre;
      if (!found) setNotFound(true);
      else {
        m.once("moveend", () =>
          latest().setCard({
            kind: "spot",
            lat: found.lat,
            lon: found.lon,
            found,
            ...latest().screenOf(found.lat, found.lon),
            for: latest().selected,
          }),
        );
        m.jumpTo({
          center: [found.lon, found.lat],
          zoom: Math.max(m.getZoom(), streets.state === "failed" ? FOUND_ZOOM_BARE : FOUND_ZOOM),
        });
      }
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    } finally {
      setFinding(false);
    }
  };

  /** The card over the map, if one is open. */
  const cardBody = (): ReactNode => {
    if (!card) return undefined;
    if (card.kind === "pin") {
      const pin = pinById.get(card.id);
      const own = laidById.get(card.id);
      if (!pin || !own) return undefined;
      const change = changes.find((c) => c.id === pin.change);
      const where = [own.town, own.country].filter(Boolean).join(", ");
      const stack = stacks.get(spotOf(pin)) ?? [];
      return (
        <>
          <div className="map-card-head">
            <span className="map-card-thumb">
              <Thumb picture={own.picture} />
            </span>
            <span className="map-card-title">
              <Truncate text={fileNameOf(own.picture)} />
              <small className={`map-card-kind ${pin.kind}`}>
                {PIN_WORDS[pin.kind]}
                {where ? ` · ${where}` : ""}
              </small>
            </span>
          </div>
          {stack.length > 1 && (
            <div className="map-card-actions">
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => {
                  store.select(stack.map((p) => p.id));
                  setCard(undefined);
                }}
              >
                Select all {stack.length}
              </button>
              <span className="map-card-help">
                {stack.length.toLocaleString("en-US")} pictures at this spot.
              </span>
            </div>
          )}
          {pin.kind === "estimated" && pin.reason && (
            <p className="map-card-help">Why: {pin.reason}</p>
          )}
          {pin.kind === "estimated" && change && (
            <div className="map-card-actions">
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => {
                  verdicts.accept(change);
                  setCard(undefined);
                }}
              >
                Accept
              </button>
              <span className="map-card-help">Or drag the pin to the right place.</span>
            </div>
          )}
          {pin.kind === "moved" && change && !accepted(change.id) && (
            <div className="map-card-actions">
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => {
                  verdicts.putBack(change, own.picture);
                  setCard(undefined);
                }}
              >
                Undo move
              </button>
              <span className="map-card-help">Puts back the place in the file.</span>
            </div>
          )}
        </>
      );
    }
    if (card.kind === "track") {
      // A point of the path is clicked only once the path came.
      const minutes = offsetAt((pathAnswer as PathAnswer).zones, card.at);
      return (
        <>
          <p className="map-card-line">{pathTimeText(card.at, minutes)}</p>
          {picked.length ? (
            <div className="map-card-actions">
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => {
                  setCard(undefined);
                  void placeHere(picked, card.lat, card.lon);
                }}
              >
                Place {namedPictures(picked)} here
              </button>
            </div>
          ) : (
            <p className="map-card-help">Select pictures to place them here.</p>
          )}
        </>
      );
    }
    // A spot offered for a selection holds only while that selection does.
    if (!card.found && card.for !== selected) return undefined;
    return (
      <>
        {card.found && <Truncate className="map-card-line" text={foundText(card.found)} />}
        {picked.length ? (
          <div className="map-card-actions">
            <button
              type="button"
              className="btn btn--sm btn--primary"
              onClick={() => {
                setCard(undefined);
                if (card.found) put(picked, card.found);
                else void placeHere(picked, card.lat, card.lon);
              }}
            >
              Place {namedPictures(picked)} here
            </button>
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={() => setCard(undefined)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <p className="map-card-help">Select pictures to place them here.</p>
        )}
      </>
    );
  };
  const body = cardBody();

  if (broken !== undefined)
    return (
      <div className="map-pane">
        <Empty title="This browser can't draw the map">
          The map needs WebGL, which is turned off or not available here ({broken}). Places can
          still be set from the right column.
        </Empty>
      </div>
    );

  const placed = shown.length - unplaced.length;
  return (
    <div className="map-pane">
      <div ref={area} className="map-box">
        <section ref={box} className="map" aria-label="Map" />
        <form
          className="map-find"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <input
            type="search"
            aria-label="Find a place"
            placeholder="Find a place or paste coordinates"
            title="A town, coordinates such as -54.80, -68.30, or a map link"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setNotFound(false);
            }}
          />
          {finding && <span className="map-find-busy">Finding…</span>}
          {notFound && (
            <output className="map-note">
              Nothing found. Try a town and country, such as Ushuaia, AR.
            </output>
          )}
          {streets.state === "failed" && !notFound && !streetsHidden && (
            <output className="map-note map-streets" title={streets.why}>
              <span>
                Street detail didn&apos;t load.{" "}
                <span className="map-streets-more">Countries and pins still show.</span>
              </span>
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => retry.current?.()}
              >
                Retry
              </button>
              <button
                type="button"
                className="btn btn--sm btn--ghost map-hide"
                aria-label="Hide this note"
                title="Hide this note"
                onClick={() => setStreetsHidden(true)}
              >
                ×
              </button>
            </output>
          )}
        </form>
        <HistoryControl
          on={historyOn}
          onSwitch={setHistoryOn}
          follows={follows}
          followed={followed}
          custom={custom}
          onCustom={setCustom}
          path={pathAnswer}
          loading={historyOn && path.isFetching}
          failed={historyOn && path.error ? path.error.message : undefined}
        />
        <aside className="map-legend" aria-label="Legend" data-open={legendOpen}>
          {/* On a narrow map the legend folds to this button. */}
          <button
            type="button"
            className="btn btn--sm btn--ghost map-legend-toggle"
            aria-expanded={legendOpen}
            onClick={() => setLegendOpen(!legendOpen)}
          >
            Key
          </button>
          <ul>
            {PIN_KINDS.map((kind) => (
              <li key={kind}>
                <span className={`map-key ${kind}`} aria-hidden="true" />
                {PIN_WORDS[kind]}
              </li>
            ))}
            {historyOn && (
              <>
                <li>
                  <span className="map-key path" aria-hidden="true" />
                  Location history
                </li>
                <li>
                  <span className="map-key on-path" aria-hidden="true" />
                  Picture at its time on the path
                </li>
              </>
            )}
          </ul>
          <p>Drag any pin to move it. Shift and drag to select an area.</p>
        </aside>
        {body && card?.kind !== "pin" && (
          <span className="map-spot" aria-hidden="true" style={{ left: card?.x, top: card?.y }} />
        )}
        {body && (
          // The pointer reaching a pin's card keeps it open; it has its own buttons for keys.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
          <dialog
            open
            ref={cardBox}
            className="map-card"
            aria-label={
              card?.kind === "pin"
                ? "Picture"
                : card?.kind === "track"
                  ? "Location history point"
                  : "Place here?"
            }
            onMouseEnter={() => clearTimeout(linger.current)}
            onMouseLeave={() => {
              if (card?.kind === "pin") setCard(undefined);
            }}
          >
            {body}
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
        <section className="map-tray" aria-label="No place yet">
          <h3>
            No place yet <small>{unplaced.length}</small>
            <small className="muted">
              {" "}
              · {placed} placed · drag onto the map, or select and click the map
            </small>
          </h3>
          <ol>
            {unplaced.map(({ picture: p }) => (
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
                  <Thumb picture={p} />
                  <span className="vh">{nameOf(p)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
};
