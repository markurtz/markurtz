// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings file: which folders feed which album, checked, written and asked.
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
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
  realOf,
  keptBeside,
  moveOldSaves,
  LOCAL_FILE,
  readLocal,
  REPORT_FILE,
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
    expect(LOCAL_FILE).toMatch(/tools\/manage\/\.local\/settings\.yaml$/);
    expect(readLocal(join(scratch(), "none.yaml"))).toEqual(EMPTY);
    expect(stampOf(join(scratch(), "none.yaml"))).toBe("none");
    // The staged copies and the save log go with the settings in use.
    expect(keptBeside("/a/b/settings.yaml")).toEqual({
      staged: "/a/b/staged",
      saves: "/a/b/saves.jsonl",
    });
  });

  test("a save log kept in the albums' history folder moves beside the settings, once", () => {
    const d = scratch();
    const settings = join(d, "settings.yaml");
    moveOldSaves(settings);
    expect(existsSync(join(d, "saves.jsonl"))).toBe(false);
    mkdirSync(join(d, "history"));
    writeFileSync(join(d, "history", "saves.jsonl"), "old\n");
    moveOldSaves(settings);
    expect(readFileSync(join(d, "saves.jsonl"), "utf8")).toBe("old\n");
    expect(existsSync(join(d, "history", "saves.jsonl"))).toBe(false);
    // One there already is kept, and the old one left.
    writeFileSync(join(d, "history", "saves.jsonl"), "older\n");
    moveOldSaves(settings);
    expect(readFileSync(join(d, "saves.jsonl"), "utf8")).toBe("old\n");
  });

  test("is written checked, and refuses a change made from an old read", () => {
    const d = folders("Antarctica", "Antarctica/Day 2", "Party");
    const file = join(d, ".local", "settings.yaml");
    const stamp = stampOf(file);
    const local = writeLocal(
      {
        albums: {
          [`/${ANT}/`]: [{ path: join(d, "Antarctica"), select: "4+ stars", skip: ["a.jpg"] }],
          [LEE]: [{ path: join(d, "Party") }],
        },
      },
      stamp,
      file,
    );
    expect(local).toEqual({
      albums: {
        [ANT]: [{ path: join(d, "Antarctica"), select: "4+ stars", skip: ["a.jpg"] }],
        [LEE]: [{ path: join(d, "Party"), skip: [] }],
      },
      timeline: [],
    });
    expect(readFileSync(file, "utf8")).toMatch(/^# The media app's local settings/);
    expect(readLocal(file)).toEqual(local);
    expect(() => writeLocal(EMPTY, stamp, file)).toThrow("changed since they were read");
    // A folder already listed may be offline; a new one must be there.
    const gone = {
      ...local,
      albums: { ...local.albums, [LEE]: [{ path: join(d, "Gone"), skip: [] }] },
    };
    saveLocal(gone, file);
    expect(writeLocal(gone, stampOf(file), file).albums[LEE]).toEqual([
      { path: join(d, "Gone"), skip: [] },
    ]);
    const other = (path: string) => ({ ...local, albums: { [LEE]: [{ path, skip: [] }] } });
    expect(() => writeLocal(other(join(d, "Other")), undefined, file)).toThrow("no such folder");
    expect(() => writeLocal({ ...local, timeline: [join(d, "Party")] }, undefined, file)).toThrow(
      "no such file",
    );
    expect(() => writeLocal(other("/"), undefined, file)).toThrow("whole disk");
    expect(() => writeLocal(other("/a\nb"), undefined, file)).toThrow("no line break");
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
    expect(() => checkLocal({ timeline: ["relative/path"] })).toThrow("give the whole path");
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
    // Settings from when the app had Local only folders read with those left out.
    expect(checkLocal({ albums: { [ANT]: [{ path: "/a" }] }, loose: ["/a"] })).toEqual({
      albums: { [ANT]: [{ path: "/a", skip: [] }] },
      timeline: [],
    });
    expect(checkLocal(null)).toEqual(EMPTY);
    expect(checkLocal({ albums: { [ANT]: [] } })).toEqual(EMPTY);
    expect(checkLocal({ timeline: ["~/T.json"] }).timeline).toEqual([join(homedir(), "T.json")]);
  });
});

describe("settings from when the app had Local only folders", { tags: ["smoke"] }, () => {
  test("say once, in the report, where each folder's pictures go now, then lose the list", () => {
    const d = scratch();
    const file = join(d, "settings.yaml");
    writeFileSync(
      file,
      `albums:\n  ${ANT}:\n    - path: /x\n  ${LEE}:\n    - path: /x\nloose:\n  - /x/held\n  - /y\n  - 3\n`,
    );
    const report = join(d, REPORT_FILE);
    writeFileSync(report, "/old: an earlier line\n");
    expect(readLocal(file)).toEqual({
      albums: { [ANT]: [{ path: "/x", skip: [] }], [LEE]: [{ path: "/x", skip: [] }] },
      timeline: [],
    });
    const said = [
      "/old: an earlier line",
      `/x/held: was Local only; its pictures now go to ${ANT} and ${LEE} with /x`,
      "/y: was Local only and is attached to no album; attach it to one to sync it",
      "",
    ].join("\n");
    expect(readFileSync(report, "utf8")).toBe(said);
    // Saved without them: read again, nothing more is said.
    expect(readFileSync(file, "utf8")).not.toContain("loose");
    readLocal(file);
    expect(readFileSync(report, "utf8")).toBe(said);
    // An empty or odd list just goes.
    writeFileSync(file, "loose: nothing\n");
    expect(readLocal(file)).toEqual(EMPTY);
    expect(readFileSync(report, "utf8")).toBe(said);
  });
});

describe("asking it", { tags: ["smoke"] }, () => {
  const local = checkLocal({
    albums: {
      [ANT]: [{ path: "/pics/ant", select: "4+ stars" }, { path: "/drive/ant" }],
      [LEE]: [{ path: "/pics/ant/Day 2", skip: ["x.jpg"] }, { path: "/pics/lee" }],
    },
    timeline: ["/t/Timeline.json"],
  });

  test("lists every folder to read, outermost only", () => {
    expect(foldersOf(local)).toEqual(["/drive/ant", "/pics/ant", "/pics/lee"]);
    expect(foldersOf(EMPTY)).toEqual([]);
  });

  test("routes a folder by its nearest folder of the settings, never also by an outer one", () => {
    const routes = routesOf(local);
    expect(routes("/pics/ant")).toEqual([{ item: ANT, select: "4+ stars", skip: [] }]);
    // Day 2 has its own attachment: it goes there alone, not also where /pics/ant goes.
    expect(routes("/pics/ant/Day 2/morning")).toEqual([{ item: LEE, skip: ["x.jpg"] }]);
    expect(routes("/pics/other")).toEqual([]);
    expect(routes("/elsewhere")).toEqual([]);
    // One folder may feed two albums.
    const both = checkLocal({ albums: { [ANT]: [{ path: "/p" }], [LEE]: [{ path: "/p" }] } });
    expect(routesOf(both)("/p/x").map((r) => r.item)).toEqual([ANT, LEE]);
  });

  test("leaves out the subfolders a folder doesn't take, keeping their files in sight", () => {
    const some = checkLocal({
      albums: {
        [ANT]: [{ path: "/p", skipFolders: ["RAW/", "/Day 2//Rejects", "RAW"] }],
        [LEE]: [
          { path: "/p", subfolders: false },
          { path: "/q", subfolders: true },
        ],
      },
    });
    // Tidied: each once, no slash at either end; subfolders shown only when off.
    expect(some.albums[ANT]).toEqual([
      { path: "/p", skip: [], skipFolders: ["Day 2/Rejects", "RAW"] },
    ]);
    expect(some.albums[LEE]).toEqual([
      { path: "/p", skip: [], subfolders: false },
      { path: "/q", skip: [] },
    ]);
    const routes = routesOf(some);
    // The folder itself always goes; a subfolder left out goes taking none of its files.
    expect(routes("/p")).toEqual([
      { item: ANT, skip: [] },
      { item: LEE, skip: [] },
    ]);
    expect(routes("/p/RAW/x")).toEqual([
      { item: ANT, skip: [], off: true },
      { item: LEE, skip: [], off: true },
    ]);
    expect(routes("/p/Day 2")).toEqual([
      { item: ANT, skip: [] },
      { item: LEE, skip: [], off: true },
    ]);
    expect(routes("/p/Day 2/Rejects")[0]).toEqual({ item: ANT, skip: [], off: true });
    expect(() =>
      checkLocal({ albums: { [ANT]: [{ path: "/p", skipFolders: ["../x"] }] } }),
    ).toThrow("../x isn't a folder inside it");
    expect(() =>
      checkLocal({ albums: { [ANT]: [{ path: "/p", skipFolders: ["a/./b"] }] } }),
    ).toThrow(InputError);
    // A route of its own can't be set in the file: only the folder's settings make one.
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/p", off: true }] } })).toThrow(
      InputError,
    );
  });

  test("knows the paths it may read", () => {
    expect(known(local, "/pics/ant/a.jpg")).toBe("/pics/ant/a.jpg");
    expect(() => known(local, "/elsewhere/a.jpg")).toThrow("in no folder the media app reads");
    expect(isIn("/a/b", "/a/")).toBe(true);
    expect(isIn("/ab", "/a")).toBe(false);
    expect(expand("~")).toBe(homedir());
  });

  test("follows links, so none leads out of the folders", () => {
    const dir = scratch();
    mkdirSync(join(dir, "pics"));
    mkdirSync(join(dir, "secret"));
    writeFileSync(join(dir, "secret", "key.pem"), "x");
    symlinkSync(join(dir, "secret"), join(dir, "pics", "out"));
    symlinkSync(join(dir, "pics"), join(dir, "linked"));
    const linked = checkLocal({ albums: { [ANT]: [{ path: join(dir, "linked") }] } });
    expect(() => known(linked, join(dir, "linked", "out", "key.pem"))).toThrow(
      "in no folder the media app reads",
    );
    // A folder reached through a link is still its folder, and its files keep the names the
    // library gives them.
    expect(known(linked, join(dir, "linked", "new.jpg"))).toBe(join(dir, "linked", "new.jpg"));
    expect(realOf(join(dir, "linked", "new.jpg"))).toBe(join(realOf(dir), "pics", "new.jpg"));
    expect(realOf("/")).toBe("/");
  });

  test("follows a link to nothing yet, so a write through it can't lead out", () => {
    const dir = scratch();
    mkdirSync(join(dir, "pics"));
    mkdirSync(join(dir, "secret"));
    symlinkSync(join(dir, "secret", "new.pem"), join(dir, "pics", "dangling.jpg"));
    symlinkSync("../secret/later", join(dir, "pics", "relative"));
    symlinkSync(join(dir, "pics", "loop"), join(dir, "pics", "loop"));
    const pics = checkLocal({ albums: { [ANT]: [{ path: join(dir, "pics") }] } });
    expect(realOf(join(dir, "pics", "dangling.jpg"))).toBe(join(realOf(dir), "secret", "new.pem"));
    expect(() => known(pics, join(dir, "pics", "dangling.jpg"))).toThrow(
      "in no folder the media app reads",
    );
    expect(() => known(pics, join(dir, "pics", "relative", "a.jpg"))).toThrow(
      "in no folder the media app reads",
    );
    // A loop ends, read as where it stands.
    expect(realOf(join(dir, "pics", "loop"))).toBe(join(realOf(dir), "pics", "loop"));
  });
});
