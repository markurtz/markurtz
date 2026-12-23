// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Files that are one picture, so they get the same facts:
 *
 * - In one folder, a RAW and a JPEG (or HEIC) of the same name, and a Live Photo's still and
 *   video (same name, or the same Apple content id).
 * - Across the folders of one run, an original RAW and its exports: by name first
 *   (`IMG_1234.CR3` and `IMG_1234.jpg`), then, for exports Lightroom renamed, by capture time to
 *   the hundredth of a second and the camera's serial number (or its model, when an export lost
 *   the serial). A time two originals share pairs nothing and is listed as unsure.
 *
 * An export leads its unit: where the files disagree, its facts win.
 *
 * @module
 */

import { dirname } from "node:path";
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
  // By name.
  for (const [ok, og] of originals) {
    const stem = ok.split("\u0000")[1];
    for (const [ek, eg] of exports) {
      if (taken.has(ek) || ek.split("\u0000")[1] !== stem) continue;
      taken.add(ek);
      og.reads.push(...eg.reads);
      groups.delete(ek);
    }
  }
  // By capture time and camera, for originals still alone.
  const stillAlone = originals.filter(([, g]) => !g.reads.some((r) => r.info.kind === "image"));
  const byTime = new Map<string, [string, Group][]>();
  for (const entry of stillAlone) {
    const raw = entry[1].reads.find((r) => r.info.kind === "raw") as Read;
    const t = timeKey(raw);
    if (t) byTime.set(t, [...(byTime.get(t) ?? []), entry]);
  }
  for (const [ek, eg] of exports) {
    if (taken.has(ek)) continue;
    const exp = eg.reads.find((r) => r.info.kind === "image") as Read;
    const t = timeKey(exp);
    const matches = (t ? (byTime.get(t) ?? []) : []).filter(([, og]) => {
      const raw = og.reads.find((r) => r.info.kind === "raw") as Read;
      if (!sameHundredth(exp, raw)) return false;
      if (exp.info.serial && raw.info.serial) return exp.info.serial === raw.info.serial;
      return !exp.info.model || !raw.info.model || exp.info.model === raw.info.model;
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
