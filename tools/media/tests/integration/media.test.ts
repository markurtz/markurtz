// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media command as Mark runs it: bin/media from another folder, with its own exiftool.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { FIXTURES, picture, raw, sidecar, scratch, tagsOf } from "../helpers/media.ts";

const BIN = resolve("tools/media/bin/media");

/** Runs bin/media in a folder. */
const media = (cwd: string, ...args: string[]) => {
  const r = spawnSync(BIN, args, { cwd, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe("media command", { tags: ["sanity"] }, () => {
  test("help, and a usage error's exit code", () => {
    const d = scratch();
    expect(media(d)).toMatchObject({
      code: 0,
      out: expect.stringContaining("meta  Fix the facts inside files"),
    });
    expect(media(d, "meta", "fix", "--help").out).toContain("--track <gpx>");
    expect(media(d, "meta", "fix", "--nope")).toMatchObject({
      code: 2,
      err: expect.stringContaining("media meta fix --help"),
    });
  });

  test("fixes originals and exports named from where it was typed, then a sheet round trip", async () => {
    const d = scratch();
    const t = {
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:05:00",
      "ExifIFD:SubSecTimeOriginal": "25",
    };
    raw(d, "IMG_0001.CR3", t);
    sidecar(d, "IMG_0001.xmp");
    await picture(d, "IMG_0001.jpg", t);
    const fixed = media(
      d,
      "meta",
      "fix",
      ".",
      "--track",
      join(FIXTURES, "track.gpx"),
      "--alt",
      "A penguin",
    );
    expect(fixed.code).toBe(0);
    expect(fixed.out).toContain("media meta fix: 3 files, 1 item (1 paired)");
    expect(fixed.out).toContain("written   2 files");
    expect(tagsOf(join(d, "IMG_0001.jpg"), "-XMP-photoshop:City", "-XMP-xmp:Rating")).toMatchObject(
      {
        "XMP-photoshop:City": "Ushuaia",
        "XMP-xmp:Rating": 4,
      },
    );

    expect(media(d, "meta", "sheet", ".", "-o", "edits.csv").code).toBe(0);
    const csv = readFileSync(join(d, "edits.csv"), "utf8");
    expect(csv).toContain("IMG_0001.jpg,,2024-12-24 10:05:00.25,-03:00,Ushuaia");
    expect(media(d, "meta", "apply", "edits.csv", "--quiet").out).toContain(
      "changes   0 in 0 files",
    );
    const shown = JSON.parse(media(d, "meta", "show", "IMG_0001.CR3", "--json").out) as {
      sidecar: string;
    }[];
    expect(shown[0]?.sidecar).toBe("IMG_0001.xmp");
  });
});
