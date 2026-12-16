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
import {
  fakePdftoppm,
  other,
  pdf,
  photo,
  raw,
  scratch,
  sidecar,
  tagsOf,
  video,
} from "../helpers/media.ts";
import { putRecord, siteCopy } from "../helpers/site.ts";

const BIN = resolve("tools/media/bin/media");
const ANT = "studio/albums/antarctica";

/**
 * Runs bin/media on a site with MEDIA_DRIVER set to nothing, so it uploads to the site's own media
 * folder and galleries to a local one, even when your .env says r2.
 */
const media = (site: string, cwd: string, ...args: (string | Record<string, string>)[]) => {
  const env = { ...process.env, MEDIA_DRIVER: "" };
  const extra = args.filter((a): a is Record<string, string> => typeof a !== "string");
  const words = args.filter((a): a is string => typeof a === "string");
  const r = spawnSync(BIN, words, {
    cwd,
    encoding: "utf8",
    env: { ...env, ...Object.assign({}, ...extra), MEDIA_SITE: site },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe("media sync", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("an export goes up by its RAW's Lightroom rating, stripped, and the site reads it", async () => {
    const site = siteCopy(true);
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

  test("a project's film, PDF and 3MF go up, and the site lists them", async () => {
    const site = siteCopy(true);
    const d = join(scratch(), "Coffee table");
    mkdirSync(d);
    video(
      d,
      "build.mp4",
      {
        "Keys:CreationDate": "2024:06:01 10:00:00-05:00",
        "XMP-photoshop:City": "Boston",
        "XMP-photoshop:Country": "United States",
        "XMP-iptcCore:AltTextAccessibility": "Gluing up the top",
      },
      { width: 160, height: 90 },
    );
    pdf(d, "Table plans.pdf");
    other(d, "leg.3mf");
    const project = "lab/projects/coffee-table";
    putRecord(site, project, { kind: "project" });
    const env = { MEDIA_PDFTOPPM: await fakePdftoppm() };
    const sent = media(site, d, env, "sync", ".", "--to", project, "--yes");
    expect(sent).toMatchObject({ code: 0, err: "" });
    expect(sent.out).toContain(`${project}: 3 new. Sent 3 files.`);

    const c = readContent(join(site, "src/content"));
    const table = c.projects.find((w) => w.slug === "coffee-table");
    expect(table?.downloads?.map((x) => [x.name, x.kind])).toEqual([
      // Files with no time take their numbers in name order.
      ["leg.3mf", "file"],
      ["Table plans.pdf", "pdf"],
    ]);
    expect(c.media.films.find((f) => f.key === `${project}/01`)).toMatchObject({
      copies: [1080],
      alt: "Gluing up the top",
    });
  });
});

describe("media sync to a client gallery", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("sends to the private bucket, makes a link the Worker's token check accepts, and removes it all", async () => {
    const { importSecret, verifyToken } = await import("@markurtz/media-contract/token");
    const { LOCAL_SECRET } = await import("../../src/shared/client.ts");
    const site = siteCopy();
    const bucket = scratch();
    const env = { MEDIA_CLIENT_DIR: bucket, CI: "" };
    const d = join(scratch(), "Lee party");
    mkdirSync(d);
    await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
    await photo(d, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
    const G = "studio/clients/lee-party";
    const sent = media(site, d, "sync", ".", "--to", "gallery", "lee-party", "--yes", env);
    expect(sent).toMatchObject({ code: 0, out: expect.stringContaining("2 new. Sent 2 photos.") });
    expect(existsSync(join(bucket, "galleries/lee-party/all.zip"))).toBe(true);
    const link = media(site, d, "catalog", "link", G, "--json", env);
    const url = (JSON.parse(link.out) as { url: string }).url;
    const claims = await verifyToken(url.split("#")[1] as string, await importSecret(LOCAL_SECRET));
    expect(claims).toMatchObject({ gallery: "lee-party", kind: "client" });
    expect(media(site, d, "catalog", "hosts", G, env)).toMatchObject({ code: 0 });
    expect(media(site, d, "catalog", "remove", G, "--yes", env)).toMatchObject({ code: 0 });
    const left = readdirSync(join(bucket, "galleries/lee-party"), {
      recursive: true,
      withFileTypes: true,
    });
    expect(left.filter((e) => e.isFile())).toEqual([]);
  });
});
