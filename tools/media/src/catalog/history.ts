// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog history [item] [--since date]` shows past runs from the records' histories,
 * newest first: when, which item, the command and what it changed.
 *
 * @module
 */

import type { Run } from "@markurtz/media-contract/records";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { count, EXIT } from "../shared/output.ts";
import { text } from "../shared/run.ts";
import { allRecords, itemOf, readRecord } from "./records.ts";

/** A run with the page path of its item. */
export interface ItemRun extends Run {
  readonly path: string;
}

/** A run's outcome counts as words, such as `3 uploaded, 1 skipped`. */
const counts = (r: Run): string =>
  Object.entries(r.counts ?? {})
    .map(([k, v]) => `${v} ${k}`)
    .join(", ");

const historyRun = async ({ output, flags, words }: Context): Promise<number> => {
  const hint = "media catalog history --help";
  if (words.length > 1) throw new UsageError("one item at most", hint);
  const since = text(flags, "since");
  if (since !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(since))
    throw new UsageError(`--since takes a date such as 2026-12-01, not "${since}"`, hint);
  let items;
  if (words[0] === undefined) items = allRecords();
  else {
    const item = itemOf(words[0], hint);
    const record = readRecord(item.path);
    if (!record)
      throw new Error(`${item.path} has no record: make one with media catalog new ${item.kind}`);
    items = [{ path: item.path, record }];
  }
  const runs: ItemRun[] = items
    .flatMap(({ path, record }) => record.runs.map((r) => ({ ...r, path })))
    .filter((r) => since === undefined || r.at.slice(0, 10) >= since)
    .toSorted((a, b) => b.at.localeCompare(a.at) || a.path.localeCompare(b.path));
  for (const r of runs) {
    output.line(`${r.at.slice(0, 16).replace("T", " ")}  ${r.path}  ${r.command}`);
    const done = counts(r);
    if (done) output.line(`    ${done}`);
    for (const n of r.notes ?? []) output.line(`    ${n}`);
  }
  output.summary(`${count(runs.length, "run")}${since === undefined ? "" : ` since ${since}`}.`);
  output.result(runs);
  return EXIT.ok;
};

export const historyCommand: Command = {
  name: "history",
  summary: "Show past runs and what they changed, newest first",
  usage: "[item]",
  flags: { since: { value: "date", help: "Only runs on or after this day, such as 2026-12-01" } },
  more: ["Example:", "  media catalog history studio/albums/antarctica --since 2026-12-01"],
  run: historyRun,
};
