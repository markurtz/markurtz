// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Media records: their run history kept short, a sync's journal folded in, and one parse while a
// record's file is unchanged.
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import {
  journalFile,
  journalFileEntry,
  logRun,
  readRecord,
  recordPath,
  runLogFile,
  setJournalAside,
  withRun,
  writeRecord,
  writeRecordAsync,
} from "../../../src/catalog/records.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";

const RUNS_KEPT = 10;

const ANT = "studio/albums/antarctica";
let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_LOCAL", join(site, "local", "settings.yaml"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A record's file entry, as a sync journals it. */
const entry = (n: number) =>
  ({ ...imageEntry(n), name: `IMG_${n}.jpg` }) as Parameters<typeof journalFileEntry>[1];

/** A run of an older record: each file's outcome on it. */
const oldRun = (i: number) => ({
  at: `2024-12-${String(i + 1).padStart(2, "0")}T10:00:00Z`,
  command: "Site manager: sync",
  counts: { new: 1 },
  files: { "01": "new" as const },
});

describe("media records", { tags: ["smoke"] }, () => {
  test("an older record, its runs with each file's outcome, still reads", () => {
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1)], next: 2, runs: [oldRun(0)] });
    expect(readRecord(ANT)?.runs[0]).toMatchObject({ files: { "01": "new" } });
  });

  test("a new run keeps the last few, in counts and notes, with no file's outcome", () => {
    const runs = Array.from({ length: 14 }, (_, i) => oldRun(13 - i));
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1)], next: 2, runs });
    const r = readRecord(ANT);
    const ran = withRun(
      r!,
      "Site manager: sync",
      ["new tags: seal"],
      new Date("2025-01-01T00:00:00Z"),
      {
        same: 1,
      },
    );
    expect(ran.runs).toHaveLength(RUNS_KEPT);
    expect(ran.runs[0]).toEqual({
      at: "2025-01-01T00:00:00Z",
      command: "Site manager: sync",
      counts: { same: 1 },
      notes: ["new tags: seal"],
    });
    expect(ran.runs.every((run) => !("files" in run))).toBe(true);
    expect(ran.runs[1]?.at).toBe(runs[0]?.at);
    // No counts and no notes: neither is written.
    expect(withRun(r!, "Site manager: set", [], new Date(0), {}).runs[0]).toEqual({
      at: "1970-01-01T00:00:00Z",
      command: "Site manager: set",
    });
    writeRecord(ANT, ran);
    expect((parse(readFileSync(recordPath(ANT), "utf8")) as { runs: unknown[] }).runs).toHaveLength(
      RUNS_KEPT,
    );
  });

  test("the run log keeps each run in full, one line each, on this machine", () => {
    logRun(ANT, { ...oldRun(0) });
    logRun(ANT, { ...oldRun(1) });
    const lines = readFileSync(runLogFile(ANT), "utf8").trim().split("\n");
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { item: ANT, ...oldRun(0) },
      { item: ANT, ...oldRun(1) },
    ]);
    expect(runLogFile(ANT).startsWith(join(site, "local"))).toBe(true);
  });

  test("a journal's files are folded into a read until the record is written", () => {
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1)], next: 2 });
    journalFileEntry(ANT, readRecord(ANT)!.files[0]!);
    const two = { ...readRecord(ANT)!.files[0]!, n: 2, name: "IMG_0002.jpg" };
    journalFileEntry(ANT, two);
    // A line cut short as the app stopped is passed by.
    writeFileSync(journalFile(ANT), `${readFileSync(journalFile(ANT), "utf8")}{"n": 3, "ki`);
    const read = readRecord(ANT)!;
    expect(read.files.map((f) => f.n)).toEqual([1, 2]);
    expect(read.next).toBe(3);
    writeRecord(ANT, read);
    expect(existsSync(journalFile(ANT))).toBe(false);
    expect(readRecord(ANT)?.files.map((f) => f.n)).toEqual([1, 2]);
    // One site's journal is never another's.
    journalFileEntry(ANT, two);
    const ours = journalFile(ANT);
    vi.stubEnv("MANAGE_SITE", siteCopy());
    expect(journalFile(ANT)).not.toBe(ours);
    expect(readRecord(ANT)).toBeUndefined();
  });

  test("a sync's write while it sends keeps the files journalled as it was written", async () => {
    putRecord(site, ANT, { kind: "album", files: [], next: 1 });
    for (let n = 1; n <= 50; n += 1) journalFileEntry(ANT, entry(n));
    const snapshot = readRecord(ANT)!;
    const aside = setJournalAside(ANT);
    const writing = writeRecordAsync(ANT, snapshot, aside ?? null);
    // Sent while the record is written.
    journalFileEntry(ANT, entry(51));
    await writing;
    expect(readRecord(ANT)?.files.map((f) => f.n)).toEqual(
      Array.from({ length: 51 }, (_, i) => i + 1),
    );
    // The record file holds the first 50, the journal the one after.
    expect(
      (parse(readFileSync(recordPath(ANT), "utf8")) as { files: unknown[] }).files,
    ).toHaveLength(50);
    expect(existsSync(journalFile(ANT))).toBe(true);
    expect(setJournalAside(ANT)).toBeDefined();
    expect(setJournalAside(ANT)).toBeUndefined();
  });

  test("a first write with no journal folder yet makes none and needs none", async () => {
    putRecord(site, ANT, { kind: "album", files: [], next: 1 });
    const snapshot = readRecord(ANT)!;
    // Nothing was ever journalled on this machine: the folder isn't there.
    await writeRecordAsync(ANT, snapshot, null);
    expect(existsSync(dirname(journalFile(ANT)))).toBe(false);
    expect(readRecord(ANT)?.next).toBe(1);
  });

  test("a journal that ends leaves no note of the record it began over", async () => {
    putRecord(site, ANT, { kind: "album", files: [], next: 1 });
    journalFileEntry(ANT, entry(1));
    const base = `${journalFile(ANT).slice(0, -".jsonl".length)}.base`;
    const snapshot = readRecord(ANT)!;
    await writeRecordAsync(ANT, snapshot, setJournalAside(ANT) ?? null);
    expect(existsSync(base)).toBe(false);
    // A base an older run left behind is noted afresh by the next journal.
    writeFileSync(base, "stale");
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1, { alt: "typed" })], next: 2 });
    journalFileEntry(ANT, { ...entry(1), alt: "sent" });
    expect(readFileSync(base, "utf8")).not.toBe("stale");
    expect(readRecord(ANT)?.files[0]?.alt).toBe("sent");
  });

  test("parts set aside for writes that never landed are folded in oldest first", () => {
    putRecord(site, ANT, { kind: "album", files: [], next: 1 });
    journalFileEntry(ANT, entry(1));
    setJournalAside(ANT);
    journalFileEntry(ANT, { ...entry(1), alt: "later words" });
    journalFileEntry(ANT, entry(2));
    setJournalAside(ANT);
    journalFileEntry(ANT, entry(3));
    // The app stopped before either write landed.
    const read = readRecord(ANT)!;
    expect(read.files.map((f) => f.n)).toEqual([1, 2, 3]);
    expect(read.files[0]?.alt).toBe("later words");
  });

  test("a journal is folded over a record changed since only for the files it lacks", () => {
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1)], next: 2 });
    const old = { ...readRecord(ANT)!.files[0]!, alt: "old words" };
    journalFileEntry(ANT, old);
    journalFileEntry(ANT, { ...old, n: 2, name: "IMG_0002.jpg" });
    expect(readRecord(ANT)?.files[0]?.alt).toBe("old words");
    // The panel's own writer changes the record file.
    putRecord(site, ANT, {
      kind: "album",
      files: [imageEntry(1, { alt: "new words typed in the panel" })],
      next: 2,
    });
    const read = readRecord(ANT)!;
    expect(read.files.map((f) => [f.n, f.alt])).toEqual([
      [1, "new words typed in the panel"],
      [2, "old words"],
    ]);
  });

  test("a journal with no record yet reads as a new record of its files", () => {
    const f = { ...imageEntry(1) } as Parameters<typeof journalFileEntry>[1];
    journalFileEntry(ANT, f);
    expect(readRecord(ANT)).toMatchObject({ kind: "album", files: [{ n: 1 }], next: 2 });
  });

  test("a record is parsed once while its file is unchanged, and can't be changed by a reader", () => {
    const file = putRecord(site, ANT, { kind: "album", files: [imageEntry(1)], next: 2 });
    const first = readRecord(ANT)!;
    expect(readRecord(ANT)).toBe(first);
    expect(() => {
      (first.files as unknown[]).push(1);
    }).toThrow(TypeError);
    putRecord(site, ANT, { kind: "album", files: [imageEntry(1), imageEntry(2)], next: 3 });
    // The same size and time would read as unchanged: the test sets a new time.
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(readRecord(ANT)?.files).toHaveLength(2);
  });
});
