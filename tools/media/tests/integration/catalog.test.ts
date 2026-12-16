// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The catalog as Mark runs it, through bin/media, on a copy of the site's content: what it writes
// is what the site reads.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { readContent } from "../../../../apps/web/src/lib/content/files.ts";
import { picture, scratch } from "../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../helpers/site.ts";

const BIN = resolve("tools/media/bin/media");

/** Runs bin/media on a site. */
const media = (site: string, cwd: string, ...args: string[]) => {
  const r = spawnSync(BIN, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, MEDIA_SITE: site },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe("media catalog", { tags: ["sanity"] }, () => {
  test("a new album and a changed record are what the site reads", async () => {
    const site = siteCopy(true);
    const d = join(scratch(), "Patagonia");
    mkdirSync(d);
    await picture(d, "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:02:01 10:00:00",
      "XMP-photoshop:City": "El Chaltén",
      "XMP-photoshop:Country": "Argentina",
      "XMP-iptcCore:CountryCode": "AR",
    });
    const made = media(site, d, "catalog", "new", "album", "--from", ".", "--yes");
    expect(made).toMatchObject({
      code: 0,
      out: expect.stringContaining("Made studio/albums/patagonia."),
    });

    putRecord(site, "studio/albums/antarctica", {
      kind: "album",
      next: 3,
      files: [imageEntry(1), imageEntry(2, { taken: "2024-12-23T10:00:00" })],
    });
    expect(
      media(site, d, "catalog", "set", "studio/albums/antarctica", "1", "--tags", "penguin").code,
    ).toBe(0);
    expect(media(site, d, "catalog", "draft", "studio/albums/antarctica", "2").code).toBe(0);
    // With the talk's and the paper's records the site needs.
    expect(media(site, d, "catalog", "list", "--quiet").out).toBe("4 items.\n");

    const c = readContent(join(site, "src/content"));
    const album = c.studio.find((a) => a.slug === "patagonia");
    expect(album).toMatchObject({ place: "El Chaltén, Argentina", dates: "Feb 1, 2025" });
    const antarctica = c.studio.find((a) => a.slug === "antarctica");
    expect(antarctica?.photos).toEqual(["studio/albums/antarctica/01"]);
  });
});
