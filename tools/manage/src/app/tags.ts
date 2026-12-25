// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The library's tags, as its files carry them: every Who, What and Scene tag and each level above
 * it, with how many pictures carry it; the people, with how many of their pictures have a model
 * release and which can't go public; and the edits that rename, merge or retire a tag in every
 * picture of the library.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { allLevels, isPet, RELEASED, unreleased } from "@markurtz/media-contract/tags";
import { movedAll, newName, type Tag, tagOf, tagText } from "../catalog/tags.ts";
import type { FileEdit } from "../meta/edit.ts";
import { merged, readFiles } from "../meta/engine.ts";
import { type Facts, TAG_GROUPS, type TagGroup } from "../meta/facts.ts";
import { gather } from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { InputError } from "../shared/job.ts";

/** A tag, or a level above tags, and how many pictures carry it. */
export interface TagCount {
  readonly tag: string;
  readonly pictures: number;
}

/** A person of the Who tags and their pictures' model releases. */
export interface Person {
  readonly who: string;
  readonly pictures: number;
  /** How many have a release that lets a public page show them. */
  readonly released: number;
  /** The pictures that can't go public for want of one, by their lead file. */
  readonly blocked: readonly string[];
}

/** The library's tags. */
export interface LibraryTags {
  readonly who: readonly TagCount[];
  readonly what: readonly TagCount[];
  readonly scene: readonly TagCount[];
  readonly keywords: readonly TagCount[];
  readonly people: readonly Person[];
}

/** One picture: its files, the lead first, their facts, and the names its face regions give. */
export interface Picture {
  readonly files: readonly string[];
  readonly facts: Facts;
  readonly faces: readonly string[];
}

/** Every picture in some folders, each with its paired files. */
export const picturesIn = async (
  tool: ExifTool,
  folders: readonly string[],
): Promise<Picture[]> => {
  const { reads } = await readFiles(tool, gather(folders.filter((f) => existsSync(f))));
  const pdfs = reads.filter((r) => r.info.kind === "pdf");
  const units: Unit[] = [
    ...pairUp(reads.filter((r) => r.info.kind !== "pdf")).units,
    ...pdfs.map((r) => ({ members: [r], why: [] })),
  ];
  return units.map((u) => ({
    files: u.members.map((m) => m.info.file),
    facts: merged(u),
    faces: [...new Set(u.members.flatMap((m) => m.info.faces ?? []))],
  }));
};

/** Counts, each name once whatever its case (the first spelling met), most used first. */
const counted = (names: readonly string[][]): TagCount[] => {
  const out = new Map<string, { tag: string; pictures: number }>();
  for (const own of names)
    for (const name of own.filter(
      (n, i) => own.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i,
    )) {
      const key = name.toLowerCase();
      const was = out.get(key);
      out.set(key, { tag: was?.tag ?? name, pictures: (was?.pictures ?? 0) + 1 });
    }
  return [...out.values()].toSorted(
    (a, b) => b.pictures - a.pictures || a.tag.localeCompare(b.tag),
  );
};

/** The library's tags and people, from its pictures. */
export const tagsOf = (pictures: readonly Picture[]): LibraryTags => {
  const [who, what, scene] = TAG_GROUPS.map((g) =>
    counted(pictures.map((p) => allLevels(p.facts[g]))),
  );
  const people = new Map<
    string,
    { who: string; pictures: number; released: number; blocked: string[] }
  >();
  for (const p of pictures) {
    const { release } = p.facts;
    const shy = new Set(
      unreleased({ tags: { who: p.facts.who }, release }).map((w) => w.toLowerCase()),
    );
    for (const w of p.facts.who.filter((x) => !isPet(x))) {
      const key = w.toLowerCase();
      const person = people.get(key) ?? { who: w, pictures: 0, released: 0, blocked: [] };
      person.pictures += 1;
      if (release && RELEASED.has(release)) person.released += 1;
      if (shy.has(key)) person.blocked.push(p.files[0] as string);
      people.set(key, person);
    }
  }
  return {
    who: who as TagCount[],
    what: what as TagCount[],
    scene: scene as TagCount[],
    keywords: counted(pictures.map((p) => p.facts.keywords)),
    people: [...people.values()].toSorted((a, b) => a.who.localeCompare(b.who)),
  };
};

/**
 * A change to tags in every picture: rename one, merge several into one, retire several, or file
 * plain keywords under a group.
 */
export interface TagChangeInput {
  readonly verb: "rename" | "merge" | "retire" | "file";
  /** The tags, each `group|path` (a plain name is a What); for file, the plain keywords. */
  readonly tags: readonly string[];
  /**
   * A rename's new name (a last level alone, or a path), the tag a merge goes into, or the group
   * (who, what or scene) keywords are filed under.
   */
  readonly into?: string;
}

/**
 * The group keywords are filed under.
 *
 * @throws InputError for no keywords, or a group that isn't Who, What or Scene.
 */
const filedUnder = (input: TagChangeInput): TagGroup => {
  if (!input.tags.length) throw new InputError("name the keywords to file");
  const group = TAG_GROUPS.find((g) => g === input.into?.trim().toLowerCase());
  if (!group) throw new InputError("file keywords under who, what or scene");
  return group;
};

/**
 * The edits that file plain keywords under a group in every picture that has one: each becomes a
 * tag of that group, under its own name, and is no longer a plain keyword.
 */
const fileEdits = (pictures: readonly Picture[], input: TagChangeInput): FileEdit[] => {
  const group = filedUnder(input);
  const asked = new Set(input.tags.map((t) => t.trim().toLowerCase()));
  return pictures.flatMap((p): FileEdit[] => {
    const filed = p.facts.keywords.filter((k) => asked.has(k.toLowerCase()));
    if (!filed.length) return [];
    const now = p.facts[group];
    const tags = [
      ...now,
      ...filed.filter((k) => !now.some((t) => t.toLowerCase() === k.toLowerCase())),
    ];
    const rest = p.facts.keywords.filter((k) => !asked.has(k.toLowerCase()));
    // Keywords set to nothing are cleared from the files.
    return [{ files: p.files, set: { [group]: tags.join("; "), keywords: rest.join("; ") } }];
  });
};

/** Whether a typed tag starts with its group, as `what|Animals` does. */
const grouped = (word: string): boolean =>
  word.includes("|") &&
  TAG_GROUPS.some((g) => g === word.slice(0, word.indexOf("|")).trim().toLowerCase());

/**
 * The tags a change takes away and the one they become.
 *
 * @throws InputError for tags of more than one group, or a rename or merge with no new name.
 */
export const changeOf = (input: TagChangeInput): { from: Tag[]; into?: Tag } => {
  if (!input.tags.length) throw new InputError(`name the tags to ${input.verb}`);
  const from = input.tags.map(tagOf);
  const group = (from[0] as Tag).group;
  if (from.some((t) => t.group !== group))
    throw new InputError(`${input.verb} tags from one group at a time`);
  if (input.verb === "retire") return { from };
  const word = input.into?.trim() ?? "";
  if (!word)
    throw new InputError(`say what the tags ${input.verb === "rename" ? "become" : "go into"}`);
  const into =
    input.verb === "rename"
      ? { group, name: newName(from[0] as Tag, word) }
      : tagOf(grouped(word) ? word : `${group}|${word}`);
  if (into.group !== group) throw new InputError(`a ${input.verb} keeps tags in their group`);
  return { from, into };
};

/** The edits that make a tag change in every picture carrying one of its tags. */
export const tagEdits = (pictures: readonly Picture[], input: TagChangeInput): FileEdit[] => {
  if (input.verb === "file") return fileEdits(pictures, input);
  const { from, into } = changeOf(input);
  const group = (from[0] as Tag).group as TagGroup;
  return pictures.flatMap((p): FileEdit[] => {
    const now = p.facts[group];
    const next = movedAll(now, from, into);
    const same = next.length === now.length && next.every((t, i) => t === now[i]);
    if (same) return [];
    return [
      next.length
        ? { files: p.files, set: { [group]: next.join("; ") } }
        : { files: p.files, clear: [group] },
    ];
  });
};

/** A change's name for the log, such as "Rename what|Seals". */
export const changeTitle = (input: TagChangeInput): string => {
  if (input.verb === "file") return `File ${input.tags.join(", ")} under ${filedUnder(input)}`;
  const { from, into } = changeOf(input);
  const verb = `${input.verb.charAt(0).toUpperCase()}${input.verb.slice(1)}`;
  return `${verb} ${from.map(tagText).join(", ")}${into ? ` into ${tagText(into)}` : ""}`;
};

/** A name Lightroom's face regions give, and the pictures it is in. */
export interface Face {
  readonly name: string;
  /** The pictures it is in whose Who tags don't name it yet, by their lead file. */
  readonly untagged: readonly string[];
  /** How many of its pictures name it under Who already. */
  readonly tagged: number;
  /** The Who paths that end in its name, as the library spells them, most used first. */
  readonly paths: readonly string[];
}

/** The leaf of a tag's path, in lower case, which a face's name is matched by. */
const leafOf = (path: string): string => (path.split("|").at(-1) as string).toLowerCase();

/**
 * Every name the library's face regions give, most untagged first: which pictures still need it
 * under Who, and the Who paths it already goes by.
 */
export const facesIn = (pictures: readonly Picture[]): Face[] => {
  const faces = new Map<string, { name: string; untagged: string[]; tagged: number }>();
  for (const p of pictures)
    for (const name of p.faces) {
      const key = name.toLowerCase();
      const face = faces.get(key) ?? { name, untagged: [], tagged: 0 };
      if (p.facts.who.some((w) => leafOf(w) === key)) face.tagged += 1;
      else face.untagged.push(p.files[0] as string);
      faces.set(key, face);
    }
  const who = counted(pictures.map((p) => p.facts.who));
  return [...faces.values()]
    .map((f) =>
      Object.assign(f, {
        paths: who.filter((w) => leafOf(w.tag) === f.name.toLowerCase()).map((w) => w.tag),
      }),
    )
    .toSorted((a, b) => b.untagged.length - a.untagged.length || a.name.localeCompare(b.name));
};
