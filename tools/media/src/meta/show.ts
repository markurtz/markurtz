// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media meta show <files…>`: every fact a file keeps and the field it came from, with the
 * Lightroom rating and color label, and the files it pairs with.
 *
 * @module
 */

import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Command } from "../shared/args.ts";
import { EXIT } from "../shared/output.ts";
import { paths, withExifTool } from "../shared/run.ts";
import { readFiles, shown } from "./engine.ts";
import { FACT_NAMES, factText, type Read } from "./facts.ts";
import { gather, kindOf, stemOf } from "./files.ts";

const HINT = "media meta show --help";

/** The other files in a file's folder with its name: its RAW, export, video or sidecar. */
const partners = (file: string): string[] => {
  const stem = stemOf(file).toLowerCase();
  return readdirSync(dirname(file))
    .filter(
      (f) =>
        f !== basename(file) &&
        (stemOf(f).toLowerCase() === stem ||
          f.toLowerCase() === `${basename(file).toLowerCase()}.xmp`),
    )
    .map((f) => join(dirname(file), f));
};

/** One file's facts as a JSON-ready object. */
export const describe = (r: Read): Record<string, unknown> => ({
  file: shown(r.info.file),
  kind: r.info.kind,
  type: r.info.type,
  camera:
    r.info.model && r.info.make && r.info.model.startsWith(r.info.make)
      ? r.info.model
      : [r.info.make, r.info.model].filter(Boolean).join(" ") || undefined,
  lens: r.info.lens,
  serial: r.info.serial,
  sidecar: r.info.sidecar ? shown(r.info.sidecar) : undefined,
  pairs: partners(r.info.file)
    .filter((f) => kindOf(f) !== "sidecar")
    .map(shown),
  facts: Object.fromEntries(
    FACT_NAMES.filter((f) => factText(r.facts, f) !== "").map((f) => [
      f,
      { value: r.facts[f], from: r.sources[f] ?? "" },
    ]),
  ),
  utc: r.info.utc,
});

/** One file's facts as lines for people. */
export const showLines = (r: Read): string[] => {
  const d = describe(r);
  const head = [
    ["kind", `${r.info.kind}${r.info.type ? ` (${r.info.type})` : ""}`],
    ["camera", d["camera"]],
    ["lens", r.info.lens],
    ["serial", r.info.serial],
    ["sidecar", d["sidecar"]],
    ["pairs with", (d["pairs"] as string[]).join(", ")],
    ["UTC only", r.info.utc],
  ].filter(([, v]) => v) as [string, string][];
  const facts = FACT_NAMES.map((f) => [f, factText(r.facts, f), r.sources[f] ?? ""] as const);
  const width = Math.max(...[...head.map(([k]) => k), ...FACT_NAMES].map((k) => k.length));
  return [
    shown(r.info.file),
    ...head.map(([k, v]) => `  ${k.padEnd(width)}  ${v}`),
    ...facts.map(
      ([f, v, from]) =>
        `  ${f.padEnd(width)}  ${v === "" ? "-" : v.includes("\n") ? JSON.stringify(v) : v}${from ? `   (${from})` : ""}`,
    ),
  ];
};

export const showCommand: Command = {
  name: "show",
  summary: "Print every fact a file keeps and where each came from",
  usage: "<files…>",
  flags: {},
  run: (ctx) => {
    const files = gather(paths(ctx.words, HINT, "files"));
    return withExifTool(async (tool) => {
      const { reads } = await readFiles(tool, files);
      const skipped = files.filter((f) => !reads.some((r) => r.info.file === f));
      ctx.output.result(reads.map(describe));
      if (!ctx.output.mode.json)
        ctx.output.summary(reads.map((r) => showLines(r).join("\n")).join("\n\n"));
      for (const s of skipped) ctx.output.error(`${shown(s)}: not a file meta reads`);
      return reads.length ? EXIT.ok : EXIT.failed;
    });
  },
};
