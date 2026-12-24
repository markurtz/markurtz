// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace's sums, which draw nothing: each picture's state (its tick, where it
 * lives, how it stands against the site and what it needs), and the views' shared bar (group by,
 * sort, filter and search) applied to a page's pictures.
 *
 * Nothing is ordered by hand: the order a view shows is the sort's, inside the group's.
 *
 * @module
 */

import { parseItemPath } from "@markurtz/media-contract/records";
import type { Picture } from "../../../app/albums/types.ts";
import type { Lives, Syncing } from "../kit/parts.tsx";
import { nameOf } from "./model.ts";
import { degrees } from "../places/names.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** How the views group pictures. Section needs the page's sections. */
export type GroupBy = "day" | "section" | "place" | "camera" | "none";

/** How the views sort pictures inside a group. */
export type SortBy = "time" | "name" | "rating" | "state";

/** The three views: List, Grid, and Time and place. */
export type ViewName = "list" | "grid" | "time";

/** A state the views can show alone. */
export type StateShown = "ticked" | "off" | "new" | "changed" | "blocked" | "mac" | "site";

/** What the views show: every picture, or those that pass each filter set. */
export interface Shown {
  readonly state?: StateShown;
  /** Only pictures with something to check: a gap, or a best guess not yet accepted. */
  readonly check?: boolean;
  /** Only pictures with this tag, as stored: `what|Penguins`. */
  readonly tag?: string;
  readonly camera?: string;
  readonly search?: string;
}

/** What the bar holds: the view, its group and sort, and the filters. */
export interface BarState {
  readonly view: ViewName;
  readonly group: GroupBy;
  readonly sort: SortBy;
  readonly shown: Shown;
}

/** The bar as a page's pictures first show. */
export const FIRST_BAR: BarState = { view: "list", group: "day", sort: "time", shown: {} };

/** What a picture lacks that the site needs, in the bar's words: time, zone, place, words. */
export type Need = "time" | "zone" | "place" | "words";

/** A picture's state, as its row and tile show it. */
export interface PictureState {
  /** Whether it goes on the site. */
  readonly on: boolean;
  /** Why it is left off, when it is. */
  readonly offWhy?: string;
  /** Whether the tick can change here: a picture with no files here can't be left off. */
  readonly canTick: boolean;
  /** Left out by the Include rule: ticked, it goes on its folder's take list. */
  readonly ruled?: true;
  readonly lives: Lives;
  readonly sync?: Syncing;
  /** What it needs before it can go up, when it is blocked. */
  readonly syncWhy?: string;
  /** Its few words at a glance, beside or under it; the hover has syncWhy whole. */
  readonly syncWord?: string;
  readonly needs: readonly Need[];
}

/** The pages whose pictures need no time or place: Home's own, a talk's, a post's. */
const UNPLACED = new Set(["home", "talk", "post"]);

/** Whether a page's pictures need a time and a place to go up. */
export const needsPlace = (album: string): boolean => {
  if (album === "home") return false;
  const at = parseItemPath(album);
  return !at || !UNPLACED.has(at.kind);
};

/** What a picture lacks that the site needs, as the sync's checks name it. */
export const needsOf = (p: Picture, placed: boolean, wantsAlt: boolean): Need[] => {
  const f = p.facts;
  return [
    ...(placed && !f.taken ? (["time"] as const) : []),
    ...(placed && f.taken && !f.zone ? (["zone"] as const) : []),
    ...(placed && !f.town && !f.country ? (["place"] as const) : []),
    ...(wantsAlt && !f.alt ? (["words"] as const) : []),
  ];
};

const LIVES: Readonly<Record<Picture["where"], Lives>> = {
  both: "both",
  local: "mac",
  cloud: "site",
};

/** How a page's pictures are judged: its album, and what it asks of each picture. */
export interface Judge {
  readonly album: string;
  readonly placed: boolean;
  readonly wantsAlt: boolean;
}

/**
 * The sync's reasons for a block that the panel works out itself from the facts as they will be
 * (held edits and accepted guesses applied): a time, its zone, a place and the words.
 */
const GAP_REASONS: Readonly<Record<string, Need>> = {
  "no time": "time",
  "no time zone": "zone",
  "no place": "place",
  "no alt text": "words",
};

/** A reason the sync gives that the facts don't settle, in the panel's words. */
const reasonWords = (why: string): string =>
  why.startsWith("no release for ") ? W.needsRelease(why.slice("no release for ".length)) : why;

/** A reason the sync gives, as a few words at a glance; its full words are on the hover. */
const reasonShort = (why: string): string =>
  why.startsWith("no release for ")
    ? W.needsReleaseShort
    : /^needs (an|a JPEG) export/u.test(why)
      ? W.needsExport
      : W.blocked;

/**
 * A blocked picture's word at a glance, short enough for a tile: "Needs a place", "Needs a place
 * +2", "Needs an export +2".
 */
export const blockedShort = (needs: readonly Need[], others: readonly string[]): string => {
  // What typing can't fix comes first: a RAW still needs its export once its place is filled.
  const all = [...others.map(reasonShort), ...needs.map((x) => W.needsOne(W.need[x]))];
  return W.blockedShort(all[0] ?? W.blocked, Math.max(all.length - 1, 0));
};

/**
 * The sync's reasons for holding a picture back, in the panel's one wording: "Needs a place and
 * words", "Needs a release for Ana".
 */
export const blockWords = (reasons: readonly string[]): string => {
  const needs = reasons.flatMap((r) => (r in GAP_REASONS ? [GAP_REASONS[r] as Need] : []));
  return [
    ...(needs.length ? [W.needsWords(needs.map((x) => W.need[x]))] : []),
    ...reasons.filter((r) => !(r in GAP_REASONS)).map(reasonWords),
  ].join("; ");
};

/**
 * A picture's state: its tick, where it lives, how it stands against the site, and what it needs.
 * A picture that would go up but lacks what the site needs is blocked, and says what it needs.
 * It is judged on what it will be: the sync's own gaps are read from the files, which get the
 * held edits only at Publish, so those are worked out here from the facts shown instead.
 */
export const stateOf = (p: Picture, { album, placed, wantsAlt }: Judge): PictureState => {
  const standing = p.stack?.standings.find((s) => s.to === album);
  const ruled = standing?.status === "not selected";
  const on = p.outOf === undefined && !ruled && p.mark !== "leaving";
  // A picture left off needs nothing: it doesn't go up.
  const needs = on ? needsOf(p, placed, wantsAlt) : [];
  const syncBlocks = standing?.status === "blocked";
  const others = syncBlocks ? (standing.why ?? []).filter((w) => !(w in GAP_REASONS)) : [];
  // Blocked by the sync for gaps alone: once filled, it goes as new, or as a change to the site's.
  const mark = p.mark ?? (syncBlocks ? (p.where === "local" ? "new" : "changed") : undefined);
  const goes = on && (mark === "new" || mark === "changed");
  const blocked =
    goes && (needs.length > 0 || others.length > 0 || (syncBlocks && !standing.why?.length));
  const sync: Syncing | undefined = blocked
    ? "blocked"
    : mark === "new"
      ? "new"
      : mark === "changed"
        ? "changed"
        : undefined;
  const offWhy = on
    ? undefined
    : W.offWhy[p.mark === "leaving" ? "leaving" : ruled ? "rule" : (p.outOf ?? "skip")];
  const why = [
    ...(needs.length ? [W.needsWords(needs.map((x) => W.need[x]))] : []),
    ...others.map(reasonWords),
  ].join("; ");
  return {
    on,
    ...(offWhy ? { offWhy } : {}),
    canTick: p.stack !== undefined && p.outOf !== "kind" && p.outOf !== "folder",
    ...(ruled ? { ruled } : {}),
    lives: LIVES[p.where],
    ...(sync ? { sync } : {}),
    ...(blocked && why ? { syncWhy: why, syncWord: blockedShort(needs, others) } : {}),
    needs,
  };
};

/** The facts a picture's time is. */
export const TIME_FACTS = ["taken", "zone"] as const;

/**
 * Whether the person set some of these facts in an edit waiting: the facts shown differ from its
 * own files'. A picture the site alone has can't say, so it reads as not.
 */
export const setByYou = (p: Picture, facts: readonly string[]): boolean => {
  const own = p.stack?.facts as unknown as Readonly<Record<string, unknown>> | undefined;
  if (!own) return false;
  const now = p.facts as unknown as Readonly<Record<string, unknown>>;
  return facts.some((f) => own[f] !== now[f]);
};

/** A picture's words: its alt text, which is its caption too unless it has one of its own. */
export const wordsOf = (p: Picture): string => p.facts.alt ?? "";

/** A picture's place, in words: its town, else its state, then its country; short, the first alone. */
export const placeOf = (p: Picture, short = false): string => {
  const { town, state, country, lat, lon } = p.facts;
  const all = [town ?? state, country].filter(Boolean);
  // A point no town is named for reads as its degrees.
  if (!all.length) return lat === undefined || lon === undefined ? "" : degrees({ lat, lon });
  return (short ? all.slice(0, 1) : all).join(", ");
};

/** A picture's camera, as its file names it. */
export const cameraOf = (p: Picture): string | undefined =>
  p.stack?.gear?.find((g) => g.kind === "camera")?.name ?? p.stack?.camera;

/** A picture's camera and lens, as Toolkit names them. */
export const gearOf = (p: Picture): string => (p.stack?.gear ?? []).map((g) => g.name).join(" · ");

/** A picture's tags, each group's leaf names in order: Who, What, Scene. */
export const tagsOf = (
  p: Picture,
): { group: "who" | "what" | "scene"; tag: string; name: string }[] =>
  (["who", "what", "scene"] as const).flatMap((group) =>
    p.facts[group].map((tag) => ({ group, tag, name: tag.split("|").at(-1) ?? tag })),
  );

/**
 * A picture's time, as the views show it: `Dec 24, 10:18 −03:00` whole, `10:18 −03:00` where its
 * day shows already, or `10:18` short.
 */
export const timeOf = (p: Picture, how: "whole" | "zone" | "short" = "whole"): string => {
  const taken = p.facts.taken;
  if (!taken) return "";
  const [day = "", clock = ""] = taken.split(" ");
  const hm = clock.slice(0, 5);
  if (how === "short") return hm;
  if (how === "zone")
    return `${hm}${p.facts.zone ? ` ${p.facts.zone.replace("-", "\u2212")}` : ""}`;
  const [y, m, d] = day.split(/[:-]/).map(Number);
  const date =
    y && m && d
      ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        })
      : day;
  const zone = p.facts.zone ? ` ${p.facts.zone.replace("-", "\u2212")}` : "";
  return `${date}, ${hm}${zone}`;
};

/** Whether a picture passes the filters. */
export const passes = (
  p: Picture,
  s: PictureState,
  shown: Shown,
  toCheck: (p: Picture) => boolean,
): boolean => {
  const st = shown.state;
  if (st === "ticked" && !s.on) return false;
  if (st === "off" && s.on) return false;
  if ((st === "new" || st === "changed" || st === "blocked") && s.sync !== st) return false;
  if ((st === "mac" || st === "site") && s.lives !== st) return false;
  if (shown.check && !s.needs.length && !toCheck(p)) return false;
  if (shown.tag) {
    const [group = "", ...rest] = shown.tag.split("|");
    const tags = (p.facts as unknown as Record<string, readonly string[] | undefined>)[group] ?? [];
    if (!tags.includes(rest.join("|"))) return false;
  }
  if (shown.camera && cameraOf(p) !== shown.camera) return false;
  const q = shown.search?.trim().toLowerCase();
  if (q) {
    const hay = [
      nameOf(p),
      wordsOf(p),
      p.facts.caption,
      placeOf(p),
      ...tagsOf(p).map((t) => t.name),
      cameraOf(p),
    ]
      .filter(Boolean)
      .join("\n")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
};

/** A state's weight in the State sort: what needs you first. */
const STATE_RANK = (s: PictureState): number =>
  s.sync === "blocked"
    ? 0
    : s.needs.length
      ? 1
      : s.sync === "new"
        ? 2
        : s.sync === "changed"
          ? 3
          : s.on
            ? 4
            : 5;

/** The pictures in the sort's order; ties keep the order they came in (time). */
export const sorted = <T extends { readonly picture: Picture; readonly state: PictureState }>(
  items: readonly T[],
  sort: SortBy,
): T[] => {
  const key = (x: T): string | number => {
    if (sort === "name") return nameOf(x.picture).toLowerCase();
    if (sort === "rating") return -(x.picture.facts.rating ?? 0);
    if (sort === "state") return STATE_RANK(x.state);
    return x.picture.facts.taken ?? "\uffff";
  };
  return items
    .map((x, i) => ({ x, i, k: key(x) }))
    .toSorted((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map((y) => y.x);
};

/** A group of pictures, as the views head it. */
export interface Grouped<T> {
  readonly key: string;
  readonly title: string;
  /** A second word for the head: a day's place. */
  readonly more?: string;
  readonly items: readonly T[];
}

/** A day as a group head says it: `Dec 24`. */
const dayWords = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  return y && m && d
    ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : day;
};

/** The places a run of pictures is at, most first, for a day's head. */
const mostPlace = (pictures: readonly Picture[]): string | undefined => {
  const counts = new Map<string, number>();
  for (const p of pictures) {
    const at = p.facts.town ?? p.facts.state;
    if (at) counts.set(at, (counts.get(at) ?? 0) + 1);
  }
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
};

/**
 * The pictures in their groups, each group's in the sort's order. Groups go by time (a day, or the
 * first picture of a place or a camera); a section's in the order the page has them; what has no
 * day, place or camera comes last.
 */
export const groupsOf = <T extends { readonly picture: Picture; readonly state: PictureState }>(
  items: readonly T[],
  group: GroupBy,
  sort: SortBy,
  sectionOf?: (p: Picture) => string,
  sectionOrder?: readonly string[],
): Grouped<T>[] => {
  if (group === "none") return [{ key: "all", title: W.allPictures, items: sorted(items, sort) }];
  const keyOf = (p: Picture): string => {
    if (group === "day") return p.day ?? p.facts.taken?.slice(0, 10).replaceAll(":", "-") ?? "";
    if (group === "place") return placeOf(p);
    if (group === "camera") return cameraOf(p) ?? "";
    return sectionOf?.(p) ?? "";
  };
  const byKey = new Map<string, T[]>();
  for (const x of items) {
    const k = keyOf(x.picture);
    byKey.set(k, [...(byKey.get(k) ?? []), x]);
  }
  const firstTime = (xs: readonly T[]): string =>
    xs.reduce((m, x) => {
      const t = x.picture.facts.taken ?? "\uffff";
      return t < m ? t : m;
    }, "\uffff");
  const keys = [...byKey.keys()].toSorted((a, b) => {
    if (!a) return 1;
    if (!b) return -1;
    if (group === "section" && sectionOrder)
      return sectionOrder.indexOf(a) - sectionOrder.indexOf(b);
    if (group === "day") return a < b ? -1 : 1;
    const ta = firstTime(byKey.get(a) ?? []);
    const tb = firstTime(byKey.get(b) ?? []);
    return ta < tb ? -1 : ta > tb ? 1 : a.localeCompare(b);
  });
  return keys.map((k, i) => {
    const xs = byKey.get(k) ?? [];
    const more = group === "day" && k ? mostPlace(xs.map((x) => x.picture)) : undefined;
    const head: Grouped<T> = {
      key: k || "\u0000none",
      title: k
        ? group === "day"
          ? W.dayN(i + 1, dayWords(k))
          : k
        : W.noGroup[group as Exclude<GroupBy, "none">],
      items: sorted(xs, sort),
    };
    return more ? Object.assign(head, { more }) : head;
  });
};

/** The cameras among some pictures, most pictures first. */
export const camerasOf = (pictures: readonly Picture[]): string[] => {
  const counts = new Map<string, number>();
  for (const p of pictures) {
    const c = cameraOf(p);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts].toSorted((a, b) => b[1] - a[1]).map(([c]) => c);
};

/** The tags among some pictures, as stored, by group then name. */
export const allTagsOf = (pictures: readonly Picture[]): string[] =>
  [...new Set(pictures.flatMap((p) => tagsOf(p).map((t) => `${t.group}|${t.tag}`)))].toSorted();

/** A value filled for you, or a best guess, as the Time and place view works them out. */
export type Guess = import("../places/guesses.ts").Guessed;

/** A picture's place and time as filled for you, by picture id. */
export type Guesses = ReadonlyMap<string, import("../places/guesses.ts").Guesses>;

/** Whether a picture has a best guess to check. */
export const guessed = (guesses: Guesses, p: Picture): boolean => {
  const g = guesses.get(p.id);
  return g?.place?.how === "guess" || g?.time?.how === "guess";
};
