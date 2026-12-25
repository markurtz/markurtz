// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Each album's history: writes kept by album beside the local settings, read newest first, and
// marked undone.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import {
  albumsOf,
  historyDir,
  historyFile,
  logEvent,
  logTo,
  logWrite,
  markUndone,
  readAll,
  readHistory,
  recoverWriting,
  startWriting,
  writingElsewhere,
  undoable,
} from "../../../../src/app/history/log.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { scratch } from "../../../helpers/media.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee";
const BENCH = "lab/projects/bench";

/** Settings with a trip folder sent to two albums, and a folder in it sent to a project. */
const setUp = () => {
  const d = scratch();
  const trip = join(d, "trip");
  const inner = join(trip, "private");
  mkdirSync(inner, { recursive: true });
  const file = join(d, "settings.yaml");
  saveLocal(
    {
      ...EMPTY,
      albums: {
        [ANT]: [{ path: trip }],
        [LEE]: [{ path: trip }],
        [BENCH]: [{ path: inner }],
      },
    },
    file,
  );
  return { d, trip, inner, file };
};

describe("the albums' history", { tags: ["sanity"] }, () => {
  test("files a write under its album when the folder was added through a link", () => {
    // A write names its file where it really is; macOS's temporary folder is such a link.
    const { d, trip } = setUp();
    const link = join(d, "linked");
    symlinkSync(trip, link);
    const local = { ...EMPTY, albums: { [ANT]: [{ path: link }] } };
    expect(albumsOf(local, join(trip, "a.jpg"))).toEqual([ANT]);
    expect(albumsOf(local, join(link, "a.jpg"))).toEqual([ANT]);
  });

  test("files a write under each album its files go to, by the nearest folder attached", () => {
    const { d, trip, inner, file } = setUp();
    const local = {
      ...EMPTY,
      albums: {
        [ANT]: [{ path: trip }],
        [LEE]: [{ path: trip }],
        [BENCH]: [{ path: inner }],
      },
    };
    expect(albumsOf(local, join(trip, "a.jpg"))).toEqual([ANT, LEE]);
    expect(albumsOf(local, join(inner, "b.jpg"))).toEqual([BENCH]);
    expect(albumsOf(local, join(d, "away", "c.jpg"))).toEqual([]);
    // Nearest by where each folder really is: a short link to the inner folder is still nearer.
    const short = join(d, "l");
    symlinkSync(inner, short);
    const linked = { ...EMPTY, albums: { [ANT]: [{ path: trip }], [BENCH]: [{ path: short }] } };
    expect(albumsOf(linked, join(inner, "b.jpg"))).toEqual([BENCH]);

    expect(logWrite(file, { title: "None", files: 0, undo: [], wrote: [] })).toBeUndefined();
    const at = new Date("2026-12-17T10:00:00Z");
    const one = logWrite(
      file,
      { title: "One", files: 1, undo: [{ files: [join(trip, "a.jpg")] }], wrote: [] },
      at,
    );
    const two = logWrite(
      file,
      { title: "Two", files: 1, undo: [{ files: [join(inner, "b.jpg")] }], wrote: [] },
      at,
    );
    const sent = logEvent(file, ANT, { title: "Sync", files: 3 });
    expect(sent?.kind).toBe("sync");
    expect(readHistory(file, ANT).map((e) => e.title)).toEqual(["Sync", "One"]);
    expect(readHistory(file, LEE).map((e) => e.title)).toEqual(["One"]);
    expect(readHistory(file, BENCH).map((e) => e.title)).toEqual(["Two"]);
    expect(readHistory(file, "studio/albums/none")).toEqual([]);
    // Each entry once, newest first; a line cut short is skipped.
    appendFileSync(historyFile(file, ANT), '{"id": "cut sho');
    writeFileSync(join(d, "history", "notes.txt"), "not a history");
    // A file of other lines in the folder (the panel's old save log) is read as no entries.
    writeFileSync(
      join(d, "history", "saves.jsonl"),
      '{"at":"2026-12-23T00:00:00Z","folder":"x","fields":[]}\nnull\n',
    );
    expect(readAll(file).map((e) => e.title)).toEqual(["Sync", "Two", "One"]);

    markUndone(file, one?.id as string, two?.id as string);
    expect(readHistory(file, LEE)[0]?.undoneBy).toBe(two?.id);
    expect(() => undoable(file, one?.id as string)).toThrow("One was undone already");
    expect(() => undoable(file, sent?.id as string)).toThrow(
      "Sync was a sync: sync again to change it",
    );
    expect(() => undoable(file, "nope")).toThrow(InputError);
    expect(undoable(file, two?.id as string).title).toBe("Two");
    const records = logTo(file, [ANT], {
      title: "Rename",
      files: 1,
      undo: [],
      wrote: [],
      records: true,
    });
    expect(() => undoable(file, records?.id as string)).toThrow(
      "Rename changed the media records too, so it can't be undone here: change the tags back",
    );
    expect(logTo(file, [], { title: "Nowhere", files: 0, undo: [], wrote: [] })).toBeUndefined();
    // An id names its process, so two launches writing in one millisecond never share one.
    expect(records?.id.endsWith(`-${process.pid}`)).toBe(true);
  });

  test("reads no history before there is any", () => {
    const { file } = setUp();
    expect(readAll(file)).toEqual([]);
  });
});

/** What puts a file's title back, as a write keeps it before writing. */
const undo = (file: string) => [{ files: [file], set: { title: "Old" }, clear: [] }];

describe("a write that never ended", { tags: ["regression"] }, () => {
  test("every whole line is listed, though its last was cut short as the app closed", () => {
    const { trip, file: local } = setUp();
    const w = startWriting(local, "Words");
    w.add(undo(join(trip, "a.jpg")));
    w.add(undo(join(trip, "b.jpg")));
    const journal = readdirSync(historyDir(local)).find((f) => f.startsWith("writing-"));
    appendFileSync(join(historyDir(local), journal as string), '[{"files":["/f/c.j');
    const [entry] = recoverWriting(local);
    expect(entry).toMatchObject({ title: "Words (stopped partway)", files: 2 });
    expect(readdirSync(historyDir(local)).some((f) => f.startsWith("writing-"))).toBe(false);
  });

  test("a title cut short is listed by a plain name; nothing written, nothing listed", () => {
    const { trip, file: local } = setUp();
    mkdirSync(historyDir(local), { recursive: true });
    // Kept by a process no longer running: no process has this id.
    writeFileSync(
      join(historyDir(local), "writing-99999999-1.json"),
      `{"tit\n${JSON.stringify(undo(join(trip, "a.jpg")))}\n`,
    );
    writeFileSync(join(historyDir(local), "writing-99999999-2.json"), '{"title":"None"}\n');
    expect(writingElsewhere(local)).toBe(false);
    expect(recoverWriting(local).map((e) => e.title)).toEqual(["Edits (stopped partway)"]);
  });

  test("another copy of the tool, still running, keeps its own", () => {
    const local = join(scratch(), "settings.yaml");
    mkdirSync(historyDir(local), { recursive: true });
    // The parent of this test's process: running, and not this one.
    const theirs = join(historyDir(local), `writing-${process.ppid}-1.json`);
    writeFileSync(theirs, `{"title":"Theirs"}\n${JSON.stringify(undo("/f/a.jpg"))}\n`);
    expect(writingElsewhere(local)).toBe(true);
    expect(recoverWriting(local)).toEqual([]);
    expect(existsSync(theirs)).toBe(true);
  });
});
