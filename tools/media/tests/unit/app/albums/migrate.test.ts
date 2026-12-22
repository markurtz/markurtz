// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one-time move from .env's folder lines and the folders' .media.yaml files to the local
// settings file: it never sends a picture anywhere the old files didn't, says what it couldn't
// keep, and waits for a drive that isn't plugged in.
import * as fs from "node:fs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { readLocal, REPORT_FILE, routesOf } from "../../../../src/app/albums/local.ts";
import {
  ENV_FILE,
  moveOldSettings,
  OLD_FILE,
  waitingMove,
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
      timeline: [join(d, "Timeline.json")],
    });
    // A library folder with nothing attached at or beneath it is said, to attach by hand.
    expect(moved.dropped).toEqual([
      `${loose}: is attached to no album; attach it to one to sync it`,
    ]);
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

  test("says what it couldn't keep, and that those folders now go with their outer folder", () => {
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
    const inner = [
      "Skip only",
      "Nothing",
      "Broken",
      "Wrong shape",
      "Bad entry",
      "Bad skip",
      "No item",
    ];
    // Each now goes with the folder it is in.
    expect(routesOf(moved.local)(at("Skip only"))).toEqual([{ item: ANT, skip: [] }]);
    expect(moved.dropped).toHaveLength(15);
    expect(moved.dropped).toEqual(
      expect.arrayContaining([
        `${join(d, "Elsewhere", OLD_FILE)}: names no item, so its skip list (c.jpg) isn't kept`,
        `${join(d, "Locked")}: can't be read (operation not permitted), so nothing beneath it was looked at`,
        `${join(at("Bad entry"), OLD_FILE)}: can't be read (an entry of \`to\` or \`skip\` isn't right)`,
        `${join(at("Bad skip"), OLD_FILE)}: can't be read (an entry of \`to\` or \`skip\` isn't right)`,
        `${join(at("Wrong shape"), OLD_FILE)}: can't be read (it isn't a list of \`to\` and \`skip\`)`,
        `${join(at("Skip only"), OLD_FILE)}: names no item, so its skip list (b.jpg) isn't kept`,
        expect.stringMatching(/Broken\/\.media\.yaml: can't be read \(.+\)$/),
        expect.stringMatching(/^\/.+ for nowhere: .*not an item's page path/),
        ...inner.map(
          (n) =>
            `${at(n)}: now goes with the folder it is in; attach it to its own album to keep it apart`,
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
    expect(moved.dropped).toEqual([
      expect.stringMatching(/^\/.+\/Bad for studio\/albums\/antarctica: .+not a rule/),
      `${bad}: is attached to no album; attach it to one to sync it`,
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
    expect(waitingMove(env, file)).toEqual({ missing: [gone] });
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(env, "utf8")).toContain("MEDIA_LIBRARY");
    // Plugged in, it moves.
    mkdirSync(gone);
    expect(waitingMove(env, file)).toEqual({ missing: [] });
    expect(moveOldSettings(env, file)).toMatchObject({ moved: true });
    expect(waitingMove(env, file)).toBeUndefined();
  });

  test("moves without the folders that aren't there, when asked, and says so", () => {
    const d = scratch();
    const here = join(d, "Here");
    old(here, `to:\n  - item: ${ANT}\n`);
    const gone = join(d, "Drive");
    const env = envWith(d, [here, gone]);
    const file = join(d, "settings.yaml");
    const moved = moveOldSettings(env, file, { without: true });
    expect(moved).toMatchObject({ moved: true });
    expect(readLocal(file).albums[ANT]?.map((f) => f.path)).toEqual([here]);
    expect(moved?.moved === true && moved.dropped).toEqual([
      `${gone}: wasn't plugged in, so its ${OLD_FILE} files weren't moved; attach it to an album when it is back`,
    ]);
    expect(readFileSync(join(d, REPORT_FILE), "utf8")).toContain(`${gone}: wasn't plugged in`);
    expect(readFileSync(env, "utf8")).not.toContain("MEDIA_LIBRARY");
    expect(waitingMove(env, file)).toBeUndefined();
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
