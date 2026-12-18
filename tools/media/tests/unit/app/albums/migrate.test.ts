// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one-time move from .env's folder lines and the folders' .media.yaml files to the local
// settings file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readLocal } from "../../../../src/app/albums/local.ts";
import { ENV_FILE, moveOldSettings, OLD_FILE } from "../../../../src/app/albums/migrate.ts";
import { scratch } from "../../../helpers/media.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

describe("moving the old settings", { tags: ["smoke"] }, () => {
  test("reads .env and every folder file once, then takes the lines out of .env", () => {
    const d = scratch();
    const pics = join(d, "Pictures");
    const ant = join(pics, "Antarctica");
    const party = join(pics, "Party");
    const loose = join(d, "Unsorted");
    for (const f of [ant, join(ant, ".hidden"), join(party, "Day 2"), loose, join(d, "Bad")])
      mkdirSync(f, { recursive: true });
    writeFileSync(
      join(ant, OLD_FILE),
      `to:\n  - item: ${ANT}\n    select: 4+ stars\nskip:\n  - a.jpg\n`,
    );
    writeFileSync(join(ant, ".hidden", OLD_FILE), `to:\n  - item: ${LEE}\n`);
    writeFileSync(join(party, "Day 2", OLD_FILE), `to:\n  - item: ${LEE}\n  - nothing: 1\n`);
    writeFileSync(join(party, OLD_FILE), "skip: [b.jpg]\n");
    writeFileSync(join(d, "Bad", OLD_FILE), "to:\n  - item: nowhere\n");
    writeFileSync(join(pics, OLD_FILE), ": not yaml : [");
    writeFileSync(join(d, "Timeline.json"), "{}");
    const env = join(d, ".env");
    writeFileSync(
      env,
      `R2_BUCKET=x\nMEDIA_LIBRARY="${pics}:${loose}:${join(d, "Bad")}:${join(d, "Gone")}"\nexport MEDIA_TIMELINE='${join(d, "Timeline.json")}'\nOTHER=1\n`,
    );
    const file = join(d, "local", "settings.yaml");
    const moved = moveOldSettings(env, file);
    expect(moved?.local).toEqual({
      albums: {
        [ANT]: [{ path: ant, select: "4+ stars", skip: ["a.jpg"] }],
        [LEE]: [{ path: join(party, "Day 2"), skip: [] }],
      },
      // The library folders attached to nothing, offline ones included.
      loose: [pics, loose, join(d, "Bad"), join(d, "Gone")],
      timeline: [join(d, "Timeline.json")],
    });
    expect(moved?.dropped).toHaveLength(1);
    expect(moved?.dropped[0]).toMatch(/^nowhere: "nowhere" is not an item's page path/);
    expect(moved?.oldFiles.toSorted()).toEqual(
      [pics, ant, party, join(party, "Day 2"), join(d, "Bad")]
        .map((f) => join(f, OLD_FILE))
        .toSorted(),
    );
    expect(readLocal(file)).toEqual(moved?.local);
    expect(readFileSync(env, "utf8")).toBe("R2_BUCKET=x\nOTHER=1\n");
    // Once only: the file is there now.
    expect(moveOldSettings(env, file)).toBeUndefined();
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
