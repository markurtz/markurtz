// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one-time move from .env's folder lines and the folders' .media.yaml files to the local
// settings file: it never sends a picture anywhere the old files didn't, says what it couldn't
// keep, and waits for a drive that isn't plugged in.
import * as fs from "node:fs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { readLocal, routesOf } from "../../../../src/app/albums/local.ts";
import {
  ENV_FILE,
  moveOldSettings,
  OLD_FILE,
  REPORT_FILE,
} from "../../../../src/app/albums/migrate.ts";
import { scratch } from "../../../helpers/media.ts";

// A folder named Locked can't be read, as a Mac's Photos Library can't.
vi.mock("node:fs", async (real) => {
  const was = await real<typeof fs>();
  return {
    ...was,
    readdirSync: ((path: string, options: never) => {
      if (String(path).endsWith("Locked")) throw new Error("operation not permitted");
      return was.readdirSync(path, options);
    }) as typeof fs.readdirSync,
  };
});

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

/** A .env naming these library folders and Timeline exports. */
const envWith = (d: string, folders: string[], timeline: string[] = []): string => {
  const env = join(d, ".env");
  writeFileSync(
    env,
    `R2_BUCKET=x\nMEDIA_LIBRARY="${folders.join(":")}"\n${timeline.length ? `export MEDIA_TIMELINE='${timeline.join(":")}'\n` : ""}OTHER=1\n`,
  );
  return env;
};

/** An old folder file. */
const old = (dir: string, text: string): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, OLD_FILE), text);
};

describe("moving the old settings", { tags: ["smoke"] }, () => {
  test("carries each folder's items, rule and skip list, then takes the lines out of .env", () => {
    const d = scratch();
    const pics = join(d, "Pictures");
    const ant = join(pics, "Antarctica");
    const loose = join(d, "Unsorted");
    mkdirSync(loose, { recursive: true });
    old(ant, `to:\n  - item: ${ANT}\n    select: 4+ stars\nskip:\n  - a.jpg\n`);
    old(join(ant, ".hidden"), `to:\n  - item: ${LEE}\n`);
    old(join(pics, "Empty"), "");
    writeFileSync(join(d, "Timeline.json"), "{}");
    const env = envWith(d, [pics, loose], [join(d, "Timeline.json")]);
    const file = join(d, "local", "settings.yaml");
    const moved = moveOldSettings(env, file);
    if (!moved?.moved) throw new Error("not moved");
    expect(moved.local).toEqual({
      albums: { [ANT]: [{ path: ant, select: "4+ stars", skip: ["a.jpg"] }] },
      loose: [pics, loose],
      timeline: [join(d, "Timeline.json")],
    });
    expect(moved.dropped).toEqual([]);
    expect(moved.oldFiles.toSorted()).toEqual(
      [ant, join(pics, "Empty")].map((f) => join(f, OLD_FILE)).toSorted(),
    );
    expect(readLocal(file)).toEqual(moved.local);
    expect(readFileSync(env, "utf8")).toBe("R2_BUCKET=x\nOTHER=1\n");
    expect(moved.report).toBe(join(d, "local", REPORT_FILE));
    expect(readFileSync(moved.report, "utf8")).toContain(join(ant, OLD_FILE));
    // Once only: the file is there now.
    expect(moveOldSettings(env, file)).toBeUndefined();
  });

  test("a folder with its own items goes there alone, never also where its outer folder goes", () => {
    const d = scratch();
    const trip = join(d, "Trip");
    old(trip, `to:\n  - item: ${ANT}\n`);
    old(join(trip, "Party"), `to:\n  - item: ${LEE}\n`);
    // Beneath, a folder of the same album with a rule of its own: kept, the nearer rule holds.
    old(join(trip, "Best"), `to:\n  - item: ${ANT}\n    select: 4+ stars\n`);
    const file = join(d, "settings.yaml");
    const moved = moveOldSettings(envWith(d, [d]), file);
    if (!moved?.moved) throw new Error("not moved");
    const routes = routesOf(moved.local);
    expect(routes(join(trip, "Party", "x"))).toEqual([{ item: LEE, skip: [] }]);
    expect(routes(join(trip, "Best"))).toEqual([{ item: ANT, select: "4+ stars", skip: [] }]);
    expect(routes(join(trip, "Day 1"))).toEqual([{ item: ANT, skip: [] }]);
    expect(moved.dropped).toEqual([]);
  });

  test("says what it couldn't keep, and keeps those folders from their outer folder's items", () => {
    const d = scratch();
    const trip = join(d, "Trip");
    old(trip, `to:\n  - item: ${ANT}\n`);
    old(join(trip, "Skip only"), "skip: [b.jpg]\n");
    old(join(trip, "Nothing"), "{}\n");
    old(join(trip, "Broken"), ": not yaml : [");
    old(join(trip, "Wrong shape"), "to: 3\n");
    old(join(trip, "Bad entry"), `to:\n  - item: ${LEE}\n  - nothing: 1\n`);
    old(join(trip, "Bad skip"), "skip: [3]\n");
    old(join(trip, "No item"), "to:\n  - item: nowhere\n");
    old(join(d, "Elsewhere"), "skip: [c.jpg]\n");
    mkdirSync(join(d, "Locked"));
    const file = join(d, "settings.yaml");
    const moved = moveOldSettings(envWith(d, [d]), file);
    if (!moved?.moved) throw new Error("not moved");
    const at = (name: string): string => join(trip, name);
    // Each now goes where its pictures match, as a folder with an old file naming no item did.
    expect(moved.local.loose.toSorted()).toEqual(
      [
        d,
        ...[
          "Skip only",
          "Nothing",
          "Broken",
          "Wrong shape",
          "Bad entry",
          "Bad skip",
          "No item",
        ].map(at),
      ].toSorted(),
    );
    expect(routesOf(moved.local)(at("Skip only"))).toEqual([]);
    expect(moved.dropped).toHaveLength(8);
    expect(moved.dropped).toEqual(
      expect.arrayContaining([
        `${join(d, "Elsewhere", OLD_FILE)}: names no item, so its skip list (c.jpg) isn't kept; its folder goes where its pictures match`,
        `${join(d, "Locked")}: can't be read (operation not permitted), so nothing beneath it was looked at`,
        `${join(at("Bad entry"), OLD_FILE)}: can't be read (an entry of \`to\` or \`skip\` isn't right); its folder now goes where its pictures match`,
        `${join(at("Bad skip"), OLD_FILE)}: can't be read (an entry of \`to\` or \`skip\` isn't right); its folder now goes where its pictures match`,
        `${join(at("Wrong shape"), OLD_FILE)}: can't be read (it isn't a list of \`to\` and \`skip\`); its folder now goes where its pictures match`,
        `${join(at("Skip only"), OLD_FILE)}: names no item, so its skip list (b.jpg) isn't kept; its folder goes where its pictures match`,
        expect.stringMatching(/Broken\/\.media\.yaml: can't be read \(.+\); its folder now goes/),
        expect.stringMatching(
          /^\/.+ for nowhere: .*not an item's page path.*; that folder goes where its pictures match$/,
        ),
      ]),
    );
    expect(readFileSync(moved.report, "utf8")).toContain("Not kept whole:");
  });

  test("a folder with a bad rule is left out alone; its album keeps the others", () => {
    const d = scratch();
    const good = join(d, "Good");
    const bad = join(d, "Bad");
    old(good, `to:\n  - item: ${ANT}\n`);
    old(bad, `to:\n  - item: ${ANT}\n    select: lots of stars\n`);
    const moved = moveOldSettings(envWith(d, [good, bad]), join(d, "settings.yaml"));
    if (!moved?.moved) throw new Error("not moved");
    expect(moved.local.albums).toEqual({ [ANT]: [{ path: good, skip: [] }] });
    expect(moved.local.loose).toEqual([bad]);
    expect(moved.dropped).toEqual([
      expect.stringMatching(/^\/.+\/Bad for studio\/albums\/antarctica: .+; that folder goes/),
    ]);
  });

  test("an item written with a slash at an end is the same item, once a folder", () => {
    const d = scratch();
    const one = join(d, "One");
    const two = join(d, "Two");
    old(one, `to:\n  - item: /${ANT}\n  - item: ${ANT}/\n`);
    old(two, `to:\n  - item: ${ANT}\n    select: 4+ stars\n`);
    const moved = moveOldSettings(envWith(d, [one, two]), join(d, "settings.yaml"));
    if (!moved?.moved) throw new Error("not moved");
    expect(moved.dropped).toEqual([]);
    expect(moved.local.albums).toEqual({
      [ANT]: [
        { path: one, skip: [] },
        { path: two, select: "4+ stars", skip: [] },
      ],
    });
  });

  test("waits, leaving .env, while a library folder isn't there", () => {
    const d = scratch();
    const gone = join(d, "Drive");
    const env = envWith(d, [d, gone]);
    const file = join(d, "settings.yaml");
    expect(moveOldSettings(env, file)).toEqual({ moved: false, missing: [gone] });
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(env, "utf8")).toContain("MEDIA_LIBRARY");
    // Plugged in, it moves.
    mkdirSync(gone);
    expect(moveOldSettings(env, file)).toMatchObject({ moved: true });
  });

  test("does nothing with no .env, or one naming no folders", () => {
    const d = scratch();
    const file = join(d, "settings.yaml");
    expect(moveOldSettings(join(d, ".env"), file)).toBeUndefined();
    writeFileSync(join(d, ".env"), "OTHER=1\n");
    expect(moveOldSettings(join(d, ".env"), file)).toBeUndefined();
    expect(existsSync(file)).toBe(false);
    expect(ENV_FILE).toMatch(/\/\.env$/);
    expect(ENV_FILE).not.toContain("tools");
  });
});
