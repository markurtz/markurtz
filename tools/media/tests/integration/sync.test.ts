// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// sync as Mark runs it, through bin/media, on a copy of the site's content, uploading to the
// site's local media folder: a Lightroom export goes up with its RAW's rating, and what it
// writes is what the site reads.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { readContent } from "../../../../apps/web/src/lib/content/files.ts";
import { photo, raw, scratch, sidecar, tagsOf } from "../helpers/media.ts";
import { putRecord, siteCopy } from "../helpers/site.ts";

const BIN = resolve("tools/media/bin/media");
const ANT = "studio/albums/antarctica";

/** Runs bin/media on a site, with no R2 keys: it uploads to the site's own media folder. */
const media = (site: string, cwd: string, ...args: string[]) => {
  const { MEDIA_DRIVER: _driver, ...env } = process.env;
  const r = spawnSync(BIN, args, { cwd, encoding: "utf8", env: { ...env, MEDIA_SITE: site } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe("media sync", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("an export goes up by its RAW's Lightroom rating, stripped, and the site reads it", async () => {
    const site = siteCopy();
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    const facts = {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:25:01",
      "ExifIFD:OffsetTimeOriginal": "-03:00",
      "XMP-photoshop:Country": "Antarctica",
      "XMP-iptcCore:AltTextAccessibility": "Penguins on the ice",
      "ExifIFD:SerialNumber": "123456789012",
      "GPS:GPSLatitude": 65.1,
      "GPS:GPSLatitudeRef": "S",
    };
    // The RAW's sidecar rates it 4 stars; the export carries no rating of its own.
    raw(d, "IMG_0001.CR3");
    sidecar(d, "IMG_0001.xmp");
    await photo(d, "IMG_0001.jpg", facts, { color: "#1d3b4f", width: 1200, height: 800 });
    await photo(d, "IMG_0002.jpg", { ...facts, "XMP-xmp:Rating": 1 }, { color: "#4f3b1d" });
    raw(d, "IMG_0003.CR3");
    putRecord(site, ANT, { kind: "album" });

    const sent = media(site, d, "sync", ".", "--to", ANT, "--yes");
    expect(sent).toMatchObject({ code: 0 });
    expect(sent.out).toContain("it left out 1 picture");
    expect(sent.out).toMatch(/new +01 +IMG_0001\.jpg/);
    expect(sent.out).toContain("IMG_0003.CR3: a RAW file never goes up; export it from Lightroom");

    const host = join(site, "public/media", ANT, "01");
    const copies = readdirSync(host).toSorted();
    expect(copies.map((f) => f.split("-")[0])).toEqual(["480", "960"]);
    const tags = tagsOf(join(host, copies[0] as string), "-a");
    expect(Object.keys(tags).join(" ")).not.toMatch(/GPS|Serial/);
    expect(tags).toMatchObject({ "XMP-photoshop:Country": "Antarctica" });

    const c = readContent(join(site, "src/content"));
    const album = c.studio.find((a) => a.slug === "antarctica");
    expect(album?.photos).toEqual([`${ANT}/01`]);

    // A second run sends nothing.
    expect(media(site, d, "sync", ".", "--quiet")).toMatchObject({
      code: 0,
      out: `${ANT}: 1 same. Nothing to send.\n`,
    });
    expect(existsSync(join(site, "public/media", ANT, "02"))).toBe(false);
  });
});
