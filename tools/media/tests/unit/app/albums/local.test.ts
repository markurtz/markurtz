// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings file: which folders feed which album, checked, written and asked.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkLocal,
  EMPTY,
  expand,
  foldersOf,
  isIn,
  known,
  LOCAL_FILE,
  readLocal,
  routesOf,
  saveLocal,
  stampOf,
  writeLocal,
} from "../../../../src/app/albums/local.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { scratch } from "../../../helpers/media.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

/** A scratch folder with the folders named made in it. */
const folders = (...names: string[]): string => {
  const d = scratch();
  for (const n of names) mkdirSync(join(d, n), { recursive: true });
  return d;
};

describe("the file", { tags: ["smoke"] }, () => {
  test("lives beside the app, never committed, and is empty until written", () => {
    expect(LOCAL_FILE).toMatch(/tools\/media\/\.local\/settings\.yaml$/);
    expect(readLocal(join(scratch(), "none.yaml"))).toEqual(EMPTY);
    expect(stampOf(join(scratch(), "none.yaml"))).toBe("none");
  });

  test("is written checked, and refuses a change made from an old read", () => {
    const d = folders("Antarctica", "Antarctica/Day 2", "Party", "Loose");
    const file = join(d, ".local", "settings.yaml");
    const stamp = stampOf(file);
    const local = writeLocal(
      {
        albums: {
          [`/${ANT}/`]: [{ path: join(d, "Antarctica"), select: "4+ stars", skip: ["a.jpg"] }],
          [LEE]: [{ path: join(d, "Party") }],
        },
        loose: [join(d, "Loose"), join(d, "Loose")],
      },
      stamp,
      file,
    );
    expect(local).toEqual({
      albums: {
        [ANT]: [{ path: join(d, "Antarctica"), select: "4+ stars", skip: ["a.jpg"] }],
        [LEE]: [{ path: join(d, "Party"), skip: [] }],
      },
      loose: [join(d, "Loose")],
      timeline: [],
    });
    expect(readFileSync(file, "utf8")).toMatch(/^# The media app's local settings/);
    expect(readLocal(file)).toEqual(local);
    expect(() => writeLocal(EMPTY, stamp, file)).toThrow("changed since they were read");
    // A folder already listed may be offline; a new one must be there.
    saveLocal({ ...local, loose: [join(d, "Gone")] }, file);
    expect(writeLocal({ ...local, loose: [join(d, "Gone")] }, stampOf(file), file).loose).toEqual([
      join(d, "Gone"),
    ]);
    expect(() => writeLocal({ ...local, loose: [join(d, "Other")] }, undefined, file)).toThrow(
      "no such folder",
    );
    expect(() => writeLocal({ ...local, timeline: [join(d, "Party")] }, undefined, file)).toThrow(
      "no such file",
    );
    expect(() => writeLocal({ ...local, loose: ["/"] }, undefined, file)).toThrow("whole disk");
    expect(() => writeLocal({ ...local, loose: ["/a\nb"] }, undefined, file)).toThrow(
      "no line break",
    );
    writeFileSync(join(d, "Timeline.json"), "{}");
    expect(writeLocal({ timeline: [join(d, "Timeline.json")] }, undefined, file).timeline).toEqual([
      join(d, "Timeline.json"),
    ]);
  });

  test("names what isn't right", () => {
    const d = scratch();
    const file = join(d, "settings.yaml");
    writeFileSync(file, "albums: 3\n");
    expect(() => readLocal(file)).toThrow(InputError);
    expect(() => readLocal(file)).toThrow(`${file}: albums:`);
    expect(() => checkLocal({ albums: { nowhere: [] } })).toThrow("not an item's page path");
    expect(() => checkLocal({ loose: ["relative/path"] })).toThrow("give the whole path");
    expect(() =>
      checkLocal({ albums: { [ANT]: [{ path: "/a" }], [`${ANT}/`]: [{ path: "/b" }] } }),
    ).toThrow("listed twice");
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/a" }, { path: "/a" }] } })).toThrow(
      "attached to studio/albums/antarctica twice",
    );
    // Folders of one album may nest: the nearer one's rule holds beneath it.
    expect(
      checkLocal({ albums: { [ANT]: [{ path: "/a" }, { path: "/a/b" }] } }).albums[ANT],
    ).toHaveLength(2);
    writeFileSync(file, "  \n");
    expect(() => readLocal(file)).toThrow("the file is empty");
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/a", select: "lots" }] } })).toThrow(
      "not a rule",
    );
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/a" }] }, loose: ["/a"] })).toThrow(
      "can't be Local only too",
    );
    expect(checkLocal(null)).toEqual(EMPTY);
    expect(checkLocal({ albums: { [ANT]: [] } })).toEqual(EMPTY);
    expect(checkLocal({ loose: ["~/Pictures"] }).loose).toEqual([join(homedir(), "Pictures")]);
  });
});

describe("asking it", { tags: ["smoke"] }, () => {
  const local = checkLocal({
    albums: {
      [ANT]: [{ path: "/pics/ant", select: "4+ stars" }, { path: "/drive/ant" }],
      [LEE]: [{ path: "/pics/ant/Day 2", skip: ["x.jpg"] }],
    },
    loose: ["/pics/loose", "/pics"],
    timeline: ["/t/Timeline.json"],
  });

  test("lists every folder to read, outermost only", () => {
    expect(foldersOf(local)).toEqual(["/drive/ant", "/pics"]);
    expect(foldersOf(EMPTY)).toEqual([]);
  });

  test("routes a folder by its nearest folder of the settings, never also by an outer one", () => {
    const routes = routesOf(local);
    expect(routes("/pics/ant")).toEqual([{ item: ANT, select: "4+ stars", skip: [] }]);
    // Day 2 has its own attachment: it goes there alone, not also where /pics/ant goes.
    expect(routes("/pics/ant/Day 2/morning")).toEqual([{ item: LEE, skip: ["x.jpg"] }]);
    expect(routes("/pics/loose")).toEqual([]);
    expect(routes("/pics/other")).toEqual([]);
    expect(routes("/elsewhere")).toEqual([]);
    // A Local only folder inside an attached one stops the outer album's route.
    const held = checkLocal({
      albums: { [ANT]: [{ path: "/p" }], [LEE]: [{ path: "/p" }] },
      loose: ["/p/held"],
    });
    expect(routesOf(held)("/p/x").map((r) => r.item)).toEqual([ANT, LEE]);
    expect(routesOf(held)("/p/held/y")).toEqual([]);
  });

  test("knows the paths it may read", () => {
    expect(known(local, "/pics/ant/a.jpg")).toBe("/pics/ant/a.jpg");
    expect(() => known(local, "/elsewhere/a.jpg")).toThrow("in no folder the media app reads");
    expect(isIn("/a/b", "/a/")).toBe(true);
    expect(isIn("/ab", "/a")).toBe(false);
    expect(expand("~")).toBe(homedir());
  });
});
