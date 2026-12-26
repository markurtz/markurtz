// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery not sent yet, drafted from its folder for the dev site: the photos its first
// Send would send, into a folder of the preview's own, and nothing in the client storage.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { keys, type Gallery } from "@markurtz/media-contract/gallery";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import type { Scanner } from "../../../../src/app/scan.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { draftClient, drafter } from "../../../../src/site/clients/draft.ts";
import { writeTicked } from "../../../../src/sync/ticked.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { photo, scratch } from "../../../helpers/media.ts";
import { siteCopy } from "../../../helpers/site.ts";

const caches = new Caches();
const tool = new CachedExifTool(caches);
const LEE = "studio/clients/lee-party";

let clients = "";
let local = "";
let party = "";
let scanner: Scanner;

beforeEach(async () => {
  vi.stubEnv("MANAGE_SITE", siteCopy());
  vi.stubEnv("MANAGE_DRIVER", "");
  clients = scratch();
  vi.stubEnv("MANAGE_CLIENT_DIR", clients);
  vi.stubEnv("CI", "");
  const d = scratch();
  party = join(d, "Lee party");
  mkdirSync(party);
  for (const [name, when, color] of [
    ["a.jpg", "2024:12:28 09:00:00", "#111111"],
    ["b.jpg", "2024:12:28 10:00:00", "#222222"],
  ] as const)
    // oxlint-disable-next-line no-await-in-loop -- one picture at a time
    await photo(
      party,
      name,
      {
        "ExifIFD:DateTimeOriginal": when,
        "ExifIFD:OffsetTimeOriginal": "-03:00",
        "XMP-photoshop:City": "Ushuaia",
        "XMP-photoshop:Country": "Argentina",
        "XMP-iptcCore:CountryCode": "AR",
        "XMP-iptcCore:AltTextAccessibility": "A penguin",
      },
      { color },
    );
  local = join(d, "settings.yaml");
  saveLocal({ ...EMPTY, albums: { [LEE]: [{ path: party }] } }, local);
  scanner = { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

describe("a gallery's draft", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("holds what its first Send would send, with no zips, and nothing in the client storage", async () => {
    const dir = scratch();
    const draft = drafter({ scanner, localFile: local, dir });
    // A new gallery starts with nothing ticked, so a first Send would put up no page.
    expect(await draft("lee-party", {})).toBeUndefined();
    writeTicked(LEE, { on: [{ name: "a.jpg" }, { name: "b.jpg" }] }, "");
    const reading = await draft("lee-party", {});
    const page = JSON.parse(
      new TextDecoder().decode((await reading?.bytes(keys.gallery("lee-party"))) as Uint8Array),
    ) as Gallery;
    expect(page.photos.map((p) => p.file)).toEqual(["a.jpg", "b.jpg"]);
    expect(
      await reading?.bytes(keys.size("lee-party", "thumb", page.photos[0]?.id as string)),
    ).toBeTruthy();
    expect(existsSync(join(dir, "lee-party", "galleries/lee-party/all.zip"))).toBe(false);
    expect(readdirSync(clients)).toEqual([]);
    // Shown again, it is made again from the folder.
    expect(await (await draft("lee-party", {}))?.bytes(keys.gallery("lee-party"))).toBeTruthy();
  });

  test("is made in its own folder alone: the public host and the client bucket are never set up", async () => {
    writeTicked(LEE, { on: [{ name: "a.jpg" }] }, "");
    // Neither host can be reached here: one asked for would refuse for its missing keys.
    vi.stubEnv("MANAGE_DRIVER", "r2");
    vi.stubEnv("R2_BUCKET", "");
    const reading = await drafter({ scanner, localFile: local, dir: scratch() })("lee-party", {});
    expect(await reading?.bytes(keys.gallery("lee-party"))).toBeTruthy();
  });

  test("is none for a gallery with no folder attached", async () => {
    const draft = drafter({ scanner, localFile: local });
    expect(await draft("nobody", {})).toBeUndefined();
  });

  test("is none for a folder with nothing to send", async () => {
    const empty = join(scratch(), "empty");
    mkdirSync(empty);
    saveLocal({ ...EMPTY, albums: { [LEE]: [{ path: empty }] } }, local);
    expect(await drafter({ scanner, localFile: local })("lee-party", {})).toBeUndefined();
  });

  test("its client has no links to keep", () => {
    const client = draftClient(scratch(), true);
    expect(client.dev).toBe(true);
    expect(client.kv(["list"])).toBe("[]");
  });
});
