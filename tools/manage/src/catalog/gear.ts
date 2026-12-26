// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The cameras and lenses Toolkit lists (the gear rows of src/content/toolkit/page.yaml), so a
 * photo's record names its gear as Toolkit does, and sync adds a camera or lens Toolkit doesn't
 * list yet. A new Canon body joins the Cameras row's group for its maker, an action camera the
 * Action and 360 group, and a Canon lens the Lenses row's group for its range: Wide (16 mm or
 * wider), Telephoto (100 mm or longer at its wide end), APS-C (RF-S and EF-S) or Standard. Gear with
 * no such home, such as a phone, is only listed, with what to add by hand.
 *
 * @module
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Document, isMap, isSeq, parseDocument, type YAMLMap } from "yaml";
import { gearId, gearKey, gearName } from "@markurtz/media-contract/gear";
import { headingId } from "@markurtz/content/short";
import { andList } from "../shared/words.ts";
import { contentDir } from "../shared/site.ts";
import { writeYaml } from "../shared/yaml.ts";

/** What a photo was taken with, as its record names it. */
export interface Shot {
  readonly camera?: string | undefined;
  readonly lens?: string | undefined;
}

/** Gear sync found that Toolkit doesn't list: where it went, or why it didn't. */
export interface NewGear {
  /** Its name, as Toolkit now lists it. */
  readonly name: string;
  /** Where it went, such as `Lenses › Telephoto`; none when it has no home there. */
  readonly to?: string | undefined;
}

const file = (): string => join(contentDir(), "toolkit", "page.yaml");

/** Toolkit's page as a document, which keeps its comments and quotes when written back. */
const open = (): Document => parseDocument(readFileSync(file(), "utf8"));

/** One item of a gear row, as Toolkit reads it. */
interface ItemFacts {
  readonly name: string;
  readonly exif?: readonly string[];
}

/** A gear row of Toolkit's page, as plain values: its link, its name and its groups. */
interface CardFacts {
  readonly id: string;
  readonly name: string;
  readonly groups: readonly { readonly name: string; readonly items: readonly ItemFacts[] }[];
}

/** An item as a gear row writes it: a name, `name: why`, or `name: { why, exif }`. */
const itemOf = (item: unknown): ItemFacts => {
  if (typeof item === "string") return { name: item };
  const [name, about] = Object.entries(item as Record<string, unknown>)[0] as [string, unknown];
  const exif = (about as { exif?: string[] } | null)?.exif;
  return exif ? { name, exif } : { name };
};

/** A gear row's link: its own id, or one made from its name as a section's is. */
const rowId = (row: Record<string, unknown>): string =>
  typeof row["id"] === "string" ? row["id"] : headingId(String(row["gear"]));

const cardsOf = (doc: Document): CardFacts[] =>
  ((doc.toJS() as { body?: Record<string, unknown>[] } | null)?.body ?? [])
    .filter((row) => typeof row["gear"] === "string")
    .map((row) => ({
      id: rowId(row),
      name: String(row["gear"]),
      groups: [
        ...Object.entries((row["groups"] ?? {}) as Record<string, unknown[]>),
        ...(Array.isArray(row["past"]) ? [["past", row["past"]] as const] : []),
      ].map(([name, items]) => ({ name, items: items.map(itemOf) })),
    }));

/**
 * Toolkit's names for its gear, by key: each item's name, and its `exif` names too.
 *
 * @returns Toolkit's name, by gearKey.
 */
export const toolkitNames = (doc: Document = open()): ReadonlyMap<string, string> =>
  new Map(
    cardsOf(doc).flatMap((c) =>
      c.groups.flatMap((g) =>
        g.items.flatMap((it) =>
          [it.name, ...(it.exif ?? [])].map((n): [string, string] => [gearKey(n), it.name]),
        ),
      ),
    ),
  );

/**
 * Toolkit's names for its gear in a content folder, as pairs of key and name, in Toolkit's order:
 * none when it has no Toolkit page.
 *
 * @param content The content folder.
 */
export const toolkitNamesIn = (content: string): [string, string][] => {
  const at = join(content, "toolkit", "page.yaml");
  return existsSync(at) ? [...toolkitNames(parseDocument(readFileSync(at, "utf8")))] : [];
};

/** Toolkit's page ids for its gear, by key: each item's name, and its `exif` names too. */
const toolkitIds = (doc: Document): Map<string, string> => {
  const ids = new Map<string, string>();
  for (const c of cardsOf(doc))
    for (const g of c.groups)
      for (const it of g.items)
        for (const n of [it.name, ...(it.exif ?? [])])
          if (!ids.has(gearKey(n))) ids.set(gearKey(n), gearId(c.id, it.name));
  return ids;
};

/** Toolkit's page ids, read again when the site or its toolkit file changes. */
let idsCached:
  | { readonly path: string; readonly at: number; readonly ids: ReadonlyMap<string, string> }
  | undefined;

/**
 * Where Toolkit's page shows a camera or lens, by any name it goes by.
 *
 * @returns The item's id on the page, or nothing for gear Toolkit doesn't list.
 */
export const toolkitId = (raw: string): string | undefined => {
  const path = file();
  const at = existsSync(path) ? statSync(path).mtimeMs : 0;
  if (idsCached?.path !== path || idsCached.at !== at)
    idsCached = { path, at, ids: at ? toolkitIds(open()) : new Map<string, string>() };
  return idsCached.ids.get(gearKey(raw));
};

/**
 * A camera's or lens's name for a record: Toolkit's, when it lists the gear, else the name spelled
 * out (gearName) as sync would add it there, so a record says the same before and after the run
 * that adds it.
 */
export const nameFor = (names: ReadonlyMap<string, string>, raw: string): string =>
  names.get(gearKey(raw)) ?? gearName(raw).replace(/^Canon /, "");

/** Toolkit's names, read once for each site (a run that adds gear reads them again). */
let cached: { readonly dir: string; readonly names: ReadonlyMap<string, string> } | undefined;

/** The site's Toolkit names, read again when the site changes. */
const siteNames = (): ReadonlyMap<string, string> => {
  const dir = contentDir();
  if (cached?.dir !== dir)
    cached = { dir, names: existsSync(file()) ? toolkitNames() : new Map<string, string>() };
  return cached.names;
};

/**
 * A camera's or lens's name for a record, by the site's own Toolkit.
 *
 * @param raw The name the photo gives, if any.
 * @returns Toolkit's name for it, or the name spelled out.
 */
export const recordName = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const names = siteNames();
  // Gear Toolkit doesn't list yet keeps the first spelling met, as Toolkit will once it's added.
  const name = nameFor(names, raw);
  if (!names.has(gearKey(raw))) (names as Map<string, string>).set(gearKey(raw), name);
  return name;
};

/**
 * Editing software as a record names it: Toolkit's name when it lists it (its own or an `exif`
 * one), else the name the file gives without its version and platform, so "Adobe Photoshop
 * Lightroom Classic 14.1 (Macintosh)" is Toolkit's Adobe Lightroom.
 *
 * @param raw The software the file names, if any.
 * @returns Its name for the record.
 */
export const softwareName = (raw: string | undefined): string | undefined => {
  const bare = raw
    ?.replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/(?:\s+v?\d[\w.]*)+$/i, "")
    .trim();
  if (!bare) return undefined;
  const names = siteNames();
  return names.get(gearKey(bare)) ?? bare;
};

const ACTION = /^(gopro|insta360|dji|osmo)\b/i;

/**
 * Where on Toolkit a new camera or lens goes: its card's id and its group's name.
 *
 * @param kind Whether it is a camera or a lens.
 * @param name Its name, spelled out, with its maker in front when it has one.
 * @returns The card and group, or undefined when it has no home there.
 */
export const homeOf = (
  kind: "camera" | "lens",
  name: string,
): { card: string; group: string } | undefined => {
  if (kind === "camera") {
    if (ACTION.test(name)) return { card: "cameras", group: "Action and 360" };
    // A Canon body, named with its maker or (with no Make tag) as just its EOS model.
    const maker = /^(canon )?eos /i.test(name) || /^canon /i.test(name) ? "Canon" : undefined;
    return maker && { card: "cameras", group: `${maker} bodies` };
  }
  const lens = name.replace(/^canon /i, "");
  if (!/^(RF|EF)/.test(lens)) return undefined;
  // RF-S, EF-S and EF-M lenses cover the smaller sensor, whatever their length.
  if (/^(RF-S|EF-S|EF-M)/.test(lens)) return { card: "lenses", group: "APS-C" };
  const wide = Number(/^[A-Z-]+\s*(\d+)/.exec(lens)?.[1]);
  // With no focal length of its own (an extender, an adapter) it is no lens to file by length.
  if (!Number.isFinite(wide)) return undefined;
  if (wide <= 16) return { card: "lenses", group: "Wide" };
  return { card: "lenses", group: wide >= 100 ? "Telephoto" : "Standard" };
};

const mapsIn = (node: unknown): YAMLMap[] =>
  isSeq(node) ? node.items.filter((n): n is YAMLMap => isMap(n)) : [];

/** The items of a gear row's group, where the page has that row and group. */
const groupItems = (doc: Document, card: string, group: string) => {
  for (const row of mapsIn(doc.get("body")))
    if (
      typeof row.get("gear") === "string" &&
      rowId(row.toJSON() as Record<string, unknown>) === card
    ) {
      const groups = row.get("groups");
      const items = isMap(groups) ? groups.get(group) : undefined;
      if (isSeq(items)) return items;
    }
  return undefined;
};

const CARD_NAMES: Record<string, string> = { cameras: "Cameras", lenses: "Lenses" };

/**
 * The cameras and lenses photos name that Toolkit doesn't list, each added to its home there.
 *
 * @param shots What each photo was taken with, as its record names it.
 * @param dry Only say what would be added.
 * @returns The new gear, in the order it was found.
 */
export const learnGear = (shots: readonly Shot[], dry: boolean): NewGear[] => {
  // A site with no Toolkit file only hears of its gear.
  const doc = existsSync(file()) ? open() : new Document({});
  const known = new Set(toolkitNames(doc).keys());
  const fresh: NewGear[] = [];
  const seen = (kind: "camera" | "lens", raw: string | undefined): void => {
    if (!raw || known.has(gearKey(raw))) return;
    known.add(gearKey(raw));
    // Its home is found by its full name (the maker says a Canon body); it is written as records
    // name it, without the maker, as Toolkit's Canon cards name it once.
    const home = homeOf(kind, gearName(raw));
    const items = home && groupItems(doc, home.card, home.group);
    const shown = recordName(raw) as string;
    if (!home || !items) {
      fresh.push({ name: shown });
      return;
    }
    items.items.push(doc.createNode(shown));
    fresh.push({ name: shown, to: `${CARD_NAMES[home.card]} › ${home.group}` });
  };
  for (const s of shots) {
    seen("camera", s.camera);
    seen("lens", s.lens);
  }
  if (!dry && fresh.some((f) => f.to)) {
    writeYaml(file(), doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
    cached = undefined;
  }
  return fresh;
};

/** Gear Toolkit lacks, by kind: a suggestion to add it, beside the album that names it. */
export interface GearSuggestion extends NewGear {
  readonly kind: "camera" | "lens";
}

/** The cameras and lenses some photos name that Toolkit lacks, each with where it would go. */
export const gearToSuggest = (shots: readonly Shot[]): GearSuggestion[] => [
  ...learnGear(
    shots.map((s) => ({ camera: s.camera })),
    true,
  ).map((g): GearSuggestion => Object.assign(g, { kind: "camera" as const })),
  ...learnGear(
    shots.map((s) => ({ lens: s.lens })),
    true,
  ).map((g): GearSuggestion => Object.assign(g, { kind: "lens" as const })),
];

/**
 * Adds one camera or lens to its home on Toolkit, as accepting its suggestion does.
 *
 * @returns Where it went, or none when Toolkit has no home for it (it is then added by hand).
 */
export const acceptGear = (kind: "camera" | "lens", name: string): NewGear | undefined =>
  learnGear([kind === "camera" ? { camera: name } : { lens: name }], false)[0];

/** Gear Toolkit lacks, in a line of a run's output: where it would go, or the line to add by hand. */
export const newGearText = (g: NewGear): string =>
  g.to
    ? `${g.name} (Toolkit's ${g.to} could list it)`
    : `${g.name} (not on Toolkit: add "${g.name}" to a group of its gear row, or its name as \`exif\` on the item it is)`;

/** The names that come up, most used first, then in the order they came. */
const byUse = (names: readonly (string | undefined)[]): string[] => {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1]).map(([n]) => n);
};

/**
 * An album's camera and lenses facts, from its photos: each named once, the most used first.
 *
 * @param shots What each of its files was taken with.
 * @returns The facts, or none of a kind no file names.
 */
export const albumGear = (shots: readonly Shot[]): { camera?: string; lenses?: string } => {
  // A file a partial run left alone may still carry the name its camera wrote.
  const cameras = byUse(shots.map((s) => recordName(s.camera)));
  const lenses = byUse(shots.map((s) => recordName(s.lens)));
  return {
    ...(cameras.length ? { camera: andList(cameras) } : {}),
    ...(lenses.length ? { lenses: andList(lenses) } : {}),
  };
};
