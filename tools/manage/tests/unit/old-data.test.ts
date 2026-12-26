// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What is left from before v0.5.0: long-form gallery.yaml files, galleries sent before downloads
// and HDR grid copies, and links made before a link said what it shares.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { downloadKey, type Gallery, keys } from "@markurtz/media-contract/gallery";
import { newLinkId, toBase64Url } from "@markurtz/media-contract/token";
import { EMPTY, type Local } from "../../src/app/albums/local.ts";
import { makeLink } from "../../src/catalog/links.ts";
import { longGalleries, oldData, oldLinks, oldSends, report } from "../../src/old-data.ts";
import {
  type Client,
  clientFromEnv,
  type LedgerEntry,
  ledgerKey,
  readJson,
  writeJson,
} from "../../src/shared/client.ts";
import { photo, scratch } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";
import { syncNow, tickAll } from "../helpers/sync.ts";

const G = "studio/clients/lee-party";
const ID = "lee-party";
let folder = "";

/** A gallery with two photos sent to the local bucket, as this version sends it. */
const sent = async (): Promise<Client> => {
  await photo(folder, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
  await photo(folder, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
  tickAll(G, folder);
  await syncNow([folder], { to: G });
  return clientFromEnv(false);
};

const localOf = (path: string): Local => ({ ...EMPTY, albums: { [G]: [{ path }] } });

beforeEach(() => {
  folder = join(scratch(), "Lee party");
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
  test("a gallery.yaml in the long form is listed; the short form, none, and an album are not", () => {
    expect(longGalleries(localOf(folder))).toEqual({ long: [], unread: [] });
    writeFileSync(join(folder, "gallery.yaml"), "title: Lee party\ndate: 2026-06-14\n");
    expect(longGalleries(localOf(folder))).toEqual({ long: [], unread: [] });
    writeFileSync(join(folder, "gallery.yaml"), "title: Lee party\nintro: Hello.\n");
    expect(longGalleries(localOf(folder)).long).toEqual([`${G}: ${join(folder, "gallery.yaml")}`]);
    // An album's folder isn't a gallery's, and a gallery with no folder has nothing to read.
    expect(
      longGalleries({
        ...EMPTY,
        albums: { "studio/albums/antarctica": [{ path: folder }], [G]: [] },
      }),
    ).toEqual({ long: [], unread: [] });
    // What can't be read is said, never passed as fine.
    writeFileSync(join(folder, "gallery.yaml"), "title: [unclosed\n");
    expect(longGalleries(localOf(folder)).unread[0]).toContain("can't be read");
    writeFileSync(join(folder, "gallery.yaml"), "just words\n");
    expect(longGalleries(localOf(folder))).toEqual({ long: [], unread: [] });
    expect(longGalleries(localOf(join(folder, "gone"))).unread[0]).toContain("isn't there");
  });

  test("a gallery sent now has nothing old; one with no Screen download or HDR grid copy is listed", async () => {
    const client = await sent();
    expect(await oldSends(client)).toEqual({ sends: [], unread: [] });
    expect(await oldData(localOf(folder), client)).toEqual({
      long: [],
      sends: [],
      links: [],
      unread: [],
    });
    const gallery = (await readJson<Gallery>(client.storage, keys.gallery(ID))) as Gallery;
    const [first] = gallery.photos;
    const one = first?.id as string;
    await client.storage.delete(downloadKey(ID, one, "screen"));
    await writeJson(client.storage, keys.gallery(ID), {
      ...gallery,
      photos: [Object.assign({}, first, { hdr: true }), ...gallery.photos.slice(1)],
    });
    expect((await oldSends(client)).sends).toEqual([
      `${ID}: 1 of 2 have no Screen download`,
      `${ID}: 1 HDR photos have no HDR grid copy`,
    ]);
    // A gallery whose list can't be read is said.
    await client.storage.put(keys.gallery(ID), Buffer.from("{ not json"), "application/json");
    expect(await oldSends(client)).toEqual({
      sends: [],
      unread: [`${ID}: its gallery.json can't be read`],
    });
  });

  test("a working link made before links said what they share is listed; a new, expired or revoked one is not", async () => {
    const client = await sent();
    const now = Date.parse("2026-07-01T00:00:00Z");
    await makeLink(client, ID, { download: true, shareOne: true, shareSets: false }, now);
    expect(await oldLinks(client, now)).toEqual([]);
    // As a link was made before: no word of what it shares.
    const before = (id: string, more: Partial<LedgerEntry> = {}): LedgerEntry => ({
      id,
      token: `${toBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, i: id, g: ID, k: "c", d: 1 })))}.sig`,
      download: true,
      made: "2026-01-02T03:04:05.000Z",
      ...more,
    });
    const [live, ended, revoked] = [newLinkId(), newLinkId(), newLinkId()];
    const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(ID))) ?? [];
    await writeJson(client.storage, ledgerKey(ID), [
      ...ledger,
      before(live, { note: "for Lee" }),
      before(ended, { expires: now / 1000 - 60 }),
      before(revoked),
    ]);
    client.kv(["put", `revoked:${revoked}`, "1"]);
    expect(await oldLinks(client, now)).toEqual([`${ID}: link ${live}, made 2026-01-02, for Lee`]);
    // With the revoked list unread, each may still work.
    const offline = {
      ...client,
      kv: () => {
        throw new Error("offline");
      },
    } as Client;
    expect(await oldLinks(offline, now)).toEqual([
      `${ID}: link ${live}, made 2026-01-02, for Lee, may be revoked`,
      `${ID}: link ${revoked}, made 2026-01-02, may be revoked`,
    ]);
  });

  test("the list says each kind under its heading, or that nothing is left", () => {
    const none = { long: [], sends: [], links: [], unread: [] };
    expect(report(none, "Production")).toBe("Production: nothing from before v0.5.0 is left.\n");
    const text = report({ ...none, long: ["a: /f/gallery.yaml"], unread: ["b: gone"] }, "Dev");
    expect(text).toContain("Dev:\n\nGalleries whose gallery.yaml is in the long form");
    expect(text).toContain("\n  a: /f/gallery.yaml\n");
    expect(text).toContain("Not read, so nothing is known of these:\n  b: gone\n");
    expect(text).not.toContain("Links still working");
  });
});
