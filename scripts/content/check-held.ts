// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Lists every held fact (N-124, N-152): each `⟦guess⟧` and `[confirm …]` in the content files and
 * in the page copy under `src/lib/`, with its file and line, and every stand-in photo or film in
 * `content/media.yaml`. With `--launch` it exits non-zero while any is left, so the build for the
 * domain cannot ship a guess (N-101).
 *
 * Usage: node scripts/content/check-held.ts [--launch] [--quiet]
 *
 * @module
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { findHeld, type HeldMark } from "../../src/lib/held.ts";

/** Folders whose text can hold marks, and the file types to read in each. */
const SOURCES: readonly [string, RegExp][] = [
  ["content", /\.ya?ml$/],
  ["src/lib", /\.ts$/],
];

/** Files that define the marks rather than use them. */
const SKIP = new Set(["src/lib/held.ts"]);

/** One stand-in photo or film. */
export interface StandIn {
  readonly key: string;
  readonly kind: "image" | "film";
}

/** Every file under a folder, recursively. */
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

/** Every held mark under the given folders. */
export const scanMarks = (root = "."): HeldMark[] =>
  SOURCES.flatMap(([dir, pattern]) =>
    walk(join(root, dir))
      .filter((f) => pattern.test(f))
      .map((f) => relative(root, f))
      .filter((f) => !SKIP.has(f))
      .toSorted()
      .flatMap((f) => findHeld(f, readFileSync(join(root, f), "utf8"))),
  );

/** Every stand-in listed in a media file's text. */
export const standIns = (mediaYaml: string): StandIn[] => {
  const media = parse(mediaYaml) as {
    images?: { key: string; standin?: boolean }[];
    films?: { key: string; standin?: boolean }[];
  };
  return [
    ...(media.images ?? [])
      .filter((m) => m.standin)
      .map((m) => ({ key: m.key, kind: "image" as const })),
    ...(media.films ?? [])
      .filter((m) => m.standin)
      .map((m) => ({ key: m.key, kind: "film" as const })),
  ];
};

/** The report, one line per mark, then the totals. */
export const report = (marks: readonly HeldMark[], stand: readonly StandIn[]): string => {
  const guesses = marks.filter((m) => m.kind === "guess").length;
  const lines = marks.map(
    (m) => `${m.file}:${m.line}: ${m.kind === "guess" ? "guess  " : "confirm"} ${m.text}`,
  );
  const files = new Set(marks.map((m) => m.file)).size;
  return [
    ...lines,
    ...(stand.length
      ? [
          `content/media.yaml: ${stand.length} stand-ins (${stand.filter((s) => s.kind === "film").length} films)`,
        ]
      : []),
    `${marks.length} held marks in ${files} files: ${guesses} guesses, ${marks.length - guesses} to confirm; ${stand.length} stand-in media.`,
  ].join("\n");
};

/** Runs the check. Returns the exit code. */
export const main = (args: readonly string[], root = "."): number => {
  const { values } = parseArgs({
    args: [...args],
    options: { launch: { type: "boolean" }, quiet: { type: "boolean" } },
  });
  const marks = scanMarks(root);
  const stand = standIns(readFileSync(join(root, "content/media.yaml"), "utf8"));
  const text = report(marks, stand);
  console.log(values.quiet ? (text.split("\n").at(-1) ?? "") : text);
  if (values.launch && (marks.length || stand.length)) {
    console.error(
      "content:check-held: held facts remain; answer each one before the launch build.",
    );
    return 1;
  }
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
