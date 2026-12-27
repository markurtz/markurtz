// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings file: which folders feed which album, checked, written and asked.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkLocal,
  foldersOf,
  isIn,
  known,
  realOf,
  keptBeside,
  LOCAL_FILE,
  readLocal,
  routesOf,
  stampOf,
  writeLocal,
} from "../../../../src/app/albums/local.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { scratch } from "../../../helpers/media.ts";
import { EMPTY, saveLocal } from "../../../helpers/settings.ts";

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

  test("is written checked, and refuses a change made from an old read", () => {
    const d = folders("Antarctica", "Antarctica/Day 2", "Party");
    const file = join(d, ".local", "settings.yaml");
    const stamp = stampOf(file);
    const local = writeLocal(
      {
        albums: {
          [`/${ANT}/`]: [{ path: join(d, "Antarctica") }],
          [LEE]: [{ path: join(d, "Party") }],
        },
      },
      stamp,
      file,
    );
    expect(local).toEqual({
      albums: {
        [ANT]: [{ path: join(d, "Antarctica") }],
        [LEE]: [{ path: join(d, "Party") }],
      },
      timeline: [],
    });
    expect(readFileSync(file, "utf8")).toMatch(/^# The Site manager's local settings/);
    expect(readLocal(file)).toEqual(local);
    expect(() => writeLocal(EMPTY, stamp, file)).toThrow("changed since they were read");
    // A folder already listed may be offline; a new one must be there.
    const gone = {
      ...local,
      albums: { ...local.albums, [LEE]: [{ path: join(d, "Gone") }] },
    };
    saveLocal(gone, file);
    expect(writeLocal(gone, stampOf(file), file).albums[LEE]).toEqual([{ path: join(d, "Gone") }]);
    const other = (path: string) => ({ ...local, albums: { [LEE]: [{ path }] } });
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
    // Folders of one album may nest: the nearer one holds beneath it.
    expect(
      checkLocal({ albums: { [ANT]: [{ path: "/a" }, { path: "/a/b" }] } }).albums[ANT],
    ).toHaveLength(2);
    writeFileSync(file, "  \n");
    expect(() => readLocal(file)).toThrow("the file is empty");
    // A key the settings never had, on the file or on a folder, is refused.
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/a" }] }, loose: ["/a"] })).toThrow(
      "loose",
    );
    expect(() => checkLocal({ albums: { [ANT]: [{ path: "/a", select: "4+ stars" }] } })).toThrow(
      "select",
    );
    // Settings from when a RAW could be written read with that line left out.
    expect(checkLocal({ writeRaw: true, timeline: [] })).toEqual(EMPTY);
    expect(checkLocal(null)).toEqual(EMPTY);
    expect(checkLocal({ albums: { [ANT]: [] } })).toEqual(EMPTY);
    expect(checkLocal({ timeline: ["~/T.json", "~"] }).timeline).toEqual([
      join(homedir(), "T.json"),
      homedir(),
    ]);
  });
});

describe("asking it", { tags: ["smoke"] }, () => {
  const local = checkLocal({
    albums: {
      [ANT]: [{ path: "/pics/ant" }, { path: "/drive/ant" }],
      [LEE]: [{ path: "/pics/ant/Day 2" }, { path: "/pics/lee" }],
    },
    timeline: ["/t/Timeline.json"],
  });

  test("lists every folder to read, outermost only", () => {
    expect(foldersOf(local)).toEqual(["/drive/ant", "/pics/ant", "/pics/lee"]);
    expect(foldersOf(EMPTY)).toEqual([]);
  });

  test("routes a folder by its nearest folder of the settings, never also by an outer one", () => {
    const routes = routesOf(local);
    expect(routes("/pics/ant")).toEqual([{ item: ANT }]);
    // Day 2 has its own attachment: it goes there alone, not also where /pics/ant goes.
    expect(routes("/pics/ant/Day 2/morning")).toEqual([{ item: LEE }]);
    expect(routes("/pics/other")).toEqual([]);
    expect(routes("/elsewhere")).toEqual([]);
    // One folder may feed two albums.
    const both = checkLocal({ albums: { [ANT]: [{ path: "/p" }], [LEE]: [{ path: "/p" }] } });
    expect(routesOf(both)("/p/x").map((r) => r.item)).toEqual([ANT, LEE]);
  });

  test("knows the paths it may read", () => {
    expect(known(local, "/pics/ant/a.jpg")).toBe("/pics/ant/a.jpg");
    expect(() => known(local, "/elsewhere/a.jpg")).toThrow("in no folder the Site manager reads");
    expect(isIn("/a/b", "/a/")).toBe(true);
    expect(isIn("/ab", "/a")).toBe(false);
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
      "in no folder the Site manager reads",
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
      "in no folder the Site manager reads",
    );
    expect(() => known(pics, join(dir, "pics", "relative", "a.jpg"))).toThrow(
      "in no folder the Site manager reads",
    );
    // A loop ends, read as where it stands.
    expect(realOf(join(dir, "pics", "loop"))).toBe(join(realOf(dir), "pics", "loop"));
  });
});
