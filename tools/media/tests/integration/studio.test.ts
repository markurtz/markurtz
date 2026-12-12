// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The studio tool as a real command in a temp copy of the repo: a sync with the local driver
// uploads every size and writes a valid entry, and a second sync uploads nothing.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { mediaSchema } from "../../../../src/lib/content/schema";
import { repoCopy, writeIn } from "../../../../tests/helpers/fs";
import { photo } from "../helpers/photos";

/** Runs the tool inside a folder, with the local driver. */
const studio = (dir: string, args: string[]) => {
  const env = { ...process.env };
  delete env["MEDIA_DRIVER"];
  const r = spawnSync(process.execPath, [resolve("tools/media/src/studio.ts"), ...args], {
    cwd: dir,
    encoding: "utf8",
    env,
  });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe("media:studio", { tags: ["sanity"] }, () => {
  test("a sync uploads every size and writes a valid entry; a second uploads nothing", async () => {
    const repo = repoCopy();
    const album = readFileSync(join(repo, "src/content/studio/antarctica.yaml"), "utf8")
      .replace(/^slug: .*$/m, "slug: test-album")
      .replace(/^photos:\n(  - .*\n)+/m, "photos: []\n")
      .replace(/^film:\n(  .*\n)+/m, "")
      .replace(/^pin: true\n/m, "");
    writeIn(repo, "src/content/studio/test-album.yaml", album);
    const folder = join(repo, "shoot/test-album");
    writeIn(folder, ".keep", "");
    const tags = { time: "2024:12:24 10:00:00", offset: "-03:00", lat: -64.8, lon: -63.5 };
    await photo(folder, "IMG_0001.jpg", tags);
    await photo(folder, "IMG_0002.jpg", { ...tags, time: "2024:12:24 10:05:00" });
    writeIn(repo, "alt.yaml", "IMG_0001.jpg: A test photo.\nIMG_0002.jpg: Another test photo.\n");

    const first = studio(repo, [folder, "--yes", "--alt-file", join(repo, "alt.yaml")]);
    // two photos, each at every width it is wide enough for
    expect(first.out).toMatch(/done +8 uploaded/);
    expect(first.code).toBe(0);
    const media = mediaSchema.parse(
      parse(readFileSync(join(repo, "src/content/media.yaml"), "utf8")),
    );
    const added = media.images.filter((i) => i.key.startsWith("studio/test-album/"));
    expect(added).toHaveLength(2);
    for (const image of added) {
      const sizes = readdirSync(join(repo, "public/media", image.key));
      expect(sizes.toSorted()).toEqual(
        image.widths.map((w) => `${w}-${image.version}.webp`).toSorted(),
      );
    }

    const second = studio(repo, [folder, "--yes", "--alt-file", join(repo, "alt.yaml")]);
    expect(second.out).toContain("Nothing to do: the album matches the folder.");
    expect(second.out).not.toMatch(/^upload /m);
    expect(second.code).toBe(0);
  });
});
