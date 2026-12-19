// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the collected changes mean for the pictures: a change made from an edit, the values a
 * picture shows with the changes on it and where each came from, which changes the one review
 * writes and the file edits it asks for, which changes a write has done, and what a change
 * replaced that has changed since.
 *
 * A cleared value is the empty text, or no tags: a change travels as JSON, which drops a value
 * left out.
 *
 * @module
 */

import type { FileEdit } from "../../meta/edit.ts";
import type { Fact } from "../../meta/facts.ts";
import type {
  AlbumId,
  Change,
  Collected,
  FactValue,
  KeptMark,
  Picture,
  PictureRef,
  Verdict,
} from "../api.ts";
import { RELEASES } from "@markurtz/media-contract/tags";
import { normalZone, parseStamp } from "../../meta/times.ts";
import { label } from "../model.ts";
import type { Source } from "../shared/marks.tsx";
import { partsOf } from "../tags/model.ts";
import { nameOf, refersTo, refOf, writableFiles } from "../store/media.ts";

/** The tag groups a picture's facts hold as lists: none, one or many tags each. */
export const TAG_FACTS = ["who", "what", "scene", "keywords"] as const;

/** A fact held as a list of tags. */
export type TagFact = (typeof TAG_FACTS)[number];

/** Whether a fact is a list of tags. */
export const isTagFact = (fact: string): fact is TagFact =>
  (TAG_FACTS as readonly string[]).includes(fact);

/** A picture's facts, by name, loosely. */
type Loose = Readonly<Record<string, unknown>>;

/** A fact's value on a picture: text (numbers as text), tags, or none. */
export const valueOf = (facts: Picture["facts"], fact: string): FactValue => {
  const v = (facts as unknown as Loose)[fact];
  if (Array.isArray(v)) return v as string[];
  if (isTagFact(fact)) return [];
  return v === undefined || v === "" ? undefined : String(v);
};

/** A value as one line: tags joined by `; `. */
export const textOf = (value: FactValue): string =>
  typeof value === "string" ? value : (value ?? []).join("; ");

/** Tags typed in one line, split at `;` and trimmed, each once. */
export const tagsIn = (text: string): string[] => [
  ...new Set(
    text
      .split(";")
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];

/** Whether two values are the same: none and empty alike, tags in any order. */
export const same = (a: FactValue, b: FactValue): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = [...((a as readonly string[] | undefined) ?? [])].toSorted();
    const y = [...((b as readonly string[] | undefined) ?? [])].toSorted();
    return x.length === y.length && x.every((t, i) => t === y[i]);
  }
  return (a ?? "") === (b ?? "");
};

/**
 * A fact's value as the files hold it, for telling whether a write did it: a time without its
 * `T`, a zone as `±HH:MM` (Z is +00:00), a country code in capitals, a release in small letters,
 * a lat or lon to the six places exiftool keeps.
 */
const normalOf = (fact: string, v: FactValue): FactValue => {
  if (typeof v !== "string" || !v.trim()) return v;
  const t = v.trim();
  if (fact === "taken") return parseStamp(t)?.local ?? t;
  if (fact === "zone") return normalZone(t) ?? t;
  if (fact === "countryCode") return t.toUpperCase();
  if (fact === "release") return t.toLowerCase();
  if ((fact === "lat" || fact === "lon") && Number.isFinite(Number(t))) return Number(t).toFixed(6);
  return t;
};

/** Whether a fact's two values are the same once written: see {@link normalOf}. */
export const sameFact = (fact: string, a: FactValue, b: FactValue): boolean =>
  same(normalOf(fact, a), normalOf(fact, b));

/** A tag's group and its path: `who|Family|Ana` is Who's `Family|Ana`. */
export const splitTag = (tag: string): [TagFact, string] => {
  const at = tag.indexOf("|");
  const group = tag.slice(0, at);
  return isTagFact(group) && at > 0 ? [group, tag.slice(at + 1)] : ["keywords", tag];
};

/** A tag's full path, as a change names it. */
export const tagOf = (group: TagFact, path: string): string =>
  group === "keywords" ? path : `${group}|${path}`;

/** Whether a tag is the one taken away, or under it. */
const under = (tag: string, taken: string): boolean => tag === taken || tag.startsWith(`${taken}|`);

/** Where a value shown came from, and the change that made it, if one did. */
export interface Origin {
  readonly source: Source;
  readonly reason?: string;
  /** The change it comes from; none for a value from the file. */
  readonly change?: Change;
}

/** A picture's values with the changes collected for it, and where each came from. */
export interface Applied {
  readonly values: Readonly<Record<string, FactValue>>;
  readonly origins: Readonly<Record<string, Origin>>;
}

/** Whether a change names a picture. */
export const targets = (change: Change, p: Picture): boolean =>
  change.targets.some((t) => refersTo(t.ref, p));

/** The source a change gives the values it sets. */
const sourceOf = (change: Change): Source =>
  change.source === "suggestion" ? "suggested" : "changed";

/**
 * A picture's values once the changes collected for it are made, each with where it came from: a
 * change, a mark kept from a write, or the file.
 */
export const applied = (
  p: Picture,
  changes: readonly Change[],
  kept: readonly KeptMark[] = [],
): Applied => {
  const values: Record<string, FactValue> = {};
  const origins: Record<string, Origin> = {};
  const get = (fact: string): FactValue => (fact in values ? values[fact] : valueOf(p.facts, fact));
  for (const m of kept)
    if (refersTo(m.ref, p) && (m.source === "suggested" || p.mark !== undefined))
      origins[m.fact] = {
        source: m.source,
        ...(m.reason === undefined ? {} : { reason: m.reason }),
      };
  for (const c of changes) {
    if (!targets(c, p)) continue;
    const origin: Origin = {
      source: sourceOf(c),
      change: c,
      ...(c.reason === undefined ? {} : { reason: c.reason }),
    };
    for (const [fact, v] of Object.entries(c.set)) {
      values[fact] = isTagFact(fact) ? [...((v as readonly string[] | undefined) ?? [])] : v;
      origins[fact] = origin;
    }
    for (const tag of c.remove) {
      const [group, path] = splitTag(tag);
      values[group] = (get(group) as string[]).filter((t) => !under(t, path));
      origins[group] = origin;
    }
    for (const tag of c.add) {
      const [group, path] = splitTag(tag);
      const now = get(group) as string[];
      values[group] = now.includes(path) ? now : [...now, path];
      origins[group] = origin;
    }
  }
  return { values, origins };
};

/** A picture's value of one fact with the changes made, and where it came from. */
export const shownValue = (
  p: Picture,
  fact: string,
  changes: readonly Change[],
  kept: readonly KeptMark[] = [],
): [FactValue, Origin] => {
  const { values, origins } = applied(p, changes, kept);
  return [
    fact in values ? values[fact] : valueOf(p.facts, fact),
    origins[fact] ?? { source: "file" },
  ];
};

/** The pictures' ids in one key, so the same pictures name the same change. */
const keyOf = (pictures: readonly Picture[]): string =>
  pictures
    .map((p) => p.id)
    .toSorted()
    .join("\u0000");

/** A short name for the pictures: one's file, or how many. */
export const namedOf = (pictures: readonly Picture[]): string =>
  pictures.length === 1 ? nameOf(pictures[0] as Picture) : `${pictures.length} pictures`;

/** A fact's name in a title. */
const FACT_WORDS: Readonly<Record<string, string>> = {
  alt: "Alt text",
  taken: "Taken",
  zone: "Zone",
  lat: "Latitude",
  lon: "Longitude",
  countryCode: "Country code",
};

/** A fact's name, as a person reads it. */
export const factName = (fact: string): string =>
  FACT_WORDS[fact] ?? fact.charAt(0).toUpperCase() + fact.slice(1);

/**
 * What is wrong with a value typed for a fact, as the files' writer would refuse it; nothing for
 * a value it takes. Empty clears the fact, and tags take anything.
 */
export const checkValue = (fact: string, text: string): string | undefined => {
  const v = text.trim();
  if (!v || isTagFact(fact)) return undefined;
  if (fact === "taken" && !parseStamp(v))
    return `${factName(fact)} "${v}" is not a time such as 2024-12-24 10:00:00`;
  if (fact === "zone" && !normalZone(v))
    return `${factName(fact)} "${v}" is not a zone such as -03:00`;
  if (fact === "rating" && !/^[0-5]$/.test(v)) return `Rating "${v}" is not 0 to 5 stars`;
  if (fact === "lat" || fact === "lon") {
    const limit = fact === "lat" ? 90 : 180;
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) > limit)
      return `${factName(fact)} "${v}" is not a number from -${limit} to ${limit}`;
  }
  if (fact === "release" && !(RELEASES as readonly string[]).includes(v.toLowerCase()))
    return `Release "${v}" is not one of ${RELEASES.join(", ")}`;
  return undefined;
};

/** What is wrong with a change's values, if anything. */
export const problemOf = (change: Change): string | undefined =>
  Object.entries(change.set)
    .map(([fact, v]) => (typeof v === "string" ? checkValue(fact, v) : undefined))
    .find((p) => p !== undefined);

/**
 * The change that sets a fact on some pictures, or none when they all have that value already.
 * Setting the same fact on the same pictures again replaces it.
 */
export const setChange = (
  pictures: readonly Picture[],
  fact: string,
  to: FactValue,
  more: {
    readonly source?: Change["source"];
    readonly reason?: string;
    /** The changes collected already: a picture already showing the value is left out. */
    readonly changes?: readonly Change[];
  } = {},
): Change | undefined => {
  const value: FactValue = isTagFact(fact)
    ? [...((to as readonly string[] | undefined) ?? [])]
    : (to ?? "");
  const changing = pictures.filter((p) => !same(shownValue(p, fact, more.changes ?? [])[0], value));
  if (!changing.length) return undefined;
  const shown = textOf(value);
  return {
    id: `set|${fact}|${keyOf(changing)}`,
    title: `${factName(fact)}: ${shown ? shown : "clear"} for ${namedOf(changing)}`,
    set: { [fact]: value },
    add: [],
    remove: [],
    targets: changing.map((p) => ({ ref: refOf(p), was: { [fact]: valueOf(p.facts, fact) } })),
    source: more.source ?? "edit",
    ...(more.reason === undefined ? {} : { reason: more.reason }),
  };
};

/** The title of a change that adds a tag to some pictures, or takes it off. */
export const tagTitle = (
  tag: string,
  how: "add" | "remove",
  pictures: readonly Picture[],
): string => {
  const [group, path] = splitTag(tag);
  return `${factName(group)}: ${how === "add" ? "add" : "take off"} ${path.replaceAll("|", " › ")} for ${namedOf(pictures)}`;
};

/**
 * The change that adds a tag to some pictures, or takes it off, or none when none would change.
 * The opposite of an earlier change of the same tag on the same pictures replaces it.
 */
export const tagChange = (
  pictures: readonly Picture[],
  tag: string,
  how: "add" | "remove",
  /** The changes collected already: a picture is judged by the tags it shows with them. */
  changes: readonly Change[] = [],
): Change | undefined => {
  const [group, path] = splitTag(tag);
  const changing = pictures.filter((p) => {
    const has = (shownValue(p, group, changes)[0] as string[]).some((t) =>
      how === "add" ? t === path : under(t, path),
    );
    return how === "add" ? !has : has;
  });
  if (!changing.length) return undefined;
  return {
    id: `tag|${tag}|${keyOf(changing)}`,
    title: tagTitle(tag, how, changing),
    set: {},
    add: how === "add" ? [tag] : [],
    remove: how === "remove" ? [tag] : [],
    targets: changing.map((p) => ({ ref: refOf(p), was: { [group]: valueOf(p.facts, group) } })),
    source: "edit",
  };
};

/** A suggestion waits until Mark accepts it; an edit is ready as soon as it is made. */
export const isReady = (change: Change, verdicts: Collected["verdicts"]): boolean =>
  change.source === "edit" || verdicts[change.id] !== undefined;

/** One picture's part of a change: what the change would make its values. */
const wanted = (change: Change, p: Picture): Readonly<Record<string, FactValue>> =>
  applied(p, [change]).values;

/** Whether a picture already has what a change asks of it. */
export const done = (change: Change, p: Picture): boolean =>
  Object.entries(wanted(change, p)).every(([fact, v]) => sameFact(fact, valueOf(p.facts, fact), v));

/** What a write did, and what is left: changes with their done targets taken out, marks to keep. */
export interface Pruned {
  readonly changes: readonly Change[];
  readonly kept: readonly KeptMark[];
  readonly verdicts: Readonly<Record<string, Verdict>>;
}

/** The facts a change touches. */
export const factsOf = (change: Change): string[] => [
  ...new Set([
    ...Object.keys(change.set),
    ...[...change.add, ...change.remove].map((t) => splitTag(t)[0]),
  ]),
];

/**
 * Takes out of the changes each picture that already has what it asks (a write did it, or the
 * file was changed to match), keeping a mark for what was written: Saved for an edit, Suggested
 * with its reason for a suggestion that wasn't checked. Pictures not in this album stay as they
 * are, and so do suggestions still waiting (one the file already has is simply gone). A mark kept
 * for a picture the next Sync no longer changes is let go.
 */
export const prune = (collected: Collected, pictures: readonly Picture[]): Pruned => {
  const kept: KeptMark[] = collected.kept.filter((m) => {
    const p = pictures.find((x) => refersTo(m.ref, x));
    return !p || m.source === "suggested" || p.mark !== undefined;
  });
  const verdicts: Record<string, Verdict> = { ...collected.verdicts };
  const changes: Change[] = [];
  for (const c of collected.changes) {
    const ready = isReady(c, collected.verdicts);
    const left = c.targets.filter((t) => {
      const p = pictures.find((x) => refersTo(t.ref, x));
      if (!p || !done(c, p)) return true;
      if (!ready) return false;
      if (c.source === "edit" || verdicts[c.id] === "accepted")
        for (const fact of factsOf(c))
          kept.push({
            ref: t.ref,
            fact,
            source: c.source === "edit" ? "saved" : "suggested",
            ...(c.reason === undefined ? {} : { reason: c.reason }),
          });
      return false;
    });
    if (left.length === c.targets.length) changes.push(c);
    else if (left.length) changes.push({ ...c, targets: left });
  }
  // A verdict for a change no longer collected goes too: a new change of that id waits for its own.
  const ids = new Set(changes.map((c) => c.id));
  for (const id of Object.keys(verdicts)) if (!ids.has(id)) delete verdicts[id];
  return { changes, kept: lastPerFact(kept), verdicts };
};

/** Each picture's fact keeps one mark: the last. */
const lastPerFact = (kept: readonly KeptMark[]): KeptMark[] => {
  const out: KeptMark[] = [];
  for (const m of kept.toReversed())
    if (!out.some((o) => o.fact === m.fact && sameRef(o.ref, m.ref))) out.unshift(m);
  return out;
};

/** Whether two references name the same picture by what they share. */
export const sameRef = (a: PictureRef, b: PictureRef): boolean =>
  a.files.some((f) => b.files.includes(f)) ||
  (a.cloud !== undefined && b.cloud?.album === a.cloud.album && b.cloud.entry === a.cloud.entry) ||
  (a.fingerprint !== undefined && a.fingerprint === b.fingerprint);

/** A picture's value whose file has changed since a change was made against it. */
export interface Conflict {
  readonly change: Change;
  readonly picture: Picture;
  readonly fact: string;
  /** The value the change was made against. */
  readonly was: FactValue;
  /** The value the file has now. */
  readonly now: FactValue;
}

/** The values the files changed since the changes were made against them. */
export const conflictsOf = (changes: readonly Change[], pictures: readonly Picture[]): Conflict[] =>
  changes.flatMap((change) =>
    change.targets.flatMap((t) => {
      const picture = pictures.find((p) => refersTo(t.ref, p));
      if (!picture) return [];
      return Object.entries(t.was).flatMap(([fact, was]) => {
        const now = valueOf(picture.facts, fact);
        return same(was, now) ? [] : [{ change, picture, fact, was, now }];
      });
    }),
  );

/** The file edits the one review asks for, and what it leaves out. */
export interface ReviewPlan {
  readonly edits: FileEdit[];
  /** Pictures only the cloud has, which cloud editing writes. */
  readonly cloud: Picture[];
  /** The changes it writes. */
  readonly changes: Change[];
  /** Ready changes left out for a value the files can't take, each with why. */
  readonly bad: readonly { readonly change: Change; readonly problem: string }[];
}

/**
 * The edits that write the ready changes to the pictures' files: one edit a picture, with each
 * fact it touches set to the value the changes leave it, as the window shows it. A tag group is
 * sent whole, never as tags added and taken off, so the order the changes were made in decides
 * it, as it does on screen. A picture only the cloud has is left for cloud editing; one not in
 * this album waits; a change with a value the files can't take waits, named.
 */
export const reviewPlan = (
  collected: Pick<Collected, "changes" | "verdicts">,
  pictures: readonly Picture[],
): ReviewPlan => {
  const bad: { change: Change; problem: string }[] = [];
  const ready = collected.changes.filter((c) => {
    if (!isReady(c, collected.verdicts)) return false;
    const problem = problemOf(c);
    if (problem) bad.push({ change: c, problem });
    return !problem;
  });
  const edits: FileEdit[] = [];
  const cloud = new Set<Picture>();
  for (const p of pictures) {
    const own = ready.filter((c) => targets(c, p));
    if (!own.length) continue;
    if (!p.stack) {
      cloud.add(p);
      continue;
    }
    const set: Partial<Record<Fact, string>> = {};
    const clear: Fact[] = [];
    for (const [fact, v] of Object.entries(applied(p, own).values) as [Fact, FactValue][]) {
      const text = textOf(v);
      if (text) set[fact] = text;
      else clear.push(fact);
    }
    edits.push({
      files: writableFiles(p),
      ...(Object.keys(set).length ? { set } : {}),
      ...(clear.length ? { clear } : {}),
    });
  }
  return { edits, cloud: [...cloud], changes: ready, bad };
};

/** What a change changes, as its kind: the facts it sets, and the tag groups it adds to or takes from. */
export const kindOf = (c: Change): string =>
  [
    ...new Set([
      ...Object.keys(c.set),
      ...[...c.add, ...c.remove].map((t) => partsOf(t)?.group ?? "tags"),
    ]),
  ]
    .map(label)
    .join(", ");

/** The part of a change that only the cloud can take: its targets with no file here, in this album. */
export const cloudPart = (c: Change, album: AlbumId | undefined): Change | undefined => {
  const only = c.targets.filter((t) => !t.ref.files.length && t.ref.cloud?.album === album);
  return only.length ? { ...c, targets: only } : undefined;
};

/**
 * The changes left after a cloud review wrote the ones sent: each sent change loses the pictures
 * it was sent for, and goes when none are left. A change not sent, held back or collected while
 * the review was open, stays whole.
 */
export const afterCloud = (changes: readonly Change[], sent: readonly Change[]): Change[] =>
  changes.flatMap((c) => {
    const own = sent.find((s) => s.id === c.id);
    if (!own) return [c];
    const left = c.targets.filter((t) => !own.targets.some((s) => sameRef(s.ref, t.ref)));
    return left.length ? [{ ...c, targets: left }] : [];
  });
