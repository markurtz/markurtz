// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog list [kind] [--draft]` lists the items that have records, and `media catalog
 * show <item>` shows one item's facts and its numbered files with their state.
 *
 * @module
 */

import {
  fileNumber,
  ITEM_KINDS,
  shownFiles,
  type MediaRecord,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { count, EXIT } from "../shared/output.ts";
import { itemFileOf, readFacts, SUMMARY_FIELD } from "./items.ts";
import { allRecords, itemOf, readRecord } from "./records.ts";
import { existsSync } from "node:fs";

/** The date of a record's newest run, as YYYY-MM-DD, or a dash. */
const lastRun = (r: MediaRecord): string => r.runs[0]?.at.slice(0, 10) ?? "-";

const listRun = async ({ output, flags, words }: Context): Promise<number> => {
  const [kind, ...extra] = words;
  const hint = "media catalog list --help";
  if (extra.length) throw new UsageError(`one kind at most, not ${words.join(" ")}`, hint);
  if (kind !== undefined && !ITEM_KINDS.some((k) => k === kind))
    throw new UsageError(`no kind "${kind}": the kinds are ${ITEM_KINDS.join(", ")}`, hint);
  const drafts = flags["draft"] === true;
  const items = allRecords().filter(
    ({ record }) => (kind === undefined || record.kind === kind) && (!drafts || record.draft),
  );
  const width = Math.max(0, ...items.map((i) => i.path.length));
  for (const { path, record } of items)
    output.line(
      `${path.padEnd(width)}  ${count(record.files.length, "file").padStart(9)}  ${
        record.draft ? "draft" : "live "
      }  ${lastRun(record)}`,
    );
  output.summary(`${count(items.length, drafts ? "draft item" : "item")}.`);
  output.result(
    items.map(({ path, record }) => ({
      path,
      kind: record.kind,
      files: record.files.length,
      draft: record.draft === true,
      updated: record.runs[0]?.at,
    })),
  );
  return EXIT.ok;
};

export const listCommand: Command = {
  name: "list",
  summary: "List the items that have records",
  usage: "[kind]",
  flags: { draft: { help: "Only the drafts" } },
  run: listRun,
};

/** One file's line: its number, name, state and facts. */
export const fileLine = (f: RecordFile, cover: boolean): string =>
  [
    fileNumber(f.n).padStart(3),
    f.kind.padEnd(5),
    f.draft ? "draft" : "live ",
    cover ? "cover" : "     ",
    f.name,
    f.taken ?? "",
    [f.place?.town, f.place?.country].filter(Boolean).join(", "),
  ]
    .join("  ")
    .trimEnd();

const showRun = async ({ output, words }: Context): Promise<number> => {
  const hint = "media catalog show --help";
  if (words.length > 1) throw new UsageError("one item at a time", hint);
  const item = itemOf(words[0], hint);
  const record = readRecord(item.path);
  if (!record)
    throw new Error(`${item.path} has no record: make one with media catalog new ${item.kind}`);
  const file = itemFileOf(item);
  const facts = file && existsSync(file) ? readFacts(file) : {};
  const summary = SUMMARY_FIELD[item.kind];
  const cover = shownFiles(record).find((f) => f.n === record.cover) ?? shownFiles(record)[0];
  output.line(`${item.path}  ${record.draft ? "draft" : "live"}`);
  if (facts["title"]) output.line(`  title    ${String(facts["title"])}`);
  if (summary && facts[summary]) output.line(`  summary  ${String(facts[summary])}`);
  output.line(`  order    ${record.order}${record.list ? ` (${record.list.join(" ")})` : ""}`);
  if (record.select) output.line(`  select   ${record.select}`);
  if (record.names?.length) output.line(`  was      ${record.names.join(", ")}`);
  output.line(`  next     ${fileNumber(record.next)}`);
  output.line();
  for (const f of record.files) output.line(fileLine(f, f === cover));
  output.summary(
    `${count(record.files.length, "file")}, ${count(record.runs.length, "run")} in its history.`,
  );
  output.result({ path: item.path, facts, ...record });
  return EXIT.ok;
};

export const showCommand: Command = {
  name: "show",
  summary: "Show one item's facts and its numbered files",
  usage: "<item>",
  flags: {},
  more: ["Example:", "  media catalog show studio/albums/antarctica"],
  run: showRun,
};
