// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Files that are one picture, so they get the same facts:
 *
 * - In one folder, a RAW and a JPEG (or HEIC) of the same name, and a Live Photo's still and
 *   video (same name, or the same Apple content id).
 * - Across the folders of one run, an original RAW and its exports. By name (`IMG_1234.CR3` and
 *   `IMG_1234.jpg`) only where the export's folder is the RAW's or is nested inside it, and
 *   only when they were taken within a second on one camera. Then, for exports Lightroom
 *   renamed, by capture time to the hundredth of a second and the camera's serial number (or its
 *   model, when an export lost the serial), in the folders {@link TIME_SCOPE} names.
 *
 * Cameras reuse file names, so a name alone never joins two files: a RAW and an export of one name
 * that disagree on the time or the camera stay two pictures and are listed as unsure. So do a
 * pair in two folders where one has no capture time, and an export that two originals could own.
 *
 * An export leads its unit: where the files disagree, its facts win.
 *
 * @module
 */

import { dirname, sep } from "node:path";
import type { Read } from "./facts.ts";
import { isTiff, stemOf } from "./files.ts";

/** Files that are one picture, the leader first. */
export interface Unit {
  readonly members: readonly Read[];
  /** Why each member past the first joined, such as "RAW of the same name". */
  readonly why: readonly string[];
}

/** Files being put together, and how the last ones joined. */
interface Group {
  readonly reads: Read[];
  how: "name" | "time" | "content";
}

/** The order facts are taken in: exports, then a Live Photo's video, then the RAW. */
const RANK: Readonly<Record<string, number>> = { image: 0, pdf: 0, video: 1, raw: 2 };

const key = (r: Read): string =>
  `${dirname(r.info.file)}\u0000${stemOf(r.info.file).toLowerCase()}`;
export const ordered = (rs: readonly Read[]): Read[] =>
  rs.toSorted((a, b) => rankOf(a) - rankOf(b));

/** Where a file goes in its unit: a TIFF after the export it is the print file of. */
const rankOf = (r: Read): number => (RANK[r.info.kind] ?? 3) + (isTiff(r.info.file) ? 0.5 : 0);

/** A capture time to the second, for pairing renamed exports with their originals. */
const timeKey = (r: Read): string | undefined => r.facts.taken?.slice(0, 19);

/** Whether two capture times agree to the hundredth, where both have hundredths. */
const sameHundredth = (a: Read, b: Read): boolean => {
  const ha = a.facts.taken?.split(".")[1];
  const hb = b.facts.taken?.split(".")[1];
  return !ha || !hb || ha === hb;
};

/** A capture time in milliseconds, read as if in UTC: only ever compared with another. */
const millisOf = (r: Read): number | undefined => {
  const at = r.facts.taken && Date.parse(`${r.facts.taken.replace(" ", "T")}Z`);
  return typeof at === "number" && Number.isFinite(at) ? at : undefined;
};

/** Whether two files could come from one camera: the serial decides, else the model. */
const sameCamera = (a: Read, b: Read): boolean => {
  if (a.info.serial && b.info.serial) return a.info.serial === b.info.serial;
  return !a.info.model || !b.info.model || a.info.model === b.info.model;
};

/**
 * Whether a RAW and an export of one name are one picture: "yes" when both were taken within a
 * second on one camera, "no" when they disagree, "unknown" when one has no capture time.
 */
const agree = (raw: Read, exp: Read): "yes" | "no" | "unknown" => {
  if (!sameCamera(raw, exp)) return "no";
  const a = millisOf(raw);
  const b = millisOf(exp);
  if (a === undefined || b === undefined) return "unknown";
  return Math.abs(a - b) <= 1000 ? "yes" : "no";
};

/** Whether an export's folder is its original's, or is nested inside it. */
const nested = (original: string, exported: string): boolean =>
  exported === original ||
  exported.startsWith(original.endsWith(sep) ? original : `${original}${sep}`);

/**
 * Where a renamed export may find its original by capture time and camera: anywhere in the run,
 * or (`"nested"`) only in the original's folder and those nested inside it, as for names.
 */
const TIME_SCOPE = "run" as "run" | "nested";

const folderOf = (k: string): string => k.split("\u0000")[0] as string;
const nameOf = (k: string): string => k.split("\u0000")[1] as string;
const rawOf = (g: Group): Read => g.reads.find((r) => r.info.kind === "raw") as Read;
const exportOf = (g: Group): Read => g.reads.find((r) => r.info.kind === "image") as Read;

/** Units from the files of a run, and the pairings it was unsure of. */
export const pairUp = (reads: readonly Read[]): { units: Unit[]; unsure: string[] } => {
  const unsure: string[] = [];
  const groups = new Map<string, Group>();
  // In one folder: same name (RAW + export, Live Photo).
  for (const r of reads) {
    const g = groups.get(key(r)) ?? { reads: [], how: "name" };
    g.reads.push(r);
    groups.set(key(r), g);
  }
  // In one folder: a RAW and an export of one name from two shoots stay two pictures.
  // A copy: the RAWs told apart join the map as it is read.
  for (const [k, g] of Array.from(groups)) {
    const raws = g.reads.filter((r) => r.info.kind === "raw");
    const exp = g.reads.find((r) => r.info.kind === "image");
    if (!exp || !raws.some((raw) => agree(raw, exp) === "no")) continue;
    const apart = raws.filter((raw) => agree(raw, exp) === "no");
    g.reads.splice(0, g.reads.length, ...g.reads.filter((r) => !apart.includes(r)));
    groups.set(`${k}\u0000raw`, { reads: apart, how: "name" });
    unsure.push(
      `${exp.info.file}: ${apart.map((r) => r.info.file).join(", ")} has its name but another time or camera; left as a picture of its own`,
    );
  }
  // In one folder: a Live Photo's still and video with another name but the same content id.
  const byContent = new Map<string, string>();
  for (const [k, g] of groups) {
    const id = g.reads.find((r) => r.info.contentId)?.info.contentId;
    if (!id) continue;
    const other = byContent.get(`${dirname(g.reads[0]?.info.file ?? "")}\u0000${id}`);
    if (other && other !== k) {
      const into = groups.get(other) as Group;
      into.reads.push(...g.reads);
      into.how = "content";
      groups.delete(k);
    } else byContent.set(`${dirname(g.reads[0]?.info.file ?? "")}\u0000${id}`, k);
  }

  // Across folders: originals (a RAW with no export beside it) and exports with no RAW.
  const lone = (kind: "raw" | "image"): [string, Group][] =>
    [...groups].filter(
      ([, g]) =>
        g.reads.some((r) => r.info.kind === kind) &&
        !g.reads.some((r) => r.info.kind === (kind === "raw" ? "image" : "raw")),
    );
  const originals = lone("raw");
  const exports = lone("image");
  const taken = new Set<string>();
  // By name, in the original's own folder or one nested inside it, when time and camera agree.
  const byName = new Map<string, [string, Group][]>();
  for (const entry of originals)
    byName.set(nameOf(entry[0]), [...(byName.get(nameOf(entry[0])) ?? []), entry]);
  for (const [ek, eg] of exports) {
    const exp = exportOf(eg);
    // One folder's files of a name were put together, or told apart, above.
    const near = (byName.get(nameOf(ek)) ?? []).filter(
      ([ok]) => folderOf(ok) !== folderOf(ek) && nested(folderOf(ok), folderOf(ek)),
    );
    const matches = near.filter(([, og]) => agree(rawOf(og), exp) === "yes");
    const [match] = matches;
    if (matches.length === 1 && match) {
      taken.add(ek);
      match[1].reads.push(...eg.reads);
      groups.delete(ek);
      continue;
    }
    if (near.length === 0) continue;
    if (matches.length > 1) taken.add(ek);
    const names = (matches.length > 1 ? matches : near).map(([, og]) => rawOf(og).info.file);
    unsure.push(
      matches.length > 1
        ? `${exp.info.file}: ${matches.length} originals have its name (${names.join(", ")}); left as a picture of its own`
        : `${exp.info.file}: ${names.join(", ")} has its name, but they don't share a capture time and camera; left as a picture of its own`,
    );
  }
  // By capture time and camera, for originals still alone.
  const stillAlone = originals.filter(([, g]) => !g.reads.some((r) => r.info.kind === "image"));
  const byTime = new Map<string, [string, Group][]>();
  for (const entry of stillAlone) {
    const t = timeKey(rawOf(entry[1]));
    if (t) byTime.set(t, [...(byTime.get(t) ?? []), entry]);
  }
  for (const [ek, eg] of exports) {
    if (taken.has(ek)) continue;
    const exp = exportOf(eg);
    const t = timeKey(exp);
    const matches = (t ? (byTime.get(t) ?? []) : []).filter(([ok, og]) => {
      const inScope = TIME_SCOPE !== "nested" || nested(folderOf(ok), folderOf(ek));
      return inScope && sameHundredth(exp, rawOf(og)) && sameCamera(exp, rawOf(og));
    });
    if (matches.length > 1) {
      unsure.push(
        `${exp.info.file}: taken at ${t} like ${matches.length} originals (${matches
          .map(([, og]) => og.reads[0]?.info.file)
          .join(", ")}); fixed on its own`,
      );
      continue;
    }
    const [match] = matches;
    if (!match) continue;
    taken.add(ek);
    match[1].reads.push(...eg.reads);
    match[1].how = "time";
    groups.delete(ek);
  }

  const units = [...groups.values()].map((g) => {
    const members = ordered(g.reads);
    const why = members.slice(1).map((m) => {
      if (m.info.kind === "raw")
        return g.how === "time"
          ? "RAW original taken at the same time by the same camera"
          : "RAW original of the same name";
      if (m.info.kind === "video")
        return g.how === "content"
          ? "Live Photo video of the same content id"
          : "Live Photo video of the same name";
      return isTiff(m.info.file) && !isTiff(members[0]?.info.file ?? "")
        ? "print file of the same name"
        : "another copy of the same name";
    });
    return { members, why };
  });
  const file = (u: Unit): string => u.members[0]?.info.file ?? "";
  return { units: units.toSorted((a, b) => file(a).localeCompare(file(b))), unsure };
};
