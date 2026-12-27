// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The place picker: the one way to set a place, from any place cell, a picture's own screen, a
 * day's row or the bulk bar. It shows what the pictures have now and where it came from, then:
 *
 * - Results as you type: the places used before and countries at once, and the place service's
 *   (towns, harbors, islands, seas) after a pause in typing. Arrows and Enter pick one.
 * - The places this album uses, and those used before, for one click.
 * - A mini map: click it or drag its pin to move the point; "lat, lon" typed is a point too.
 * - "Use “Neko Harbor”": any name of your own, at the pin.
 * - Replace this picture's GPS: off, a picture with its own GPS point keeps it and takes only the
 *   place's names; the pictures that keep theirs are named.
 *
 * It holds the edits for Publish with every other edit, and remembers a named place it set, so
 * it is found first next time.
 *
 * @module
 */

import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../kit/icons.tsx";
import { Tip } from "../kit/parts.tsx";
import type { Pin } from "../map/pins.ts";
import { type Held, media } from "../pictures/model.ts";
import { setByYou } from "../pictures/shape.ts";
import type { Guesses } from "./guesses.ts";
import { backFrom, giveBack } from "./back.ts";
import { degreesOf, lineOf, placeLine } from "./line.ts";
import { MiniMap } from "./MiniMap.tsx";
import {
  ownGps,
  parsePoint,
  placeClearEdits,
  placeEdits,
  reachable,
  type Spot,
  type Town,
  townText,
} from "./model.ts";
import { PlaceLabel } from "./PlaceLabel.tsx";
import { TIME_WORDS } from "../words.ts";
import { PICK_WORDS as W } from "./words.ts";
import { PLACE_FACTS } from "../../../meta/fields.ts";

/** A place found by name, as the places routes give one. */
export interface Found {
  readonly kind: "town" | "region" | "named" | "yours" | "album" | "point" | "typed";
  readonly name: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  readonly countryCode?: string;
  readonly feature?: string;
}

/** Why the place service didn't answer, as the routes say it. */
type Offline = "off" | "limit" | "unreachable";

/** How long typing must pause before the place service is asked, and how many letters it needs. */
const ONLINE_PAUSE_MS = 450;
const ONLINE_LETTERS = 3;

/** How many of the album's places and those used before are offered. */
const OFFERED = 6;

/** What the picker is given. */
export interface PlacePickerProps {
  /** The pictures it sets the place of. */
  readonly spots: readonly Spot[];
  /** Holds the edits for Publish, with a few words saying what they do. */
  readonly onHold: (edits: readonly Held[], words: string) => void;
  /** Closes it: after holding, or on Cancel. */
  readonly onDone: () => void;
  /** Their best guesses, to accept them at once. */
  readonly guesses?: ReadonlyMap<string, Guesses>;
  /** The album's other pictures, for "In this album". */
  readonly around?: readonly Spot[];
  /** Where the pin starts, such as a spot picked on a map; else the first picture's point. */
  readonly point?: { readonly lat: number; readonly lon: number };
}

/** A place's facts from what was picked. */
const townOf = (f: Found): Town => {
  const point = f.lat !== undefined && f.lon !== undefined ? { lat: f.lat, lon: f.lon } : {};
  if (f.kind === "region" || (f.kind === "point" && !f.town && !f.name))
    return { ...point, ...(f.country || f.name ? { country: f.country ?? f.name } : {}) };
  const isTown = f.kind === "town" || (f.town !== undefined && f.town === f.name);
  return {
    ...point,
    ...(isTown ? {} : f.name ? { location: f.name } : {}),
    ...(f.town ? { town: f.town } : isTown ? { town: f.name } : {}),
    ...(f.state ? { state: f.state } : {}),
    ...(f.country ? { country: f.country } : {}),
    ...(f.countryCode ? { countryCode: f.countryCode } : {}),
  };
};

/** The words under a result: where it is, what it is, and its point. */
const detailOf = (f: Found): string =>
  [
    f.kind === "town" || f.kind === "yours" || f.kind === "album" ? f.state : undefined,
    f.name === f.country ? undefined : f.country,
    f.kind === "region"
      ? W.region
      : f.kind === "named"
        ? W.named
        : f.kind === "yours"
          ? W.usedBefore
          : f.kind === "town"
            ? W.town
            : f.kind === "point"
              ? W.point
              : undefined,
    f.lat !== undefined && f.lon !== undefined ? degreesOf({ lat: f.lat, lon: f.lon }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

/** The distinct places some pictures have, most used first. */
const placesAround = (spots: readonly Spot[]): Found[] => {
  const by = new Map<string, { f: Found; n: number }>();
  for (const s of spots) {
    const f = s.picture.facts;
    const name = s.location ?? s.town;
    if (!name) continue;
    const key = `${name}|${s.country ?? ""}`;
    const had = by.get(key);
    if (had) had.n += 1;
    else
      by.set(key, {
        n: 1,
        f: {
          kind: "album",
          name,
          ...(s.lat !== undefined && s.lon !== undefined ? { lat: s.lat, lon: s.lon } : {}),
          ...(s.town ? { town: s.town } : {}),
          ...(f.state ? { state: f.state } : {}),
          ...(s.country ? { country: s.country } : {}),
          ...(f.countryCode ? { countryCode: f.countryCode } : {}),
        },
      });
  }
  return [...by.values()].toSorted((a, b) => b.n - a.n).map((v) => v.f);
};

/** Whether two results are the same place: results are made again as typing goes on. */
const same = (a: Found | undefined, b: Found): boolean =>
  a !== undefined && a.kind === b.kind && a.name === b.name && a.lat === b.lat && a.lon === b.lon;

/** A point's name, as the places routes give it. */
type NearName = Omit<Found, "kind" | "name"> & { readonly location?: string };

/** A pasted point as a result: at that point, with the names it has. */
const pointFound = (p: { lat: number; lon: number }, n: NearName | null): Found => ({
  kind: "point",
  name: n?.location ?? n?.town ?? n?.country ?? "",
  ...p,
  ...(n?.town ? { town: n.town } : {}),
  ...(n?.state ? { state: n.state } : {}),
  ...(n?.country ? { country: n.country } : {}),
  ...(n?.countryCode ? { countryCode: n.countryCode } : {}),
});

/** What has the focus now, through the panel's shadow root. */
const activeNow = (): Element | null => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
};

/** A clock time for "resumes at". */
const clockOf = (ms: number): string =>
  new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** No pictures around. */
const NONE: readonly Spot[] = [];

/** Keys for a list drawn from these, each with how many the same came before it. */
const uniqueKeys = (keys: readonly string[]): string[] => {
  const seen = new Map<string, number>();
  return keys.map((k) => {
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return `${k}-${n}`;
  });
};

/** The place picker. */
export const PlacePicker = ({
  spots,
  onHold,
  onDone,
  guesses,
  around = NONE,
  point: at,
}: PlacePickerProps) => {
  const id = useId();
  const reach = useMemo(() => reachable(spots), [spots]);
  const one = reach.length === 1 ? reach[0] : undefined;
  // A spot it opens on is typed in, so its name is asked for and picked like any point.
  const [q, setQ] = useState(at ? `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}` : "");
  // What was found, and for which words: here, or online too.
  const [results, setResults] = useState<{
    readonly for: string;
    readonly places: readonly Found[];
    readonly online: boolean;
  }>({ for: "", places: [], online: false });
  const [offline, setOffline] = useState<{ why: Offline; resumes?: number }>();
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<Found>();
  const [replace, setReplace] = useState(false);
  const [yours, setYours] = useState<readonly Found[]>([]);
  const asked = useRef(0);
  const [land, setLand] = useState<{ key: string; country?: string; countryCode?: string }>({
    key: "",
  });
  // The control that opened the picker gets the focus back when it closes.
  const [opener] = useState(activeNow);
  const root = useRef<HTMLFormElement>(null);
  /** Closes the picker, the focus going back to where it was opened from. */
  const close = (held = false): void => {
    if (root.current) giveBack(backFrom(root.current, opener), undefined, held);
    onDone();
  };

  // The first picture's point is where the pin starts.
  const start = reach.find((s) => s.lat !== undefined && s.lon !== undefined);
  const [pin, setPin] = useState(
    at
      ? { lat: at.lat, lon: at.lon }
      : start
        ? { lat: start.lat as number, lon: start.lon as number }
        : undefined,
  );

  useEffect(() => {
    let live = true;
    void media<{ places: Found[] }>("/places/yours")
      .then((got) => {
        if (live) setYours(got.places.map((p) => ({ ...p, kind: "yours" as const })));
        return got;
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const text = q.trim();
  const point = parsePoint(text);
  const wantsOnline = !point && text.length >= ONLINE_LETTERS;

  // Why the place service didn't answer, and when it will again.
  const noteOffline = (why: Offline | undefined, turn: number): void => {
    if (!why || why === "off") {
      setOffline(why ? { why } : undefined);
      return;
    }
    // Said only while the search it is about is still the one shown.
    const say = (resumes?: number): void => {
      if (turn === asked.current) setOffline({ why, ...(resumes ? { resumes } : {}) });
    };
    void media<{ resumes?: number }>("/places/online")
      .then((o) => say(o.resumes))
      .catch(() => say());
  };
  // Closed, every answer still out is let go.
  useEffect(
    () => () => {
      asked.current += 1;
    },
    [],
  );

  // Results as you type: what is here at once, the place service after a pause; a point, named.
  useEffect(() => {
    const turn = (asked.current += 1);
    if (!text || point === "off") return undefined;
    const answer = (places: readonly Found[], online: boolean): void => {
      if (turn !== asked.current) return;
      setResults({ for: text, places, online });
      setActive(0);
    };
    if (point) {
      void media<{ name: NearName | null }>(`/places/near?lat=${point.lat}&lon=${point.lon}`)
        .then((got) => answer([pointFound(point, got.name)], true))
        .catch(() => answer([pointFound(point, null)], true));
      return undefined;
    }
    const ask = (online: boolean) =>
      media<{ places: Found[]; offline?: Offline }>(
        `/places/search?${new URLSearchParams({ q: text, ...(online ? { online: "1" } : {}) })}`,
      )
        .then((got) => {
          answer(got.places, online);
          if (online && turn === asked.current) noteOffline(got.offline, turn);
          return got;
        })
        // A search here that fails finds nothing; one online that fails leaves what was found here.
        .catch(() => {
          if (!online) answer([], online);
          else if (turn === asked.current)
            setResults((had) => (had.for === text ? { ...had, online: true } : had));
        });
    void ask(false);
    if (!wantsOnline) return undefined;
    const wait = setTimeout(() => void ask(true), ONLINE_PAUSE_MS);
    return () => clearTimeout(wait);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- the words typed are all it asks by
  }, [text]);

  const found = text && results.for === text && point !== "off" ? results.places : [];
  const looking =
    Boolean(text) && point !== "off" && (results.for !== text || (wantsOnline && !results.online));
  const error = point === "off" ? W.notOnEarth : undefined;
  const typed: Found | undefined =
    text && !point && !found.some((f) => f.name.toLowerCase() === text.toLowerCase())
      ? { kind: "typed", name: text, ...pin }
      : undefined;
  const options: readonly Found[] = [...found, ...(typed ? [typed] : [])];
  const album = placesAround(around).slice(0, OFFERED);
  const before = yours.filter((y) => !album.some((a) => a.name === y.name)).slice(0, OFFERED);

  // Picking a result puts the pin at its point, and takes it off for a place with none: the point
  // of the place picked before isn't its own. "Use" keeps the pin where it is.
  const pick = (f: Found): void => {
    setPicked(f);
    if (f.lat !== undefined && f.lon !== undefined) setPin({ lat: f.lat, lon: f.lon });
    else if (f.kind !== "typed") setPin(undefined);
  };
  const choose = picked
    ? { ...picked, ...(pin && picked.kind !== "region" ? pin : {}) }
    : undefined;
  // A place with no country of its own, a name typed or a point on the map, takes the country
  // its pin is in: the place service's, else the outline's.
  const landKey =
    choose && !choose.country && choose.kind !== "region" && pin ? `${pin.lat},${pin.lon}` : "";
  useEffect(() => {
    if (!landKey) return undefined;
    let live = true;
    const [lat, lon] = landKey.split(",");
    void media<{ name: NearName | null; region: string | null }>(
      `/places/near?lat=${lat}&lon=${lon}`,
    )
      .then((got) => {
        const country = got.name?.country ?? got.region ?? undefined;
        if (live)
          setLand({
            key: landKey,
            ...(country ? { country } : {}),
            ...(got.name?.countryCode ? { countryCode: got.name.countryCode } : {}),
          });
        return got;
      })
      // With no answer the place goes without a country: the wait for one ends.
      .catch(() => {
        if (live) setLand({ key: landKey });
      });
    return () => {
      live = false;
    };
  }, [landKey]);
  // The place as it would be set: its own facts, with the country its pin is in when it has none.
  const there = landKey && land.key === landKey ? land : undefined;
  const own = choose ? townOf(choose) : undefined;
  const town: Town | undefined =
    !own || own.country || !there?.country
      ? own
      : {
          ...own,
          country: there.country,
          ...(there.countryCode ? { countryCode: there.countryCode } : {}),
        };
  // Its country is still being looked up: set now, it would go without one.
  const landing = Boolean(landKey) && land.key !== landKey;
  // Two results can share a name and a point (a town found here and online), and two places
  // used before a name: each takes how many like it came first, so no two keys are the same.
  const optionKeys = uniqueKeys(
    options.map((f) => `${f.kind}-${f.name}-${f.lat ?? ""}-${f.lon ?? ""}`),
  );
  const beforeKeys = uniqueKeys(before.map((f) => `y-${f.name}`));
  const keeps = reach.filter(ownGps);
  // Whether the place chosen would move some picture's GPS: it has a point, and not theirs.
  const moves =
    choose?.lat !== undefined && keeps.some((s) => s.lat !== choose.lat || s.lon !== choose.lon);
  const accepts = reach.flatMap((s) => guesses?.get(s.picture.id)?.place?.accept ?? []);

  const set = (): void => {
    if (!town || landing) return;
    onHold(
      placeEdits(reach, town, { replace, keepCountry: !town.country }),
      W.placeSet(townText(town), reach.length),
    );
    // A named place is remembered, so it is found first next time.
    if ((town.location ?? town.town) && town.lat !== undefined && town.lon !== undefined)
      void media("/places/remember", {
        name: town.location ?? town.town,
        lat: town.lat,
        lon: town.lon,
        // The rest of where it is, so it comes back whole when it is picked again.
        // A plain town is remembered as its own town, so it comes back as a town, not a location.
        ...(town.town ? { town: town.town } : {}),
        ...(town.state ? { state: town.state } : {}),
        ...(town.country ? { country: town.country } : {}),
        ...(town.countryCode ? { countryCode: town.countryCode } : {}),
      }).catch(() => undefined);
    close(true);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (!options.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      // Enter that picks a word while composing text is the keyboard's, not the list's.
      e.preventDefault();
      const f = options[active];
      // Enter picks the result the arrows are on; Enter again, on the one picked, sets it.
      if (f && f === picked) set();
      else if (f) pick(f);
    }
  };

  const listId = `${id}-list`;
  const now = one
    ? placeLine(one.picture, {
        guess: guesses?.get(one.picture.id)?.place,
        // A place set in an edit waiting is the person's own, not the file's GPS.
        yours: setByYou(one.picture, PLACE_FACTS),
      })
    : undefined;
  const named = reach.filter((s) => s.location || s.town || s.state || s.country);
  const clearing = placeClearEdits(named, W.clear);
  const placedCount = reach.filter(
    (s) => s.lat !== undefined || s.location || s.town || s.state || s.country,
  ).length;
  // The album's other pictures: not those being placed, whichever copy of them this was given.
  const placing = new Set(reach.map((s) => s.picture.id));
  const context: Pin[] = around
    .filter((s) => s.lat !== undefined && s.lon !== undefined && !placing.has(s.picture.id))
    .slice(0, 300)
    .map((s) => ({ id: s.picture.id, lat: s.lat as number, lon: s.lon as number, kind: "known" }));

  return (
    <form
      ref={root}
      className="tp-act pl-pick"
      aria-label={W.place}
      onSubmit={(e) => {
        e.preventDefault();
        set();
      }}
    >
      <p className="tp-act-head">
        <Icon name="pin" />
        <b>{W.place}</b>
        <span>{one ? one.name : W.pictures(reach.length)}</span>
      </p>
      <p className="pl-now">
        {now ? (
          <>
            <span className="pl-now-k">{W.now}</span>
            <PlaceLabel line={now} whole />
            {now.sourceText ? <span className="pl-src-words">{now.sourceText}</span> : null}
          </>
        ) : (
          W.nowMany(reach.length, placedCount)
        )}
      </p>
      <label className="tp-field" htmlFor={id}>
        <span className="vh">{W.search}</span>
        <Icon name="search" />
        <input
          id={id}
          value={q}
          placeholder={W.search}
          type="search"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the picker opens to be typed in
          autoFocus
          onKeyDown={onKey}
          onChange={(e) => {
            setQ(e.target.value);
            setPicked(undefined);
            const p = parsePoint(e.target.value.trim());
            if (p && p !== "off") setPin(p);
          }}
        />
        {looking ? <span className="pl-looking">{W.looking}</span> : null}
      </label>
      {options.length ? (
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the box above is its combobox: a select can't be typed in
        <div className="pl-results" id={listId} role="listbox" aria-label={W.results}>
          {options.map((f, i) => (
            <div
              key={optionKeys[i]}
              id={`${listId}-${i}`}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the list above
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
            >
              <button
                type="button"
                // The box keeps the keys: the arrows move through the list and Enter picks.
                tabIndex={-1}
                aria-pressed={same(picked, f)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(f)}
              >
                <Icon name={f.kind === "typed" ? "edit" : "pin"} />
                <span>
                  <b>
                    {f.kind === "typed"
                      ? W.use(f.name)
                      : f.name || degreesOf({ lat: f.lat ?? 0, lon: f.lon ?? 0 })}
                  </b>
                  <small>{f.kind === "typed" ? W.useHint : detailOf(f)}</small>
                </span>
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {error ? (
        <p className="tp-error" role="alert">
          {error}
        </p>
      ) : null}
      {!text && (album.length || before.length) ? (
        <div className="pl-offer">
          {album.length ? <p className="pl-offer-k">{W.inAlbum}</p> : null}
          {album.map((f) => (
            <button
              key={`a-${f.name}-${f.country ?? ""}-${f.lat ?? ""}-${f.lon ?? ""}`}
              type="button"
              className={same(picked, f) ? "k-chip on" : "k-chip"}
              onClick={() => pick(f)}
            >
              {[f.name, f.countryCode ?? (f.name === f.country ? undefined : f.country)]
                .filter(Boolean)
                .join(", ")}
            </button>
          ))}
          {before.length ? <p className="pl-offer-k">{W.yours}</p> : null}
          {before.map((f, i) => (
            <button
              key={beforeKeys[i]}
              type="button"
              className={same(picked, f) ? "k-chip on" : "k-chip"}
              onClick={() => pick(f)}
            >
              {f.name}
            </button>
          ))}
        </div>
      ) : null}
      <MiniMap
        point={pin}
        pins={context}
        onPoint={(p) => {
          setPin(p);
          // A point picked on the map with nothing chosen yet is a place of its own, named after.
          if (!picked) setPicked({ kind: "point", name: "", ...p });
        }}
      />
      {choose ? (
        <p className="pl-choice">
          <PlaceLabel line={lineOf({ ...town })} whole />
          {reach.some((s) => !s.files.length) ? <Tip text={TIME_WORDS.siteTown} /> : null}
        </p>
      ) : null}
      {/* Offered only where the place chosen has a point that isn't the GPS's own already. */}
      {keeps.length && choose && choose.kind !== "region" && moves ? (
        <p className="pl-replace">
          <label>
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => setReplace(e.target.checked)}
            />
            {one ? W.replace : W.replaceMany(keeps.length)}
          </label>
          <Tip text={W.replaceTip} />
          {!replace && !one ? (
            <small>
              {W.keeps(
                keeps
                  .slice(0, 2)
                  .map((s) => s.name)
                  .join(", "),
                Math.max(0, keeps.length - 2),
              )}
            </small>
          ) : null}
        </p>
      ) : null}
      {/* Only about a search by words: a point typed, or nothing, asks the service for nothing. */}
      {offline && wantsOnline ? (
        <p className="tp-quiet">
          {offline.why === "off"
            ? W.off
            : offline.why === "limit" && offline.resumes
              ? W.limit(clockOf(offline.resumes))
              : W.offline}
        </p>
      ) : null}
      <p className="tp-act-foot">
        {accepts.length ? (
          <button
            type="button"
            className="tp-btn guess"
            onClick={() => {
              onHold(accepts, W.accepted(accepts.length));
              close(true);
            }}
          >
            <Icon name="check" />
            {W.acceptGuesses(accepts.length)}
          </button>
        ) : null}
        {clearing.length ? (
          <>
            <button
              type="button"
              className="tp-btn"
              onClick={() => {
                onHold(clearing, W.cleared(named.length));
                close(true);
              }}
            >
              {W.clear}
            </button>
            <Tip text={W.clearTip} />
          </>
        ) : null}
        <span className="tp-fsp" />
        <button type="button" className="tp-btn" onClick={() => close()}>
          {W.cancel}
        </button>
        <button
          type="submit"
          className="tp-btn primary"
          disabled={!choose || !reach.length || landing}
          aria-busy={landing}
        >
          {W.set}
        </button>
      </p>
      <p className="pl-credit">{CREDIT}</p>
    </form>
  );
};

/** The place service's credit, as its terms ask. */
const CREDIT = "Place names from GeoNames (CC BY 4.0)";
