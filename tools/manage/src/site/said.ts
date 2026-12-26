// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a change to a page's pictures or to the site's settings is, in the terms the panel shows
 * it, not in files: pictures added or taken off, words, places or times set on some pictures, a
 * tag new in the site's list. Read from a media record or site.yaml as live has it and as it is
 * here; each says which pictures (by file number and name) or which list it touched, so the line
 * that shows it can undo just that.
 *
 * A record's picture is matched across the two sides by its file number, which a picture keeps
 * for good.
 *
 * @module
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix, sep } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { SITE_NAME } from "@markurtz/content/site";
import { folderOfRecord, pathOfFolder } from "@markurtz/media-contract/records";
import { recordText } from "../catalog/records.ts";
import { tickAsUndone } from "../sync/ticked.ts";
import { InputError } from "../shared/job.ts";
import { writeYaml } from "../shared/yaml.ts";
import { StaleError } from "./document.ts";
import { stampOf } from "./files.ts";
import { writeSettings } from "./settings.ts";
import { isRecord } from "@markurtz/content/guards";

/** What part of a picture an edit touched, as the panel groups them. */
export type Aspect = "words" | "place" | "time" | "tags" | "gear" | "credit" | "copy" | "draft";

/** A record's picture fields by the part of the picture they are. */
const ASPECT_OF: Readonly<Record<string, Aspect>> = {
  alt: "words",
  title: "words",
  caption: "words",
  headline: "words",
  place: "place",
  taken: "time",
  tags: "tags",
  camera: "gear",
  lens: "gear",
  exposure: "gear",
  software: "gear",
  creator: "credit",
  credit: "credit",
  copyright: "credit",
  license: "credit",
  release: "credit",
  draft: "draft",
};

/** The order the parts are said in. */
const ASPECTS = [
  "words",
  "place",
  "time",
  "tags",
  "gear",
  "credit",
  "draft",
  "copy",
] as const satisfies readonly Aspect[];

/** One change in a page's pictures or the site's settings, as Changes says it. */
export type Said =
  | {
      /** Pictures put on the page, or taken off it. */
      readonly kind: "pictures";
      readonly how: "added" | "removed";
      readonly ns: readonly number[];
      readonly names: readonly string[];
    }
  | {
      /** One part set or changed on some pictures. */
      readonly kind: "aspect";
      readonly aspect: Aspect;
      readonly ns: readonly number[];
      readonly names: readonly string[];
      /** What they all have now, when they agree: a place's name, a draft's state. */
      readonly to?: string;
    }
  | {
      /** A list in the settings that gained or lost values: a tag new in the site's list. */
      readonly kind: "list";
      readonly path: readonly string[];
      readonly added: readonly string[];
      readonly removed: readonly string[];
    }
  | {
      /** Any other setting. */
      readonly kind: "setting";
      readonly path: readonly string[];
      readonly how: "added" | "changed" | "removed";
    }
  | {
      /** Something else in a record: its order, its next number, its runs. */
      readonly kind: "record";
    };

/** What names one line's change, for its Undo: some pictures, a part of some, or a setting. */
export const SAID_KEY = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("pictures"),
    how: z.enum(["added", "removed"]),
    ns: z.array(z.number().int().positive()).min(1),
  }),
  z.strictObject({
    kind: z.literal("aspect"),
    aspect: z.enum(ASPECTS),
    ns: z.array(z.number().int().positive()).min(1),
  }),
  z.strictObject({ kind: z.literal("setting"), path: z.array(z.string().min(1)).min(2) }),
]);

/** What names one line's change, for its Undo. */
export type SaidKey =
  | { readonly kind: "pictures"; readonly how: "added" | "removed"; readonly ns: readonly number[] }
  | { readonly kind: "aspect"; readonly aspect: Aspect; readonly ns: readonly number[] }
  | { readonly kind: "setting"; readonly path: readonly string[] };

export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

type Pic = Record<string, unknown> & { n: number; name?: string };

/** A picture as the page's ticked list names it; none for an entry with no name. */
const tickOf = (p: Pic): { fingerprint?: string; name: string }[] =>
  typeof p.name === "string"
    ? [
        Object.assign(
          typeof p["fingerprint"] === "string" ? { fingerprint: p["fingerprint"] } : {},
          { name: p.name },
        ),
      ]
    : [];

/** A record's pictures by their file number. */
const picturesOf = (record: unknown): Map<number, Pic> => {
  const files = isRecord(record) && Array.isArray(record["files"]) ? record["files"] : [];
  return new Map(
    files.filter((f): f is Pic => isRecord(f) && typeof f["n"] === "number").map((f) => [f.n, f]),
  );
};

/** A picture's name, or its number when it has none. */
const nameOf = (p: Pic): string => (typeof p.name === "string" ? p.name : `#${p.n}`);

/** A place's name: its town and code, its country, or its point. */
export const placeWords = (place: unknown): string | undefined => {
  if (!isRecord(place)) return undefined;
  const where = [place["town"], place["code"] ?? place["country"]].filter(
    (v): v is string => typeof v === "string" && v !== "",
  );
  if (where.length) return where.join(", ");
  const pin = place["pin"];
  if (Array.isArray(pin) && typeof pin[0] === "number" && typeof pin[1] === "number") {
    const [lat, lon] = pin as [number, number];
    return `${Math.abs(lat).toFixed(2)}°${lat < 0 ? "S" : "N"} ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "W" : "E"}`;
  }
  return undefined;
};

/** The part a record's field is: a known one, or the web copy's own (its size, version, preview). */
const aspectOf = (field: string): Aspect => ASPECT_OF[field] ?? "copy";

/** What some pictures all have now for a part, when they agree and it can be said in a word. */
const agreed = (aspect: Aspect, pics: readonly Pic[]): string | undefined => {
  const said = pics.map((p) =>
    aspect === "place"
      ? placeWords(p["place"])
      : aspect === "draft"
        ? p["draft"] === true
          ? "draft"
          : "shown"
        : undefined,
  );
  const [first] = said;
  return first !== undefined && said.every((s) => s === first) ? first : undefined;
};

/**
 * How a page's media record moved: pictures added and taken off, then each part changed on the
 * pictures both sides have, in {@link ASPECTS}' order; anything else in the record as one line.
 */
export const recordSaid = (was: unknown, now: unknown): Said[] => {
  const a = picturesOf(was);
  const b = picturesOf(now);
  const out: Said[] = [];
  const added = [...b.values()].filter((p) => !a.has(p.n));
  const removed = [...a.values()].filter((p) => !b.has(p.n));
  if (added.length)
    out.push({
      kind: "pictures",
      how: "added",
      ns: added.map((p) => p.n),
      names: added.map(nameOf),
    });
  if (removed.length)
    out.push({
      kind: "pictures",
      how: "removed",
      ns: removed.map((p) => p.n),
      names: removed.map(nameOf),
    });
  const by = new Map<Aspect, Pic[]>();
  for (const [n, p] of b) {
    const q = a.get(n);
    if (!q) continue;
    const parts = new Set<Aspect>();
    for (const key of new Set([...Object.keys(p), ...Object.keys(q)]))
      if (key !== "n" && !same(p[key], q[key])) parts.add(aspectOf(key));
    for (const part of parts) by.set(part, [...(by.get(part) ?? []), p]);
  }
  for (const aspect of ASPECTS) {
    const pics = by.get(aspect);
    if (!pics) continue;
    const to = agreed(aspect, pics);
    out.push({
      kind: "aspect",
      aspect,
      ns: pics.map((p) => p.n),
      names: pics.map(nameOf),
      ...(to === undefined ? {} : { to }),
    });
  }
  // The record's own fields (its order, its runs): said once, only when nothing else is.
  if (out.length === 0 && !same(rest(was), rest(now))) out.push({ kind: "record" });
  return out;
};

/** A record's own fields, less its pictures. */
const rest = (r: unknown): Record<string, unknown> =>
  isRecord(r) ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== "files")) : {};

/** The values of a list, as text. */
const valuesOf = (list: readonly unknown[]): string[] =>
  list.map((v) => (typeof v === "string" ? v : JSON.stringify(v)));

/** How the settings moved: each list that gained or lost values, and each other setting. */
export const siteSaid = (was: unknown, now: unknown, at: readonly string[] = []): Said[] => {
  if (same(was, now)) return [];
  // A list or a group that is new, or gone, reads as one that was, or is, empty.
  if (was === undefined && (Array.isArray(now) || isRecord(now)))
    return siteSaid(Array.isArray(now) ? [] : {}, now, at);
  if (now === undefined && (Array.isArray(was) || isRecord(was)))
    return siteSaid(was, Array.isArray(was) ? [] : {}, at);
  if (Array.isArray(was) && Array.isArray(now)) {
    const [a, b] = [valuesOf(was), valuesOf(now)];
    const added = b.filter((v) => !a.includes(v));
    const removed = a.filter((v) => !b.includes(v));
    // Only the order moved: a setting changed.
    if (!added.length && !removed.length) return [{ kind: "setting", path: at, how: "changed" }];
    return [{ kind: "list", path: at, added, removed }];
  }
  if (isRecord(was) && isRecord(now))
    return [...new Set([...Object.keys(now), ...Object.keys(was)])].flatMap((k) =>
      siteSaid(was[k], now[k], [...at, k]),
    );
  return [
    {
      kind: "setting",
      path: at,
      how: was === undefined ? "added" : now === undefined ? "removed" : "changed",
    },
  ];
};

/** Gear named or no longer named in one of a page's gear groups, such as Lenses › Telephoto. */
export interface GearSaid {
  /** The gear row's name and the group's, as the page shows them. */
  readonly where: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/** A gear item's name: the item itself, or the key of an item with a reason or more. */
const gearName = (item: unknown): string =>
  typeof item === "string" ? item : isRecord(item) ? (Object.keys(item)[0] ?? "") : "";

/** A gear row's groups, each a list of items; none when the row isn't a gear row. */
const groupsOf = (row: unknown): Record<string, unknown[]> | undefined => {
  if (!isRecord(row) || typeof row["gear"] !== "string" || !isRecord(row["groups"]))
    return undefined;
  return Object.fromEntries(
    Object.entries(row["groups"]).map(([k, v]) => [k, Array.isArray(v) ? v : []]),
  );
};

/**
 * How a page's gear moved, when that is all its body did: each group that gained or lost items,
 * as Toolkit takes a lens or a camera a picture names. Undefined when the body changed otherwise:
 * a row added, moved or written anew, an item's reason changed, or a group added.
 */
export const gearSaid = (was: unknown, now: unknown): GearSaid[] | undefined => {
  const a = isRecord(was) && Array.isArray(was["body"]) ? (was["body"] as unknown[]) : [];
  const b = isRecord(now) && Array.isArray(now["body"]) ? (now["body"] as unknown[]) : [];
  if (a.length === 0 || a.length !== b.length) return undefined;
  const out: GearSaid[] = [];
  for (const [i, row] of a.entries()) {
    const there = b[i];
    if (same(row, there)) continue;
    const [g, h] = [groupsOf(row), groupsOf(there)];
    if (
      !g ||
      !h ||
      !same(rest({ ...(row as object), groups: 0 }), rest({ ...(there as object), groups: 0 }))
    )
      return undefined;
    if (!same(Object.keys(g), Object.keys(h))) return undefined;
    for (const [group, items] of Object.entries(g)) {
      const next = h[group] ?? [];
      const [was_, now_] = [items.map(gearName), next.map(gearName)];
      const added = now_.filter((n) => !was_.includes(n));
      const removed = was_.filter((n) => !now_.includes(n));
      // What stayed reads as it did: only names came or went.
      const kept = (list: unknown[], drop: readonly string[]) =>
        list.filter((x) => !drop.includes(gearName(x)));
      if (!same(kept(items, removed), kept(next, added))) return undefined;
      if (added.length || removed.length)
        out.push({
          where: `${String((row as Record<string, unknown>)["gear"])} › ${group}`,
          added,
          removed,
        });
    }
  }
  return out.length ? out : undefined;
};

/** A YAML text read, or undefined when it doesn't parse. */
export const readYaml = (text: string | undefined): unknown => {
  if (text === undefined) return undefined;
  try {
    return parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * Whether a path in the content folder stays inside it: no climbing out, no hidden part, and no
 * backslash, which is a folder's edge on some machines.
 */
export const inside = (file: string): boolean =>
  file !== "" &&
  !file.includes("\\") &&
  file.split("/").every((p) => p !== "" && p !== ".." && !p.startsWith("."));

/**
 * Whether a path from the content folder stays in it on disk too: its nearest folder that is
 * there, links followed, is the content folder or under it. A link to a folder elsewhere fails.
 */
export const insideOnDisk = (content: string, file: string): boolean => {
  const root = realpathSync(content);
  let at = join(content, posix.dirname(file));
  while (!existsSync(at)) at = dirname(at);
  const real = realpathSync(at);
  return real === root || real.startsWith(root + sep);
};

/** The value at a key's path, or undefined. */
const at = (v: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((x, k) => (isRecord(x) ? x[k] : undefined), v);

/**
 * Undoes one line of the settings, or of a page's pictures (see {@link undoRecordLine}): a
 * setting is put back as live has it, the rest of the file as written.
 *
 * @throws StaleError when the file changed since `stamp`; InputError when the line doesn't fit it.
 */
export const undoSaid = (
  content: string,
  file: string,
  stamp: string,
  live: string | undefined,
  key: SaidKey,
): void => {
  if (!inside(file) || !insideOnDisk(content, file))
    throw new InputError(`${file} isn't in the content folder`);
  if (key.kind === "setting") {
    if (file !== SITE_NAME) throw new InputError(`${file} isn't the site's settings`);
    writeSettings(content, stamp, [{ path: key.path, value: at(readYaml(live), key.path) ?? "" }]);
    return;
  }
  undoRecordLine(content, file, stamp, live, key);
};

/**
 * Undoes one line of a page's pictures: pictures added are taken off, pictures taken off come
 * back as live has them, and a part set on some pictures is put back as live has it on those
 * pictures alone. Every other picture, and every other part of these, stays as written.
 *
 * @param content The content folder.
 * @param file The record's path in it.
 * @param stamp The record's stamp as Changes read it.
 * @param live The record as live has it.
 * @throws StaleError when the record changed since `stamp`; InputError when it isn't a record.
 */
const undoRecordLine = (
  content: string,
  file: string,
  stamp: string,
  live: string | undefined,
  key: Exclude<SaidKey, { kind: "setting" }>,
): void => {
  const folder = folderOfRecord(file);
  if (folder === undefined) throw new InputError(`${file} isn't a page's media.yaml`);
  const path = join(content, file);
  const text = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  if (text === undefined || stampOf(text) !== stamp)
    throw new StaleError(`${file} changed since Changes was read`);
  const here = readYaml(text);
  if (!isRecord(here) || !Array.isArray(here["files"]))
    throw new InputError(`${file} can't be read as a media record`);
  const was = picturesOf(readYaml(live));
  const ns = new Set(key.ns);
  let files = (here["files"] as unknown[]).filter(isRecord) as Pic[];
  // The page's ticked list goes with its pictures: one that comes back is ticked again, one taken
  // off is unticked, so the next send doesn't make the undone change again.
  let ticks: Parameters<typeof tickAsUndone>[1] | undefined;
  if (key.kind === "pictures" && key.how === "added") {
    ticks = { off: files.filter((f) => ns.has(f.n)).flatMap(tickOf) };
    files = files.filter((f) => !ns.has(f.n));
  } else if (key.kind === "pictures") {
    const back = [...was.values()].filter((p) => ns.has(p.n) && !files.some((f) => f.n === p.n));
    ticks = { on: back.flatMap(tickOf) };
    files = [...files, ...back].toSorted((x, y) => x.n - y.n);
  } else
    files = files.map((f) => {
      if (!ns.has(f.n)) return f;
      const old = was.get(f.n);
      if (!old) return f;
      const out: Pic = { ...f };
      for (const k of new Set([...Object.keys(f), ...Object.keys(old)])) {
        if (k === "n" || aspectOf(k) !== key.aspect) continue;
        if (old[k] === undefined) delete out[k];
        else out[k] = old[k];
      }
      return out;
    });
  // Its pictures as live has them again: the whole record goes back, its next number and history
  // too, so no line is left that means nothing.
  const liveFiles = readYaml(live);
  if (
    live !== undefined &&
    isRecord(liveFiles) &&
    JSON.stringify(files) === JSON.stringify((liveFiles["files"] as unknown[] | undefined) ?? [])
  ) {
    writeYaml(path, live);
  } else {
    const record = { ...here, files } as Parameters<typeof recordText>[1];
    writeYaml(path, recordText(pathOfFolder(folder), record));
  }
  if (ticks) tickAsUndone(pathOfFolder(folder), ticks);
};
