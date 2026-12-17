// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog tags [group]` lists the tags on files, with how many files carry each and
 * look-alike tags side by side. `tags rename <tag> <name>`, `tags merge <from…> <into>` and `tags
 * retire <tag…>` change them in every record and in the site's lists, and nothing else.
 *
 * A tag is written `group|path`, such as `what|Animals|Birds|Penguin`; a plain name is a what.
 *
 * @module
 */

import { isUnder, levelsOf } from "@markurtz/media-contract/tags";
import {
  fileNumber,
  TAG_GROUPS,
  type MediaRecord,
  type RecordFile,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { goAhead } from "../shared/ask.ts";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { count, EXIT } from "../shared/output.ts";
import { readTagLists, writeTagLists, type TagLists } from "./labels.ts";
import { allRecords, withRun, writeRecord } from "./records.ts";

/** A tag: its group and name. */
export interface Tag {
  readonly group: TagGroup;
  readonly name: string;
}

const HINT = "media catalog tags --help";

/** A tag as typed: `group|path`, or a plain name for a what. */
export const tagOf = (word: string): Tag => {
  const at = word.indexOf("|");
  if (at < 0) return { group: "what", name: word.trim() };
  const group = TAG_GROUPS.find((g) => g === word.slice(0, at).trim().toLowerCase());
  const name = word
    .slice(at + 1)
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("|");
  if (!group || !name)
    throw new UsageError(`"${word}" is not a tag: use who|name, what|name or scene|name`, HINT);
  return { group, name };
};

/** A tag as people type it. */
export const tagText = (t: Tag): string => `${t.group}|${t.name}`;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A name folded for spotting near-identical tags: case, spaces, dashes and a plural s ignored. */
export const fold = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "")
    .replace(/(?:es|s)$/, "");

/** Whether two names are within one letter of each other (a change, an extra or a missing one). */
const oneApart = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};

/** Whether two names in a group look like the same tag. */
export const lookAlike = (a: string, b: string): boolean => {
  const [x, y] = [fold(a), fold(b)];
  return x === y || (Math.min(x.length, y.length) >= 4 && oneApart(x, y));
};

/** How many files carry each tag, by group; tags in the site's lists start at 0. */
export const tagCounts = (
  records: readonly { record: MediaRecord }[],
  lists: TagLists,
): Record<TagGroup, Map<string, number>> => {
  const out = Object.fromEntries(
    TAG_GROUPS.map((g) => [g, new Map(lists[g].map((t) => [t, 0]))]),
  ) as Record<TagGroup, Map<string, number>>;
  for (const { record } of records)
    for (const f of record.files)
      for (const g of TAG_GROUPS)
        for (const t of f.tags?.[g] ?? []) {
          const known = [...out[g].keys()].find((k) => same(k, t)) ?? t;
          out[g].set(known, (out[g].get(known) ?? 0) + 1);
        }
  return out;
};

const listRun = async ({ output, words }: Context): Promise<number> => {
  if (words.length > 1) throw new UsageError("one group at most", HINT);
  const group = words[0];
  if (group !== undefined && !TAG_GROUPS.some((g) => g === group))
    throw new UsageError(`no group "${group}": the groups are ${TAG_GROUPS.join(", ")}`, HINT);
  const counts = tagCounts(allRecords(), readTagLists());
  const result: Record<string, { tag: string; files: number; alike: string[] }[]> = {};
  let total = 0;
  for (const g of TAG_GROUPS.filter((x) => group === undefined || x === group)) {
    const tags = [...counts[g].entries()].toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b));
    result[g] = tags.map(([tag, files]) => ({
      tag,
      files,
      alike: tags.map(([t]) => t).filter((t) => t !== tag && lookAlike(t, tag)),
    }));
    total += tags.length;
    output.line(`${g}:`);
    if (!tags.length) output.line("  (none yet)");
    for (const { tag, files, alike } of result[g])
      output.line(
        `  ${tag}  ${files}${alike.length ? `   looks like ${alike.join(", ")}` : ""}`.trimEnd(),
      );
  }
  output.summary(`${count(total, "tag")}.`);
  output.result(result);
  return EXIT.ok;
};

/**
 * A path with a `from` tag, or the level it sits under, moved to `into`: `Animals|Seals|Harbor`
 * becomes `Animals|Seal|Harbor` when `Animals|Seals` is renamed. Undefined drops it (no `into`);
 * a path under no `from` tag stays as it is.
 */
const moved = (path: string, from: readonly Tag[], into: Tag | undefined): string | undefined => {
  const x = from.find((t) => isUnder(path, t.name));
  if (!x) return path;
  if (!into) return undefined;
  const below = levelsOf(path)
    .slice(levelsOf(x.name).length)
    .map((level) => level.split("|").at(-1));
  return [into.name, ...below].join("|");
};

/** Paths with every `from` tag moved to `into`, each once (case ignored), in their order. */
const movedAll = (paths: readonly string[], from: readonly Tag[], into: Tag | undefined) =>
  paths
    .map((t) => moved(t, from, into))
    .filter((t): t is string => t !== undefined)
    .filter((t, i, all) => all.findIndex((x) => same(x, t)) === i);

/** One file's tags with every `from` tag moved to `into` (or dropped, with no `into`). */
const swap = (f: RecordFile, from: readonly Tag[], into: Tag | undefined): RecordFile => {
  const group = from[0]?.group as TagGroup;
  const own = f.tags?.[group] ?? [];
  if (!own.some((t) => from.some((x) => isUnder(t, x.name)))) return f;
  const next = movedAll(own, from, into);
  const tags = { ...f.tags, [group]: next };
  if (!next.length) delete tags[group];
  const { tags: _old, ...rest } = f;
  return Object.keys(tags).length ? { ...rest, tags } : rest;
};

/**
 * Swaps tags in every record and in the site's lists, after showing what changes and asking.
 *
 * @param from The tags to take away, all in one group.
 * @param into The tag they become, or undefined to drop them.
 */
const change = async (
  ctx: Context,
  from: readonly Tag[],
  into: Tag | undefined,
  verb: string,
): Promise<number> => {
  const { output } = ctx;
  const lists = readTagLists();
  const group = (from[0] as Tag).group;
  const known = [...tagCounts(allRecords(), lists)[group].keys()];
  for (const t of from)
    if (!known.some((k) => isUnder(k, t.name)))
      throw new UsageError(`no tag ${tagText(t)}: see media catalog tags ${group}`, HINT);
  const changed = allRecords().flatMap(({ path, record }) => {
    const numbers = record.files.filter((f) => swap(f, from, into) !== f).map((f) => f.n);
    return numbers.length ? [{ path, record, numbers }] : [];
  });
  for (const { path, numbers } of changed)
    output.line(`${path}: files ${numbers.map(fileNumber).join(" ")}`);
  const files = changed.reduce((n, c) => n + c.numbers.length, 0);
  const what = `${verb} ${from.map(tagText).join(", ")}${into ? ` into ${tagText(into)}` : ""}`;
  output.line(`${what}: ${count(files, "file")} in ${count(changed.length, "item")}.`);
  if (!(await goAhead(ctx, `${what[0]?.toUpperCase()}${what.slice(1)}?`))) {
    output.summary("Nothing was changed.");
    output.result({ from: from.map(tagText), into: into && tagText(into), files, written: false });
    return EXIT.ok;
  }
  const note = `tags: ${what}`;
  for (const { path, record } of changed)
    writeRecord(
      path,
      withRun(
        { ...record, files: record.files.map((f) => swap(f, from, into)) },
        ctx.line ?? `media catalog tags ${verb}`,
        [note],
      ),
    );
  lists[group] = movedAll(lists[group], from, into);
  writeTagLists(lists);
  output.summary(
    `Changed ${count(files, "file")} in ${count(changed.length, "item")}. Commit it, and the site shows it on its next deploy.`,
  );
  output.result({ from: from.map(tagText), into: into && tagText(into), files, written: true });
  return EXIT.ok;
};

/**
 * A renamed tag's path. A name with no `|` renames the tag's last level in place
 * (`Animals|Seals` to `Seal` is `Animals|Seal`); a path, with or without its group, is the whole
 * new path.
 */
const newName = (from: Tag, word: string): string => {
  if (!word.trim()) return "";
  if (!word.includes("|")) return [...levelsOf(from.name).slice(-2, -1), word.trim()].join("|");
  const head = word.slice(0, word.indexOf("|")).trim().toLowerCase();
  const typed = tagOf(TAG_GROUPS.some((g) => g === head) ? word : `${from.group}|${word}`);
  if (typed.group !== from.group) throw new UsageError("rename keeps a tag in its group", HINT);
  return typed.name;
};

const renameRun = async (ctx: Context, words: readonly string[]): Promise<number> => {
  if (words.length !== 2)
    throw new UsageError("rename takes a tag and its new name: tags rename what|seals seal", HINT);
  const from = tagOf(words[0] as string);
  const into = { group: from.group, name: newName(from, words[1] as string) };
  if (!into.name) throw new UsageError("say the tag's new name", HINT);
  const known = [...tagCounts(allRecords(), readTagLists())[from.group].keys()];
  if (!same(from.name, into.name) && known.some((k) => isUnder(k, into.name)))
    throw new UsageError(
      `${tagText(into)} is a tag already: use tags merge ${tagText(from)} ${tagText(into)}`,
      HINT,
    );
  return change(ctx, [from], into, "rename");
};

const mergeRun = async (ctx: Context, words: readonly string[]): Promise<number> => {
  if (words.length < 2)
    throw new UsageError("merge takes the tags to merge, then the one they become", HINT);
  const tags = words.map(tagOf);
  const into = tags.at(-1) as Tag;
  const from = tags.slice(0, -1).filter((t) => !same(t.name, into.name));
  if (tags.some((t) => t.group !== into.group))
    throw new UsageError("merge tags from one group at a time", HINT);
  if (!from.length) throw new UsageError("name a tag to merge into another", HINT);
  return change(ctx, from, into, "merge");
};

const retireRun = async (ctx: Context, words: readonly string[]): Promise<number> => {
  if (!words.length) throw new UsageError("name the tags to retire", HINT);
  const tags = words.map(tagOf);
  if (tags.some((t) => t.group !== (tags[0] as Tag).group))
    throw new UsageError("retire tags from one group at a time", HINT);
  return change(ctx, tags, undefined, "retire");
};

const ACTIONS: Record<string, (ctx: Context, words: readonly string[]) => Promise<number>> = {
  rename: renameRun,
  merge: mergeRun,
  retire: retireRun,
};

export const tagsCommand: Command = {
  name: "tags",
  summary: "List the tags on files, or rename, merge or retire them (records only)",
  usage: "[group] | rename <tag> <name> | merge <from…> <into> | retire <tag…>",
  flags: {},
  more: [
    "A tag is group|path, such as what|Animals|Penguin or who|Mark Kurtz; a plain name is a what.",
    "",
    "Examples:",
    "  media catalog tags what",
    "  media catalog tags rename what|seals seal",
    "  media catalog tags merge penguins penguin",
    "  media catalog tags retire scene|old",
  ],
  run: async (ctx) => {
    const [first, ...rest] = ctx.words;
    const action = first === undefined ? undefined : ACTIONS[first];
    return action ? action(ctx, rest) : listRun(ctx);
  },
};
