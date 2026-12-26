// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The sample shoot, read as the app reads an album's folder: three cameras' pictures, each with
// the time and place its file gives, and a GoPro's clock found 3 h behind by the pictures the
// other cameras took at the same moments.
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { checkLocal } from "../../../../../src/app/albums/local.ts";
import { albumMedia } from "../../../../../src/app/albums/media.ts";
import { CachedExifTool, Caches } from "../../../../../src/app/cache.ts";
import { allRecords } from "../../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../../src/meta/places.ts";
import { streamsOf } from "../../../../../src/site/panel/places/clocks.ts";
import { spotOf } from "../../../../../src/site/panel/places/model.ts";
import { probe } from "../../../../../src/sync/make/video.ts";
import { sampleShoot, scratch } from "../../../../helpers/media.ts";
import { siteCopy } from "../../../../helpers/site.ts";

const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";

beforeEach(() => {
  vi.stubEnv("MANAGE_SITE", siteCopy());
  vi.stubEnv("MANAGE_DRIVER", "");
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

describe("the sample shoot", { tags: ["sanity"], timeout: 120_000 }, () => {
  test("reads as three cameras, the file GPS kept, and the GoPro 3 h behind", async () => {
    const d = scratch();
    const { pictures, track } = await sampleShoot(d);
    expect(pictures).toHaveLength(39);
    expect(track).toMatch(/track\.gpx$/u);
    const scanner = { tool, places: new Gazetteer(tool), probe, gallery: async () => undefined };
    const local = checkLocal({ albums: { [ANT]: [{ path: d }] } });
    const media = await albumMedia(scanner, local, ANT, {
      records: allRecords(),
      gallery: scanner.gallery,
    });
    const local39 = media.pictures.filter((p) => p.where !== "cloud");
    expect(local39).toHaveLength(39);
    const by = (name: RegExp) => local39.filter((p) => name.test(p.id));
    const [r8, gopro, phone] = [by(/IMG_52\d\d/u), by(/GOPR/u), by(/HEIC/u)];
    expect([r8.length, gopro.length, phone.length]).toEqual([15, 12, 12]);
    // The R8 says its zone and no point; the GoPro a point and no zone; the phone both.
    expect(r8.every((p) => p.facts.zone === "-03:00" && p.facts.lat === undefined)).toBe(true);
    expect(gopro.every((p) => !p.facts.zone && Number(p.facts.lat) < -54.8)).toBe(true);
    expect(phone.every((p) => p.facts.zone === "-03:00" && Number(p.facts.lon) < -68.29)).toBe(
      true,
    );
    // The track's points, as Time and place reads them: [ms, lat, lon].
    const points = [
      ...readFileSync(track, "utf8").matchAll(/lat="([^"]+)" lon="([^"]+)"><time>([^<]+)/gu),
    ].map((m) => [Date.parse(m[3] as string), Number(m[1]), Number(m[2])] as const);
    const streams = streamsOf(local39.map(spotOf), "Unknown camera", points);
    const gopro3h = streams.find((s) => /HERO12/u.test(s.name));
    // The R8 has no point to prove it by within one sitting; the phone, at the same moments, does.
    expect(gopro3h).toMatchObject({
      clock: "off",
      fix: { ms: 3 * 3_600_000, zone: "-03:00", against: "Apple iPhone 15 Pro", by: "moments" },
    });
  });
});
