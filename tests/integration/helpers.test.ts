// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The mise helpers run as real commands in a temp copy of the repo (integration map rows 10 and
// 11): a media sync with the local driver uploads every size and writes a valid entry, and a
// second sync uploads nothing; the token and README generators' --check pass on the repo and fail
// once their output is edited by hand.
// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { mediaSchema } from "../../src/lib/content/schema";
import { repoCopy, writeIn } from "../helpers/fs";
import { photo } from "../helpers/photos";

const LIB = resolve(".config/mise/tasks");

/** Runs a helper with node inside a folder. */
const helper = (dir: string, script: string, args: string[] = []) => {
  const env = { ...process.env };
  delete env["MEDIA_DRIVER"];
  const r = spawnSync(process.execPath, [join(LIB, script), ...args], {
    cwd: dir,
    encoding: "utf8",
    env,
  });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe("the media sync", { tags: ["sanity"] }, () => {
  test("media N-090, media N-097: a sync uploads every size and writes a valid entry; a second uploads nothing", async () => {
    const repo = repoCopy();
    const album = readFileSync(join(repo, "content/studio/antarctica.yaml"), "utf8")
      .replace(/^slug: .*$/m, "slug: test-album")
      .replace(/^photos:\n(  - .*\n)+/m, "photos: []\n")
      .replace(/^film:\n(  .*\n)+/m, "")
      .replace(/^pin: true\n/m, "");
    writeIn(repo, "content/studio/test-album.yaml", album);
    const folder = join(repo, "shoot/test-album");
    writeIn(folder, ".keep", "");
    const tags = { time: "2024:12:24 10:00:00", offset: "-03:00", lat: -64.8, lon: -63.5 };
    await photo(folder, "IMG_0001.jpg", tags);
    await photo(folder, "IMG_0002.jpg", { ...tags, time: "2024:12:24 10:05:00" });
    writeIn(repo, "alt.yaml", "IMG_0001.jpg: A test photo.\nIMG_0002.jpg: Another test photo.\n");

    const first = helper(repo, "web/lib/media.ts", [
      folder,
      "--yes",
      "--alt-file",
      join(repo, "alt.yaml"),
    ]);
    // two photos, each at every width it is wide enough for
    expect(first.out).toMatch(/done +8 uploaded/);
    expect(first.code).toBe(0);
    const media = mediaSchema.parse(parse(readFileSync(join(repo, "content/media.yaml"), "utf8")));
    const added = media.images.filter((i) => i.key.startsWith("studio/test-album/"));
    expect(added).toHaveLength(2);
    for (const image of added) {
      const sizes = readdirSync(join(repo, "public/media", image.key));
      expect(sizes.toSorted()).toEqual(
        image.widths.map((w) => `${w}-${image.version}.webp`).toSorted(),
      );
    }

    const second = helper(repo, "web/lib/media.ts", [
      folder,
      "--yes",
      "--alt-file",
      join(repo, "alt.yaml"),
    ]);
    expect(second.out).toContain("Nothing to do: the album matches the folder.");
    expect(second.out).not.toMatch(/^upload /m);
    expect(second.code).toBe(0);
  });
});

/** A hand edit: one line added to a generated block, or one table row dropped. */
const addLine = (text: string): string => `${text}\n/* a hand edit */\n`;

const inBlock = (text: string): string =>
  text.replace(/(<!-- >>> site:[^>]+-->\n)/, "$1A hand edit.\n");

const dropRow = (text: string): string =>
  text.replace(/(<!-- table:[^>]+-->\n(?:.*\n){2})\|.*\n/, "$1");

describe("the generators", { tags: ["sanity"] }, () => {
  /** Each generator, a file it writes and a hand edit that puts the file out of step. */
  const GENERATORS = [
    ["repo/lib/tokens.ts", "src/styles/tokens.css", addLine],
    ["repo/lib/readme.ts", "README.md", inBlock],
    ["repo/lib/readme.ts", "content/README.md", addLine],
    ["repo/lib/readmes.ts", ".github/README.md", dropRow],
  ] as const;

  test.each(GENERATORS)(
    "%s --check passes on the repo, and fails once %s is edited by hand (test-pass N-095)",
    (script, file, edit) => {
      const repo = repoCopy();
      expect(helper(repo, script, ["--check"]).code).toBe(0);
      const text = readFileSync(join(repo, file), "utf8");
      writeFileSync(join(repo, file), edit(text));
      expect(readFileSync(join(repo, file), "utf8")).not.toBe(text);
      expect(helper(repo, script, ["--check"]).code).not.toBe(0);
    },
  );
});
