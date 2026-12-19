// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Placing pictures by hand and by suggestion: find a town, paste coordinates or a map link, copy
 * one picture's place and paste it on others, and Suggest places (GPS in the file, the Timeline
 * file, the same camera's neighbors, then neighbors in time). Suggest places and times, on the
 * album, also works out zones and times. Nothing here writes: each place is an unsaved edit, and
 * each suggestion waits with its reasons to be accepted, for the one save.
 *
 * @module
 */

import { useState, useSyncExternalStore } from "react";
import { answer, api, type Picture } from "../api.ts";
import { useForgetVerdicts } from "../changes/index.tsx";
import { SidePanel } from "../shared/Dialog.tsx";
import { useShell } from "../shell/context.ts";
import { useMedia, usePicked, writableFiles } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import {
  editsOf,
  knownOf,
  layOver,
  namedPictures,
  type Place,
  parsePoint,
  placeChanges,
  placeOfPicture,
  suggestionChanges,
} from "./model.ts";
import "./places.css";

/** The place copied, kept for the window's life so it can be pasted on any album's pictures. */
const clipboard = (() => {
  let place: Place | undefined;
  const listeners = new Set<() => void>();
  return {
    get: (): Place | undefined => place,
    set: (next: Place | undefined): void => {
      place = next;
      for (const l of listeners) l();
    },
    subscribe: (l: () => void): (() => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
})();

/** The place copied, and a way to copy another. */
export const useCopiedPlace = (): [Place | undefined, (place: Place | undefined) => void] => [
  useSyncExternalStore(clipboard.subscribe, clipboard.get),
  clipboard.set,
];

/** A town's names in one line. */
export const placeText = (place: Place): string =>
  [place.town, place.country].filter(Boolean).join(", ") ||
  `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}`;

/** A found town as a place, or nothing when it has no point. */
const placeOfTown = (town: {
  at?: { lat: number; lon: number };
  town?: string;
  state?: string;
  country?: string;
  countryCode?: string;
}): Place | undefined =>
  town.at
    ? {
        lat: town.at.lat,
        lon: town.at.lon,
        town: town.town,
        state: town.state,
        country: town.country,
        countryCode: town.countryCode,
      }
    : undefined;

/** The town nearest a point, as a place at that exact point. */
export const placeAt = async (lat: number, lon: number): Promise<Place> => {
  const { town } = await answer(
    api.places.near.$get({ query: { lat: String(lat), lon: String(lon) } }),
  );
  return {
    lat,
    lon,
    town: town?.town,
    state: town?.state,
    country: town?.country,
    countryCode: town?.countryCode,
  };
};

/** Finds a town by name. */
export const findTown = async (q: string): Promise<Place | undefined> => {
  const { town } = await answer(api.places.town.$get({ query: { q } }));
  return town ? placeOfTown(town) : undefined;
};

/** Collects the changes that put pictures at a place, and says so. */
export const usePutPlace = () => {
  const [, store] = useStore((s) => s.album);
  const { tell } = useShell();
  return (pictures: readonly Picture[], place: Place): void => {
    const changes = placeChanges(pictures, place);
    for (const c of changes) store.addChange(c);
    const cloud = pictures.filter((p) => p.where === "cloud").length;
    tell({
      text: `${placeText(place)} for ${namedPictures(pictures)}, added to unsaved edits.`,
      ...(cloud
        ? { more: `${cloud} only in the cloud get the town alone: an exact place needs the file.` }
        : {}),
    });
  };
};

/**
 * Runs a fill on some pictures, against the whole album, and collects what it suggests.
 *
 * @returns A function to run it, and whether one is running.
 */
export const useFill = (): [
  (kind: "places" | "all", pictures: readonly Picture[]) => Promise<void>,
  boolean,
] => {
  const media = useMedia();
  const [collected, store] = useStore((s) => s.changes);
  const forget = useForgetVerdicts();
  const { tell } = useShell();
  const [busy, setBusy] = useState(false);
  const run = async (kind: "places" | "all", pictures: readonly Picture[]): Promise<void> => {
    const targets = pictures.filter((p) => p.stack);
    if (!targets.length) {
      tell({ text: "Suggestions need pictures with their files on this Mac.", tone: "problem" });
      return;
    }
    const asked = new Set(targets.map((p) => p.id));
    const context = (media.data?.pictures ?? [])
      .filter((p) => p.stack && !asked.has(p.id))
      .flatMap(writableFiles);
    setBusy(true);
    try {
      const filled = await answer(
        api.places.fill.$post({
          json: {
            kind,
            targets: targets.map(writableFiles),
            context,
            known: knownOf(media.data?.pictures ?? [], collected),
          },
        }),
      );
      const changes = suggestionChanges(kind, targets, filled.suggestions);
      // A suggestion that now says something else waits for its own verdict, not the last one's.
      const before = new Map(store.get().changes.map((c) => [c.id, c]));
      const fresh = changes.filter(
        (c) => JSON.stringify(before.get(c.id)?.set) !== JSON.stringify(c.set),
      );
      for (const c of changes) store.addChange(c);
      forget(fresh.map((c) => c.id));
      const n = changes.length;
      const left = filled.gaps.length;
      const torn = filled.conflicts.length;
      const more = [
        ...(left
          ? [
              `${left} ${left === 1 ? "picture is" : "pictures are"} still missing a ${kind === "places" ? "place" : "place or time"}.`,
            ]
          : []),
        ...(torn
          ? [
              `${namedPictures(filled.conflicts.flatMap((i) => targets[i] ?? []))}: ${torn === 1 ? "its files disagree, so it is" : "their files disagree, so they are"} left alone.`,
            ]
          : []),
      ];
      tell({
        text: `${kind === "places" ? "Suggest places" : "Suggest places and times"}: ${n} ${n === 1 ? "suggestion" : "suggestions"} to review.`,
        ...(more.length ? { more: more.join(" ") } : {}),
      });
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
};

/** Suggest places and times, for the album: for every picture with files here. */
export const FillIn = () => {
  const media = useMedia();
  const [run, busy] = useFill();
  const pictures = media.data?.pictures ?? [];
  return (
    <button
      type="button"
      className="btn btn--sm"
      disabled={busy || !pictures.some((p) => p.stack)}
      title="Finds a place and time zone for pictures missing them, from GPS, your location history and nearby pictures. You review each suggestion."
      onClick={() => void run("all", pictures)}
    >
      {busy ? "Suggesting…" : "Suggest places and times"}
    </button>
  );
};

/**
 * The place tools for some pictures: find a town, paste a point, copy and paste a place, and
 * Suggest places.
 */
export const PlaceTools = (props: { readonly pictures: readonly Picture[] }) => {
  const { pictures } = props;
  const [changes] = useStore((s) => s.changes);
  const [copied, copy] = useCopiedPlace();
  const put = usePutPlace();
  const [fillRun, filling] = useFill();
  const { tell } = useShell();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Place | null>();
  const [finding, setFinding] = useState(false);
  const first = pictures[0] && layOver([pictures[0]], editsOf(changes))[0];
  const own = first ? placeOfPicture(first) : undefined;
  const none = pictures.length === 0;

  /** A town by name, or a pasted point (named by its nearest town). */
  const find = async (): Promise<void> => {
    const text = q.trim();
    if (!text) return;
    setFinding(true);
    try {
      const point = parsePoint(text);
      setFound(point ? await placeAt(point.lat, point.lon) : ((await findTown(text)) ?? null));
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    } finally {
      setFinding(false);
    }
  };

  return (
    <div className="place-tools">
      <form
        className="place-find"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <input
          type="search"
          aria-label="Town or coordinates"
          placeholder="Town, or -54.80, -68.30, or a map link"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setFound(undefined);
          }}
        />
        <button type="submit" className="btn btn--sm" disabled={finding || !q.trim()}>
          {finding ? "Finding…" : "Find"}
        </button>
      </form>
      {found === null && <p className="muted">No town by that name. Try "Town,CC".</p>}
      {found && (
        <p className="place-found">
          <span>{placeText(found)}</span>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={none}
            onClick={() => put(pictures, found)}
          >
            Place {namedPictures(pictures)} here
          </button>
        </p>
      )}
      <div className="place-actions">
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          disabled={!own}
          title={own ? `Copy ${placeText(own)}` : "The first picture selected has no place"}
          onClick={() => {
            copy(own);
            void navigator.clipboard
              ?.writeText(`${own?.lat.toFixed(6)}, ${own?.lon.toFixed(6)}`)
              .catch(() => undefined);
          }}
        >
          Copy place
        </button>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          disabled={!copied || none}
          title={copied ? `Paste ${placeText(copied)}` : "Copy a place first"}
          onClick={() => put(pictures, copied as Place)}
        >
          Paste place
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={filling || none}
          title="From GPS in the file, your location history, the same camera's pictures, then pictures near in time. You review each suggestion."
          onClick={() => void fillRun("places", pictures)}
        >
          {filling ? "Suggesting…" : "Suggest places"}
        </button>
      </div>
    </div>
  );
};

/** The place tools for the pictures picked, in a drawer: for the selection bar and the panel. */
export const PlaceDrawer = (props: { readonly onClose: () => void }) => {
  const picked = usePicked();
  return (
    <SidePanel
      label={picked.length ? `Place for ${namedPictures(picked)}` : "Place"}
      onClose={props.onClose}
    >
      <PlaceTools pictures={picked} />
    </SidePanel>
  );
};
