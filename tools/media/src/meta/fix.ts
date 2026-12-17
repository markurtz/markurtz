// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media meta fix <files or folders…>`: fixes the facts inside files, in place. It never takes a
 * destination, never goes online and never uploads.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { type Command, type Context, type Flag, UsageError } from "../shared/args.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { count, EXIT, type Output } from "../shared/output.ts";
import { type Flags, paths, text, texts, withExifTool } from "../shared/run.ts";
import {
  type Failure,
  FIX_KINDS,
  type FixKind,
  type FixOptions,
  type Plan,
  planFix,
  readFiles,
  shown,
  WORD_FLAGS,
  writePlan,
} from "./engine.ts";
import { RELEASES, type Release } from "./facts.ts";
import { gather } from "./files.ts";
import { Gazetteer, NEAR_DEFAULT, parseGpx, parseNear } from "./places.ts";
import { parseTags } from "./tags.ts";
import { normalZone, offsetIn, parseShift } from "./times.ts";

const HINT = "media meta fix --help";

/** The flags that say how gaps are filled: fix's, and sheet's too. */
export const FILL_FLAGS = {
  track: {
    value: "gpx",
    multiple: true,
    help: "GPX track to place files and check clocks; repeatable",
  },
  shift: { value: "±1h02m", help: "Move every capture time by this much" },
  zone: {
    value: "zone",
    help: "Time zone for files with none: -03:00 or America/Argentina/Ushuaia",
  },
  place: {
    value: "town",
    help: "Place files with no location at this town's center (Ushuaia, or Paris,FR)",
  },
  near: {
    value: "30m,2km",
    help: "How close in time and distance a neighbor must be to lend its place",
  },
  tags: {
    value: "tags",
    multiple: true,
    help: "Add tags to every file: what|animals|penguin;scene|antarctica, or a keyword",
  },
  title: { value: "text", help: "Set this title on every file" },
  headline: { value: "text", help: "Set this headline, a short title for cards, on every file" },
  caption: { value: "text", help: "Set this caption on every file" },
  alt: { value: "text", help: "Set this alt text on every file" },
  creator: { value: "name", help: "Set who took every file" },
  credit: { value: "name", help: "Set who to credit, where it isn't the creator alone" },
  copyright: { value: "text", help: "Set this copyright notice on every file" },
  release: { value: "status", help: `Set the model release: ${RELEASES.join(", ")}` },
  only: { value: "kinds", help: `Run only these kinds of fix: ${FIX_KINDS.join(",")}` },
} as const satisfies Record<string, Flag>;

/** The lists `--list` can print. */
const LISTS = ["changes", "guesses", "gaps"] as const;

/** `{ key: value }`, or nothing for a flag that wasn't given. */
const optional = <K extends string>(k: K, v: string | undefined): { [P in K]?: string } =>
  v === undefined ? {} : ({ [k]: v } as { [P in K]: string });

/** A fix run's options from its flags, with the town `--place` names looked up. */
export const fillOptions = async (
  flags: Flags,
  gazetteer: Gazetteer,
  hint: string,
): Promise<FixOptions> => {
  const fail = (message: string): never => {
    throw new UsageError(message, hint);
  };
  const only = text(flags, "only");
  const kinds = only === undefined ? [...FIX_KINDS] : only.split(",").map((k) => k.trim());
  const bad = kinds.find((k) => !(FIX_KINDS as readonly string[]).includes(k));
  if (bad) fail(`--only takes ${FIX_KINDS.join(", ")}, not "${bad}"`);
  const shift = text(flags, "shift");
  const shiftMs = shift === undefined ? undefined : parseShift(shift);
  if (shift !== undefined && shiftMs === undefined)
    fail(`--shift takes a time such as +1h02m or -30m, not "${shift}"`);
  const zone = text(flags, "zone");
  if (zone !== undefined && !normalZone(zone) && !offsetIn(zone, "2000-01-01 00:00:00"))
    fail(`--zone takes -03:00 or a zone name such as America/Argentina/Ushuaia, not "${zone}"`);
  const release = text(flags, "release");
  if (release !== undefined && !(RELEASES as readonly string[]).includes(release))
    fail(`--release takes ${RELEASES.join(", ")}, not "${release}"`);
  const nearText = text(flags, "near");
  const near = nearText === undefined ? NEAR_DEFAULT : parseNear(nearText);
  if (!near) fail(`--near takes a time and a distance such as 30m,2km, not "${nearText}"`);
  const track = texts(flags, "track")
    .flatMap((file) => {
      let xml = "";
      try {
        xml = readFileSync(file, "utf8");
      } catch {
        fail(`can't read the track ${file}`);
      }
      const points = parseGpx(xml);
      if (!points.length) fail(`the track ${file} has no timed points`);
      return points;
    })
    .toSorted((a, b) => a.at - b.at);
  let tags: FixOptions["tags"] = [];
  try {
    tags = parseTags(texts(flags, "tags"));
  } catch (error) {
    fail((error as Error).message);
  }
  const placeName = text(flags, "place");
  let place: FixOptions["place"];
  if (placeName !== undefined) {
    const town = await gazetteer.named(placeName);
    if (!town?.at)
      fail(
        `no town named "${placeName}" in exiftool's list of towns: try "Town,CC" with its country code`,
      );
    const t = town as NonNullable<typeof town> & { at: { lat: number; lon: number } };
    place = {
      name: t.town ?? placeName,
      lat: t.at.lat,
      lon: t.at.lon,
      ...(t.town ? { town: t.town } : {}),
      ...(t.state ? { state: t.state } : {}),
      ...(t.country ? { country: t.country } : {}),
      ...(t.countryCode ? { countryCode: t.countryCode } : {}),
    };
  }
  return {
    only: new Set(kinds as FixKind[]),
    track,
    near: near as NonNullable<typeof near>,
    tags,
    ...(shiftMs === undefined ? {} : { shiftMs }),
    ...optional("zone", zone),
    ...(place ? { place } : {}),
    ...Object.fromEntries(
      WORD_FLAGS.flatMap((k) =>
        k === "release" || text(flags, k) === undefined ? [] : [[k, text(flags, k)]],
      ),
    ),
    ...(release ? { release: release as Release } : {}),
  };
};

/** The lines of one list. */
export const listLines = (plan: Plan, list: (typeof LISTS)[number]): string[] => {
  if (list === "changes")
    return plan.changes.map(
      (c) => `  ${c.file}  ${c.field}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`,
    );
  if (list === "guesses")
    return plan.guesses.map((g) => `  ${g.file}  ${g.facts.join(", ")}: ${g.reason}`);
  return plan.gaps.map((g) => `  ${g.file}  missing ${g.facts.join(", ")}: ${g.fix}`);
};

/** Prints a plan's summary, its problems, and the lists asked for. */
export const report = (
  output: Output,
  verb: string,
  plan: Plan,
  extra: {
    files: number;
    skipped: readonly string[];
    dryRun: boolean;
    failed: readonly Failure[];
    written: number;
    lists: readonly string[];
  },
): void => {
  const pictures = plan.planned.length;
  const paired = plan.planned.filter((p) => p.unit.members.length > 1).length;
  const changed = new Set(plan.changes.map((c) => c.file)).size;
  const rows: [string, string][] = [
    ["changes", `${plan.changes.length} in ${count(changed, "file")}`],
    ["guesses", String(plan.guesses.length)],
    ["gaps", count(plan.gaps.length, "file")],
    ["problems", String(plan.problems.length)],
  ];
  if (extra.skipped.length)
    rows.push(["skipped", `${count(extra.skipped.length, "file")} meta doesn't read`]);
  rows.push(
    extra.dryRun ? ["written", "nothing (dry run)"] : ["written", count(extra.written, "file")],
  );
  if (extra.failed.length) rows.push(["failed", count(extra.failed.length, "file")]);
  output.summary(
    [
      `media meta ${verb}: ${count(extra.files, "file")}, ${count(pictures, "item")} (${paired} paired)`,
      ...rows.map(([k, v]) => `  ${k.padEnd(9)} ${v}`),
    ].join("\n"),
  );
  for (const f of extra.failed) output.error(`  failed  ${f.file}: ${f.error}`);
  if (plan.problems.length) {
    output.line("\nProblems:");
    for (const p of plan.problems) output.line(`  ${p.file} ${p.problem}`);
  }
  if (plan.unsure.length) {
    output.line("\nUnsure pairs:");
    for (const u of plan.unsure) output.line(`  ${u}`);
  }
  for (const list of LISTS) {
    if (!extra.lists.includes(list)) continue;
    const lines = listLines(plan, list);
    output.line(`\n${list[0]?.toUpperCase()}${list.slice(1)}:`);
    for (const l of lines.length ? lines : ["  none"]) output.line(l);
  }
  const hints = (["guesses", "gaps"] as const).filter(
    (l) => !extra.lists.includes(l) && (l === "guesses" ? plan.guesses.length : plan.gaps.length),
  );
  if (hints.length) output.line(`\nSee them in full with --list ${hints.join(",")}.`);
  output.result({
    files: extra.files,
    items: pictures,
    paired,
    dryRun: extra.dryRun,
    written: extra.written,
    changes: plan.changes,
    guesses: plan.guesses,
    gaps: plan.gaps,
    problems: plan.problems,
    unsure: plan.unsure,
    skipped: extra.skipped.map(shown),
    failed: extra.failed,
  });
};

/** Which lists to print: --list's, and every change in a dry run. */
export const listsFor = (flags: Flags, dryRun: boolean, hint: string): string[] => {
  const asked =
    text(flags, "list")
      ?.split(",")
      .map((l) => l.trim()) ?? [];
  const bad = asked.find((l) => !(LISTS as readonly string[]).includes(l));
  if (bad) throw new UsageError(`--list takes ${LISTS.join(", ")}, not "${bad}"`, hint);
  return dryRun && !asked.includes("changes") ? [...asked, "changes"] : asked;
};

/** Runs a fix over files already gathered. */
const fixFiles = async (tool: ExifTool, ctx: Context, files: string[]): Promise<number> => {
  const { flags, output } = ctx;
  const dryRun = flags["dry-run"] === true;
  const lists = listsFor(flags, dryRun, HINT);
  const gazetteer = new Gazetteer(tool);
  const options = await fillOptions(flags, gazetteer, HINT);
  const { reads, skipped } = await readFiles(tool, files);
  const plan = await planFix(reads, options, gazetteer);
  const { written, failed } = dryRun
    ? { written: 0, failed: [] }
    : await writePlan(
        tool,
        plan,
        flags["backup"] === true,
        output.progress(plan.writes.length, "writing"),
      );
  report(output, "fix", plan, { files: files.length, skipped, dryRun, failed, written, lists });
  return failed.length ? EXIT.failed : EXIT.ok;
};

export const fixCommand: Command = {
  name: "fix",
  summary: "Fix the facts inside files, in place: times, places, tags, words and format",
  usage: "<files or folders…>",
  flags: {
    ...FILL_FLAGS,
    backup: { help: "Keep an untouched copy beside each changed file (<name>_original)" },
    list: { value: "changes,guesses,gaps", help: "Print these in full after the summary" },
  },
  more: [
    "Give an originals (RAW) folder and its exports folder together, and each original and its",
    "exports get the same facts: matched by name, then by capture time and camera.",
    "With --dry-run it only shows the field-by-field changes: that is also the look-only report.",
    "",
    "Examples:",
    "  media meta fix ~/Pictures/antarctica --track ~/gps/antarctica.gpx",
    "  media meta fix ~/Originals/antarctica ~/Exports/antarctica --dry-run",
    '  media meta fix talk.pdf --title "What Survives Compression"',
  ],
  run: (ctx) => {
    const files = gather(paths(ctx.words, HINT));
    return withExifTool((tool) => fixFiles(tool, ctx, files));
  },
};
