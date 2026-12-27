// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What is left from before v0.5.0, as the command lists it: long-form gallery.yaml files,
// galleries sent before downloads and HDR grid copies, and links made before a link said what it
// shares.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { downloadKey, type Gallery, keys } from "@markurtz/media-contract/gallery";
import { newLinkId, toBase64Url } from "@markurtz/media-contract/token";
import type { Local } from "../../src/app/albums/local.ts";
import { linkGallery } from "../../src/catalog/links.ts";
import { oldData } from "../../src/old-data.ts";
import { clientFromEnv, type LedgerEntry, ledgerKey, readJson } from "../../src/shared/client.ts";
import { photo, scratch } from "../helpers/media.ts";
import { EMPTY, saveLocal } from "../helpers/settings.ts";
import { siteCopy } from "../helpers/site.ts";
import { syncNow, tickAll } from "../helpers/sync.ts";

const G = "studio/clients/lee-party";
const ID = "lee-party";
const NONE = "Production: nothing from before v0.5.0 is left.\n";
const LONG =
  "Galleries whose gallery.yaml is in the long form (open each in the Site manager and Convert):";
const SENDS = "Galleries sent before Screen downloads or HDR grid copies (Send each again):";
const LINKS =
  "Links still working from before links said what they share (make a new link, then revoke):";
const UNREAD = "Not read, so nothing is known of these:";
let folder = "";
let settings = "";

/** The list, as printed, with these folders in the local settings (the gallery's own, if not said). */
const listed = async (albums: Local["albums"] = { [G]: [{ path: folder }] }): Promise<string> => {
  saveLocal({ ...EMPTY, albums }, settings);
  const { text, none } = await oldData(false, settings);
  expect(none).toBe(text === NONE);
  return text;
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

describe("what is left from before v0.5.0", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("a gallery.yaml in the long form is listed; the short form, none, and an album are not", async () => {
    const yaml = join(folder, "gallery.yaml");
    expect(await listed()).toBe(NONE);
    writeFileSync(yaml, "title: Lee party\ndate: 2026-06-14\n");
    expect(await listed()).toBe(NONE);
    writeFileSync(yaml, "title: Lee party\nintro: Hello.\n");
    expect(await listed()).toBe(under(LONG, `${G}: ${yaml}`));
    expect((await oldData(true, settings)).text).toMatch(/^Dev:\n/);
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

  test("a working link made before links said what they share is listed; a new, expired or revoked one is not", async () => {
    await sent();
    await linkGallery(G, { download: true, shareSets: false });
    expect(await listed()).toBe(NONE);
    // As a link was made before: no word of what it shares.
    const before = (id: string, more: Partial<LedgerEntry> = {}): LedgerEntry => ({
      id,
      token: `${toBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, i: id, g: ID, k: "c", d: 1 })))}.sig`,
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
