// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's camera and lenses facts, kept in step with what its files were taken with, so they are
 * never typed: sending and removing files both bring them up to date.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { parseItemPath } from "@markurtz/media-contract/records";
import { andList } from "../shared/words.ts";
import { albumGear, recordName, type Shot } from "./gear.ts";
import { editFacts, itemFileOf, readFacts } from "./items.ts";

/**
 * An album file's camera and lenses facts that its files say otherwise. A fact with words in it
 * is the person's, so its files' words are only a best guess beside it; an empty one is filled.
 */
export interface AlbumFacts {
  readonly file: string;
  /** Each empty fact's new words. */
  readonly changed: Readonly<Record<string, string>>;
  /** What the files say for each fact that has other words in it. */
  readonly guesses: Readonly<Record<string, string>>;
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
 * The camera and lenses facts an album's files call for. An empty fact is filled; one with words in
 * it is never changed, and what the files name is only a guess beside it, unless the fact already
 * names it all (or more, while some file names no gear, as it may have been taken with that).
 *
 * @param path The album's page path.
 * @param shots What each of its files was taken with, as its record will say.
 * @returns The facts that differ from the album file's, or undefined when none do.
 */
export const albumFactsFor = (path: string, shots: readonly Shot[]): AlbumFacts | undefined => {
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
  const changed: Record<string, string> = {};
  const guesses: Record<string, string> = {};
  for (const k of Object.keys(SHOT_OF) as (keyof typeof SHOT_OF)[]) {
    const names = namesIn(facts[k]);
    // No file names any: the fact stays as it is.
    if (!names.length) continue;
    const typed = namesIn(was[k]).map((n) => recordName(n) ?? n);
    if (!typed.length) {
      changed[k] = andList(names);
      continue;
    }
    // A fact naming the same gear by another of its names ("Canon EOS R8") already says it, and
    // one naming more than the files do may name what a file that names none was taken with.
    const says = unknown[k]
      ? names.every((n) => typed.includes(n))
      : andList(typed) === andList(names);
    // A guess is what the pictures name, never joined to what was typed.
    if (!says) guesses[k] = andList(names);
  }
  return Object.keys(changed).length || Object.keys(guesses).length
    ? { file, changed, guesses }
    : undefined;
};

/** The facts' changes, as a run's notes say them. */
export const factNotes = (facts: AlbumFacts | undefined): string[] =>
  Object.entries(facts?.changed ?? {}).map(([k, v]) => `album's ${k}: ${v}`);

/** Writes the facts into the album's file. */
export const writeFacts = (facts: AlbumFacts | undefined): void => {
  if (facts && Object.keys(facts.changed).length) editFacts(facts.file, facts.changed);
};
