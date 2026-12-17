// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's camera and lenses facts, kept in step with what its files were taken with, so they are
 * never typed: `media sync` and `media sync remove` both bring them up to date.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { parseItemPath } from "@markurtz/media-contract/records";
import type { Context } from "../shared/args.ts";
import { andList } from "../shared/output.ts";
import { albumGear, recordName, type Shot } from "./gear.ts";
import { editFacts, itemFileOf, readFacts } from "./items.ts";

/** An album file's camera and lenses facts that its files say otherwise. */
export interface AlbumFacts {
  readonly file: string;
  /** Each changed fact's new words; null takes the fact away. */
  readonly changed: Readonly<Record<string, string | null>>;
}

/** Each fact, and the field of a file it is made from. */
const SHOT_OF = { camera: "camera", lenses: "lens" } as const;

/** The names a fact lists, split as the site splits them: "A, B and C", or "A,B". */
const namesIn = (fact: unknown): string[] =>
  typeof fact === "string"
    ? fact
        .split(/,\s*|\s+and\s+/)
        .map((n) => n.trim())
        .filter(Boolean)
    : [];

/**
 * The camera and lenses facts an album's files call for. A fact no file names (a phone writes no
 * lens) stays as it was; while some file names no camera (or, for lenses, no gear at all), the
 * names the fact already gives stay too, as that file may have been taken with them.
 *
 * @param path The album's page path.
 * @param shots What each of its files was taken with, as its record will say.
 * @returns The facts that differ from the album file's, or undefined when none do.
 */
export const albumFactsFor = (
  path: string,
  shots: readonly Shot[],
  gone: readonly Shot[] = [],
): AlbumFacts | undefined => {
  const file = itemFileOf({ kind: "album", slug: (parseItemPath(path) as { slug: string }).slug });
  if (!file || !existsSync(file)) return undefined;
  const was = readFacts(file);
  const facts: Partial<Record<keyof typeof SHOT_OF, string>> = albumGear(shots);
  // A file that names no camera may have been taken with one the facts already name; one that
  // names neither camera nor lens (a phone names no lens) with a lens they name.
  const unknown = {
    camera: shots.some((s) => !s.camera),
    lenses: shots.some((s) => !s.camera && !s.lens),
  };
  const changed: Record<string, string | null> = {};
  for (const k of Object.keys(SHOT_OF) as (keyof typeof SHOT_OF)[]) {
    const names = namesIn(facts[k]);
    // Names only files taken out named leave with them.
    const left = new Set(
      gone.map((g) => recordName(g[SHOT_OF[k]])).filter((n) => n && !names.includes(n)),
    );
    const kept = unknown[k]
      ? namesIn(was[k])
          .map((n) => recordName(n) as string)
          .filter((n) => !names.includes(n) && !left.has(n))
      : [];
    const all = [...names, ...kept];
    if (!names.length) {
      // No file names any: the fact stays as typed, unless a file taken out was all it named.
      if (k === "lenses" && left.size && namesIn(was[k]).every((n) => left.has(recordName(n))))
        changed[k] = null;
      continue;
    }
    const text = andList(all);
    if (was[k] !== text) changed[k] = text;
  }
  return Object.keys(changed).length ? { file, changed } : undefined;
};

/** Prints the facts a run changes, one line each. */
export const showFacts = (ctx: Context, facts: AlbumFacts): void => {
  for (const note of factNotes(facts)) ctx.output.line(`  ${note}`);
};

/** The facts' changes, as a run's notes say them. */
export const factNotes = (facts: AlbumFacts | undefined): string[] =>
  Object.entries(facts?.changed ?? {}).map(([k, v]) =>
    v === null ? `album's ${k}: taken away` : `album's ${k}: ${v}`,
  );

/** Writes the facts into the album's file. */
export const writeFacts = (facts: AlbumFacts | undefined): void => {
  if (facts) editFacts(facts.file, facts.changed);
};
