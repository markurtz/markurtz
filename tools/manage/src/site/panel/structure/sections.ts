// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's sections as filters over its pictures, as the panel shows them: which section each
 * picture lands in (the first whose rule takes it, else Everything else), how many each rule
 * takes and how many of those an earlier section took first, and a section's rule as chips. The
 * site lays the page out with the same rules (compose.ts), so the panel and the page agree.
 *
 * @module
 */

import { ruleMatches, type ComposeItem } from "@markurtz/content/compose";
import { addAt } from "@markurtz/content/rows";
import { FINGERPRINT, type Rule, type Section } from "@markurtz/content/schema";
import { readPage } from "@markurtz/content/short";
import { PHOTO_ID } from "@markurtz/media-contract/gallery";
import { publicPaths, tagLeaf } from "@markurtz/media-contract/tags";
import type { Picture } from "../../../app/albums/types.ts";
import type { IconName } from "../kit/icons.tsx";
import { GALLERY } from "../../clients/kind.ts";
import type { PageView } from "../api.ts";
import { albumOf, isOff } from "../pictures/model.ts";
import { bodyOf, kindOfPage } from "./PageRows.tsx";
import { SECTIONS } from "./words.ts";

/** A picture's name in its page's document: its number on the site, or a client photo's id. */
export const refOf = (p: Picture): number | string | undefined => {
  const entry = p.cloud?.ref.entry;
  if (entry === undefined) return undefined;
  const n = Number(entry);
  if (Number.isInteger(n) && n > 0) return n;
  return PHOTO_ID.test(entry) ? entry : undefined;
};

/** Whether a page may name a picture not sent yet, by its fingerprint: an album's, a project's. */
export const picksUnsent = (page: PageView): boolean =>
  page.kind === "album" || page.kind === "project";

/**
 * A picture's name in a pick, a section's by hand or a cover: its number on the site, or a client
 * photo's id; else, where the page takes one, its fingerprint, which the send that gives it a
 * number rewrites to that number.
 *
 * @param unsent Whether the page takes a fingerprint (see {@link picksUnsent}).
 */
export const pickOf = (p: Picture, unsent: boolean): number | string | undefined =>
  refOf(p) ??
  (unsent && p.fingerprint !== undefined && FINGERPRINT.test(p.fingerprint)
    ? p.fingerprint
    : undefined);

/**
 * A picture's facts as they will be: its files' (or the cloud's), then the edits held; its facts
 * as the file says them for a picture drawn before the album's read gave it a view.
 */
export const viewOf = (p: Picture): Picture["facts"] =>
  (p.view as Picture["facts"] | undefined) ?? p.facts;

/** A picture as compose() reads it: its time, place, tags and kind, from its facts as they will be. */
export const itemOf = (p: Picture): ComposeItem => {
  const f = viewOf(p);
  const taken = f.taken && `${f.taken.slice(0, 19).replace(" ", "T")}${f.zone ?? ""}`;
  const who = publicPaths(f.who);
  const what = publicPaths(f.what);
  const scene = publicPaths(f.scene);
  return {
    // One not sent yet goes by its fingerprint, as a pick of it is written.
    id: pickOf(p, true) ?? p.id,
    kind: p.cloud?.kind === "video" || p.stack?.files[0]?.kind === "video" ? "film" : "photo",
    ...(taken && { taken }),
    // Its named spot counts as a place too, as the site's own pages match it and as Split by
    // place writes it.
    ...((f.location ?? f.town ?? f.state ?? f.country) !== undefined && {
      place: { name: f.location, town: f.town, state: f.state, country: f.country },
    }),
    ...(p.cloud?.camera !== undefined && { camera: p.cloud.camera }),
    ...(who.length > 0 && { who }),
    ...(what.length > 0 && { what }),
    ...(scene.length > 0 && { scene }),
  };
};

/** A page's sections as the model reads them, each with the body row it starts at. */
export const sectionsOf = (page: PageView): readonly (Section & { readonly n: number })[] => {
  const kind = kindOfPage(page);
  if (!kind) return [];
  const read = readPage(page.doc, kind.shape);
  const sections = (read.page["sections"] ?? []) as Section[];
  return sections.map((s, i) => Object.assign(s, { n: read.where(["sections", i])[1] as number }));
};

/** The album a page's pictures are in: a client gallery's path, else its page path. */
export const albumOfPage = (page: PageView): string =>
  page.kind === GALLERY ? page.address : albumOf(page.folder);

/**
 * Whether a page's body holds its pictures: a kind with pictures of its own, Home aside. Home's
 * pictures are its portrait and page art, so its sections hold words and cards, never pictures.
 */
export const hasPictures = (page: PageView): boolean =>
  page.kind !== "home" && kindOfPage(page)?.media === true;

/**
 * Whether a picture goes on the page: ticked, whether it is on the site already, goes up at the
 * next Publish or is held back for a gap. Files in the attached folders that aren't ticked, and
 * pictures unticked and leaving the site, don't count.
 */
export const onPage = (p: Picture): boolean => !isOff(p);

/**
 * Whether a page's sections keep their place: on a page with pictures laid out by time, where a
 * section's place on the page is its pictures' time, they don't move by hand, from a section's
 * screen or from its card's menu.
 */
export const keepsPlace = (page: PageView): boolean =>
  hasPictures(page) && kindOfPage(page)?.shape.flow === "time";

/** Whether the page hides Everything else. */
export const restHidden = (page: PageView): boolean => page.doc["rest"] === "hidden";

/** The section a picture lands in, by its title (Everything else when none takes it). */
export const sectionOfPicture = (page: PageView): ((p: Picture) => string) => {
  const sections = sectionsOf(page).filter((s) => s.rule);
  return (p) => {
    const item = itemOf(p);
    const s = sections.find((sec) => ruleMatches(sec.rule as Rule, item));
    return s ? (s.title ?? SECTIONS.untitled) : SECTIONS.rest;
  };
};

/** The page's sections by name, in order, then Everything else: as Group by section lists them. */
export const sectionNamesOf = (page: PageView): string[] => [
  ...sectionsOf(page).map((s) => s.title ?? SECTIONS.untitled),
  SECTIONS.rest,
];

/** What a section takes, of a page's pictures. */
export interface Took {
  /** Those that land in it. */
  readonly pictures: readonly Picture[];
  /** How many its rule takes in all. */
  readonly match: number;
  /** How many of those an earlier section took first. */
  readonly earlier: number;
}

/**
 * What each section takes, by its body row, and Everything else (`rest`): the pictures no section
 * took. A written page's sections take only their picks.
 */
export const tookOf = (
  page: PageView,
  pictures: readonly Picture[],
): { readonly sections: ReadonlyMap<number, Took>; readonly rest: readonly Picture[] } => {
  const sections = sectionsOf(page);
  const items = pictures.map((p) => ({ p, item: itemOf(p) }));
  const owner = new Map<Picture, number>();
  const out = new Map<number, Took>();
  for (const s of sections) {
    const taking = s.rule ? items.filter(({ item }) => ruleMatches(s.rule as Rule, item)) : [];
    const mine = taking.filter(({ p }) => !owner.has(p));
    for (const { p } of mine) owner.set(p, s.n);
    out.set(s.n, {
      pictures: mine.map(({ p }) => p),
      match: taking.length,
      earlier: taking.length - mine.length,
    });
  }
  return { sections: out, rest: pictures.filter((p) => !owner.has(p)) };
};

/** One part of a rule as a chip: its icon, its words, and the rule without it. */
export interface RuleChip {
  /** The part's key in the rule, and for a list, the value. */
  readonly key: keyof Rule;
  readonly value?: string;
  readonly icon: IconName;
  readonly words: string;
  /** What a hover says: the part in full. */
  readonly title: string;
}

/** A day or a time, short: `Dec 24`, `Dec 24 14:00`. */
export const shortWhen = (when: string): string => {
  const [day, time] = when.split("T");
  const [y, m, d] = (day as string).split("-");
  if (!m) return y as string;
  const month = new Date(Date.UTC(2000, Number(m) - 1, 1)).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const date = d ? `${month} ${Number(d)}` : `${month} ${y}`;
  return time ? `${date} ${time.slice(0, 5)}` : date;
};

/** The span a rule's from and to give, in words: one day, or from one to the other. */
const spanWords = (from: string | undefined, to: string | undefined): string => {
  if (from !== undefined && to !== undefined)
    return from === to ? shortWhen(from) : SECTIONS.span(shortWhen(from), shortWhen(to));
  return from !== undefined ? SECTIONS.from(shortWhen(from)) : SECTIONS.to(shortWhen(to ?? ""));
};

/** Chip groups of a rule, by key, with the words their hover starts with. */
const RULE_LISTS: readonly { key: keyof Rule; icon: IconName; what: string }[] = [
  { key: "places", icon: "pin", what: SECTIONS.place },
  { key: "who", icon: "tag", what: SECTIONS.who },
  { key: "what", icon: "tag", what: SECTIONS.what },
  { key: "scene", icon: "tag", what: SECTIONS.scene },
  { key: "camera", icon: "camera", what: SECTIONS.camera },
];

/** A rule as chips: its span, each place and tag, its kind, and its picks. */
export const chipsOf = (rule: Rule | undefined): RuleChip[] => {
  if (!rule) return [];
  const chips: RuleChip[] = [];
  if (rule.from !== undefined || rule.to !== undefined) {
    const words = spanWords(rule.from, rule.to);
    chips.push({ key: "from", icon: "clock", words, title: `${SECTIONS.when}: ${words}` });
  }
  for (const { key, icon, what } of RULE_LISTS)
    for (const value of (rule[key] as readonly string[] | undefined) ?? [])
      chips.push({ key, value, icon, words: tagLeaf(value), title: `${what}: ${value}` });
  if (rule.kind !== undefined) {
    const words = rule.kind === "film" ? SECTIONS.films : SECTIONS.photos;
    chips.push({ key: "kind", icon: rule.kind === "film" ? "film" : "image", words, title: words });
  }
  if (rule.items?.length) {
    const words = SECTIONS.picked(rule.items.length);
    chips.push({ key: "items", icon: "check", words, title: SECTIONS.pickedTitle });
  }
  return chips;
};

/** How Everything else splits into sections: one a day, or one a place. */
export type SplitBy = "day" | "place";

/** The day a picture was taken, or the most exact place it was taken in. */
const splitKey = (by: SplitBy, p: Picture): string | undefined => {
  const f = viewOf(p);
  return by === "day" ? f.taken?.slice(0, 10) : (f.location ?? f.town ?? f.state ?? f.country);
};

/**
 * The sections that split a page's Everything else, one for each day of its pictures (or place of
 * those on the site), in the order they were taken, each titled with its day (or place) to rename later.
 * A picture with no day (or place) stays in Everything else.
 *
 * @returns The rows to add, none when the pictures left hold fewer than two days (or places).
 */
export const splitRows = (rest: readonly Picture[], by: SplitBy): Record<string, unknown>[] => {
  const keys = new Map<string, string>();
  // A place the site's checks know only from its pictures on the site; a day needs none.
  for (const p of rest
    .filter((x) => by === "day" || refOf(x) !== undefined)
    .toSorted((a, b) => (viewOf(a).taken ?? "").localeCompare(viewOf(b).taken ?? ""))) {
    const key = splitKey(by, p);
    if (key !== undefined && !keys.has(key)) keys.set(key, viewOf(p).taken ?? "");
  }
  if (keys.size < 2) return [];
  return [...keys.keys()].map((key) =>
    by === "day"
      ? { section: shortWhen(key), from: key, to: key }
      : { section: key, places: [key] },
  );
};

/** Where new sections go on a page: after its last row, before any its kind keeps at the end. */
export const endOf = (page: PageView): number => {
  const kind = kindOfPage(page);
  const body = bodyOf(page);
  return kind ? addAt(kind, body) : body.length;
};
