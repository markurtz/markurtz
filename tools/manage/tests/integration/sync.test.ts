// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Syncing as the app does, on a copy of the site's content, uploading to the site's local media
// folder: a Lightroom export goes up with its RAW's rating, and what it writes is what the site
// reads.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readContent } from "../../../../apps/web/src/lib/content/files.ts";
import {
  fakePdftoppm,
  hdrPhoto,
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
import { syncNow, tick, tickAll } from "../helpers/sync.ts";
import { checkHosts } from "../../src/catalog/upkeep.ts";
import { linkGallery } from "../../src/catalog/links.ts";
import { removeItem } from "../../src/catalog/remove.ts";
import type { ItemPlan } from "../../src/sync/send.ts";

const ANT = "studio/albums/antarctica";

/** Uploads go to the scratch site's own media folder and galleries to a local one, whatever .env says. */
beforeEach(() => {
  vi.stubEnv("MEDIA_DRIVER", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("syncing", { tags: ["sanity"], timeout: 60_000 }, () => {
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

    vi.stubEnv("MEDIA_SITE", site);
    // The 1-star export isn't ticked: it stays off.
    tick(ANT, [join(d, "IMG_0001.jpg"), join(d, "IMG_0003.CR3")]);
    const sent = await syncNow([d], { to: ANT });
    const plan = sent.plan.items[0] as ItemPlan;
    expect(plan).toMatchObject({
      leftOut: 1,
      steps: [{ outcome: "new", n: 1, name: "IMG_0001.jpg" }],
    });
    expect(plan.kept.join("\n")).toContain(
      "IMG_0003.CR3: a RAW file never goes up; export it from Lightroom",
    );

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
    expect((await syncNow([d])).results).toEqual([
      { path: ANT, counts: { same: 1 }, sent: 0, written: false },
    ]);
    expect(existsSync(join(site, "public/media", ANT, "02"))).toBe(false);
  });

  test("an HDR export gets gain-map JPEGs beside its WebP; an SDR export keeps its version", async () => {
    const site = siteCopy(true);
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    const facts = {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:25:01",
      "ExifIFD:OffsetTimeOriginal": "-03:00",
      "XMP-photoshop:Country": "Antarctica",
      "XMP-iptcCore:AltTextAccessibility": "A test pattern",
      "ExifIFD:SerialNumber": "123456789012",
      "GPS:GPSLatitude": 65.1,
      "GPS:GPSLatitudeRef": "S",
    };
    await hdrPhoto(d, "IMG_0001.jpg", facts, 1000);
    await photo(d, "IMG_0002.jpg", { ...facts, "ExifIFD:DateTimeOriginal": "2024:12:28 09:26:01" });
    putRecord(site, ANT, { kind: "album" });
    vi.stubEnv("MEDIA_SITE", site);
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });

    const host = join(site, "public/media", ANT);
    const hdr = readdirSync(join(host, "01")).toSorted();
    expect(hdr.map((f) => f.replace(/-[0-9a-f]{8}/, ""))).toEqual([
      "480-hdr.jpg",
      "480.webp",
      "960-hdr.jpg",
      "960.webp",
    ]);
    const tags = tagsOf(join(host, "01", hdr[0] as string), "-a");
    expect(tags).toMatchObject({
      "XMP-photoshop:Country": "Antarctica",
      "APP2:UniformResourceName": "urn:iso:std:iso:ts:21496:-1",
    });
    expect(Object.keys(tags).join(" ")).not.toMatch(/GPS|Serial/);
    expect(readdirSync(join(host, "02")).every((f) => f.endsWith(".webp"))).toBe(true);

    const c = readContent(join(site, "src/content"));
    const files = c.records.get(ANT)?.files ?? [];
    expect(files.map((f) => [f.n, f.hdr])).toEqual([
      [1, true],
      [2, undefined],
    ]);
    // Every copy is on the host, and a second run sends nothing.
    expect(await checkHosts(ANT)).toMatchObject({ missing: [], strays: [] });
    tickAll(ANT, d);
    expect((await syncNow([d], { to: ANT })).results).toEqual([
      { path: ANT, counts: { same: 2 }, sent: 0, written: false },
    ]);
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
    vi.stubEnv("MEDIA_SITE", site);
    vi.stubEnv("MEDIA_PDFTOPPM", await fakePdftoppm());
    tickAll(project, d);
    expect((await syncNow([d], { to: project })).results).toEqual([
      { path: project, counts: { new: 3 }, sent: 3, written: true },
    ]);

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

describe("syncing to a client gallery", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("sends to the private bucket, makes a link the Worker's token check accepts, and removes it all", async () => {
    const { importSecret, verifyToken } = await import("@markurtz/media-contract/token");
    const { LOCAL_SECRET } = await import("../../src/shared/client.ts");
    const site = siteCopy();
    const bucket = scratch();
    vi.stubEnv("MEDIA_SITE", site);
    vi.stubEnv("MEDIA_CLIENT_DIR", bucket);
    vi.stubEnv("CI", "");
    const d = join(scratch(), "Lee party");
    mkdirSync(d);
    await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
    await photo(d, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
    const G = "studio/clients/lee-party";
    tickAll(G, d);
    expect((await syncNow([d], { to: G })).results[0]).toMatchObject({
      counts: { new: 2 },
      sent: 2,
    });
    expect(existsSync(join(bucket, "galleries/lee-party/all.zip"))).toBe(true);
    const { url } = await linkGallery(G, {});
    const claims = await verifyToken(
      url?.split("#")[1] as string,
      await importSecret(LOCAL_SECRET),
    );
    expect(claims).toMatchObject({ gallery: "lee-party", kind: "client" });
    expect(await checkHosts(G)).toMatchObject({ missing: [], strays: [] });
    expect((await removeItem(G, { confirm: [G] })).removed).toBe(true);
    const left = readdirSync(join(bucket, "galleries/lee-party"), {
      recursive: true,
      withFileTypes: true,
    });
    expect(left.filter((e) => e.isFile())).toEqual([]);
  });
});
