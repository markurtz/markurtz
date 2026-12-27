// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What is left from before, as the command lists it: long-form gallery.yaml files,
// galleries sent before downloads and HDR grid copies, photos sent with the spot in their town, and
// links made before a link said what it shares.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { downloadKey, type Gallery, keys } from "@markurtz/media-contract/gallery";
import { newLinkId } from "@markurtz/media-contract/token";
import type { Local } from "../../src/app/albums/local.ts";
import { linkGallery } from "../../src/catalog/links.ts";
import { oldData } from "../../src/old-data.ts";
import {
  clientFromEnv,
  type LedgerEntry,
  ledgerKey,
  readJson,
  runsKey,
} from "../../src/shared/client.ts";
import { photo, scratch, tag, video } from "../helpers/media.ts";
import { EMPTY, saveLocal } from "../helpers/settings.ts";
import { siteCopy } from "../helpers/site.ts";
import { syncNow, tickAll } from "../helpers/sync.ts";

const G = "studio/clients/lee-party";
const ID = "lee-party";
const NONE = "Production: nothing from before is left.\n";
const LONG =
  "Galleries whose gallery.yaml is in the long form (open each in the Site manager and Convert):";
const SENDS = "Galleries sent before Screen downloads or HDR grid copies (Send each again):";
const LINKS =
  "Links still working from before links said what they share (make a new link, then revoke):";
const SPOTS =
  "Galleries whose photos' files name the spot in the town they were taken at (Send each again):";
const UNREAD = "Not read, so nothing is known of these:";
let folder = "";
let settings = "";

/** The list, as printed, with these folders in the local settings (the gallery's own, if not said). */
const listed = async (albums: Local["albums"] = { [G]: [{ path: folder }] }): Promise<string> => {
  saveLocal({ ...EMPTY, albums }, settings);
  const { text, none } = await oldData(false, settings);
  // How many galleries it read is left out here: a test of its own reads that.
  const list = text.replace(/ \(\d+ client galler(?:y|ies) read\)/, "");
  expect(none).toBe(list === NONE);
  return list;
};

/** The list with one heading and these lines under it. */
const under = (title: string, ...lines: string[]): string =>
  `Production:\n\n${title}\n${lines.map((l) => `  ${l}\n`).join("")}`;

/** A gallery with two photos sent to the local bucket, as this version sends it. */
const sent = async (): Promise<void> => {
  await photo(folder, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
  await photo(folder, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
  tickAll(G, folder);
  await syncNow([folder], { to: G });
};

/** Writes one of the bucket's JSON files. */
const store = (key: string, value: unknown): Promise<void> =>
  clientFromEnv(false).storage.put(key, Buffer.from(JSON.stringify(value)), "application/json");

beforeEach(() => {
  folder = join(scratch(), "Lee party");
  settings = join(scratch(), "settings.yaml");
  mkdirSync(folder);
  vi.stubEnv("MANAGE_SITE", siteCopy());
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("what is left from before", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("a gallery.yaml in the long form is listed; the short form, none, and an album are not", async () => {
    const yaml = join(folder, "gallery.yaml");
    expect(await listed()).toBe(NONE);
    writeFileSync(yaml, "title: Lee party\ndate: 2026-06-14\n");
    expect(await listed()).toBe(NONE);
    writeFileSync(yaml, "title: Lee party\nintro: Hello.\n");
    expect(await listed()).toBe(under(LONG, `${G}: ${yaml}`));
    expect((await oldData(true, settings)).text).toMatch(/^Dev \(0 client galleries read\):\n/);
    // An album's folder isn't a gallery's.
    expect(await listed({ "studio/albums/antarctica": [{ path: folder }] })).toBe(NONE);
    // What can't be read is said, never passed as fine.
    writeFileSync(yaml, "title: [unclosed\n");
    expect(await listed()).toContain(`${UNREAD}\n  ${G}: ${yaml} can't be read: `);
    writeFileSync(yaml, "just words\n");
    expect(await listed()).toBe(NONE);
    const gone = join(folder, "gone");
    expect(await listed({ [G]: [{ path: gone }] })).toBe(
      under(UNREAD, `${G}: its folder ${gone} isn't there (a drive unplugged?)`),
    );
  });

  test("says how many galleries it read, and checks nothing without exiftool", async () => {
    const text = async () => (await oldData(false, settings)).text;
    saveLocal({ ...EMPTY, albums: {} }, settings);
    expect(await text()).toBe(
      "Production: nothing from before is left (0 client galleries read).\n",
    );
    await sent();
    expect(await text()).toBe("Production: nothing from before is left (1 client gallery read).\n");
    vi.stubEnv("MANAGE_EXIFTOOL", join(scratch(), "not-there"));
    await expect(text()).rejects.toThrow("exiftool isn't here, so nothing was checked");
  });

  test("a gallery sent now has nothing old; one with no Screen download or HDR grid copy is listed", async () => {
    await sent();
    expect(await listed()).toBe(NONE);
    const { storage } = clientFromEnv(false);
    const gallery = (await readJson<Gallery>(storage, keys.gallery(ID))) as Gallery;
    const [first] = gallery.photos;
    await storage.delete(downloadKey(ID, first?.id as string, "screen"));
    await store(keys.gallery(ID), {
      ...gallery,
      photos: [{ ...first, hdr: true }, ...gallery.photos.slice(1)],
    });
    expect(await listed()).toBe(
      under(
        SENDS,
        `${ID}: 1 of 2 have no Screen download`,
        `${ID}: 1 HDR photos have no HDR grid copy`,
      ),
    );
    // A gallery whose list can't be read is said.
    await storage.put(keys.gallery(ID), Buffer.from("{ not json"), "application/json");
    expect(await listed()).toBe(under(UNREAD, `${ID}: its gallery.json can't be read`));
  });

  test("a photo whose files on the host name a spot in its town is listed, its own file there or not, until the next send", async () => {
    await sent();
    video(folder, "clip.mp4", { "Keys:CreationDate": "2026:06:14 21:00:00-05:00" });
    tickAll(G, folder);
    await syncNow([folder], { to: G });
    const { storage } = clientFromEnv(false);
    const gallery = (await readJson<Gallery>(storage, keys.gallery(ID))) as Gallery;
    // As a gallery sent before runs left the spot out.
    const runs = (await readJson<Record<string, unknown>[]>(storage, runsKey(ID))) ?? [];
    await store(
      runsKey(ID),
      runs.map((run) => Object.assign(run, { noSpot: undefined })),
    );
    expect(await listed()).toBe(NONE);
    const bucket = process.env["MANAGE_CLIENT_DIR"] as string;
    const [p1, p2, clip] = gallery.photos.map((p) => p.id) as [string, string, string];
    for (const key of [keys.screen(ID, p1), keys.share(ID, p2), keys.original(ID, clip)])
      tag(join(bucket, key), { "XMP-iptcCore:Location": "12 Main St" });
    // One with no Share download is read by its next one, and one with no file there names nothing.
    await storage.delete(keys.share(ID, p1));
    expect(await listed()).toBe(under(SPOTS, `${ID}: 3 of 3 name one (p1.jpg, p2.jpg, clip.mp4)`));
    await storage.delete(keys.screen(ID, p1));
    await storage.delete(keys.original(ID, p1));
    expect(await listed()).toContain(`${ID}: 2 of 3 name one (p2.jpg, clip.mp4)`);
    // The second's own file is gone, so it is cleaned on the host.
    rmSync(join(folder, "p2.jpg"));
    rmSync(join(folder, "clip.mp4"));
    await syncNow([folder], { to: G });
    expect(await listed()).toBe(NONE);
  });

  test("a working link made before links said what they share is listed; a new, expired or revoked one is not", async () => {
    await sent();
    await linkGallery(G, { download: true, shareSets: false });
    expect(await listed()).toBe(NONE);
    // As a link was made before: no word of what it shares.
    const before = (id: string, more: Partial<LedgerEntry> = {}): LedgerEntry => ({
      id,
      token: `${Buffer.from(JSON.stringify({ v: 1, i: id, g: ID, k: "c", d: 1 })).toString("base64url")}.sig`,
      download: true,
      made: "2026-01-02T03:04:05.000Z",
      ...more,
    });
    const [live, ended, revoked] = [newLinkId(), newLinkId(), newLinkId()];
    const client = clientFromEnv(false);
    const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(ID))) ?? [];
    await store(ledgerKey(ID), [
      ...ledger,
      before(live, { note: "for Lee" }),
      before(ended, { expires: Date.now() / 1000 - 60 }),
      before(revoked),
    ]);
    await client.kv(["put", `revoked:${revoked}`, "1"]);
    expect(await listed()).toBe(under(LINKS, `${ID}: link ${live}, made 2026-01-02, for Lee`));
    // With the revoked list unread, each may still work.
    writeFileSync(join(process.env["MANAGE_CLIENT_DIR"] as string, "kv.json"), "{ not json");
    expect(await listed()).toBe(
      under(
        LINKS,
        `${ID}: link ${live}, made 2026-01-02, for Lee, may be revoked`,
        `${ID}: link ${revoked}, made 2026-01-02, may be revoked`,
      ),
    );
  });
});
