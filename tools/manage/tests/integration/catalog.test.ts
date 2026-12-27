// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The catalog's jobs on a copy of the site's content: what they write is what the site reads.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { readContent } from "../../../../apps/web/src/lib/content/files.ts";
import { newItem } from "../../src/catalog/new.ts";
import { allRecords } from "../../src/catalog/records.ts";
import { picture, scratch } from "../helpers/media.ts";
import { editFile, imageEntry, listTags, putRecord, siteCopy } from "../helpers/site.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the catalog", { tags: ["sanity"] }, () => {
  test("a new album and a changed record are what the site reads", async () => {
    const site = siteCopy(true);
    vi.stubEnv("MANAGE_SITE", site);
    const d = join(scratch(), "Patagonia");
    mkdirSync(d);
    await picture(d, "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:02:01 10:00:00",
      "XMP-photoshop:City": "El Chaltén",
      "XMP-photoshop:Country": "Argentina",
      "XMP-iptcCore:CountryCode": "AR",
    });
    expect(await newItem({ kind: "album", from: d })).toMatchObject({
      path: "studio/albums/patagonia",
      made: true,
    });

    putRecord(site, "studio/albums/antarctica", {
      kind: "album",
      next: 3,
      files: [imageEntry(1), imageEntry(2, { taken: "2024-12-23T10:00:00" })],
    });
    listTags(site, { what: ["penguin"] });
    editFile(site, "studio/albums/antarctica", 1, { tags: { what: ["penguin"] } });
    editFile(site, "studio/albums/antarctica", 2, { draft: true });
    // With the records the site needs: the talk's and the paper's, Home's and the post's.
    expect(allRecords()).toHaveLength(6);

    const c = readContent(join(site, "src/content"));
    const album = c.studio.find((a) => a.slug === "patagonia");
    expect(album).toMatchObject({ place: "El Chaltén, Argentina", dates: "Feb 1, 2025" });
    const antarctica = c.studio.find((a) => a.slug === "antarctica");
    expect(antarctica?.photos).toEqual(["studio/albums/antarctica/01"]);
  });
});
