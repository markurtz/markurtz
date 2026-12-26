// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client links and removing items: making, listing and revoking links, and removing items, on a scratch site and a
// local private bucket whose KV is a file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keys } from "@markurtz/media-contract/gallery";
import { importSecret, newLinkId, toBase64Url, verifyToken } from "@markurtz/media-contract/token";
import {
  revokedIds,
  linkGallery,
  linksOf,
  listLinks,
  makeLink,
  revokeLink,
} from "../../../src/catalog/links.ts";
import { removeItem } from "../../../src/catalog/remove.ts";
import { InputError } from "../../../src/shared/job.ts";
import {
  type Client,
  clientFromEnv,
  fileKv,
  LOCAL_SECRET,
  wranglerEnv,
} from "../../../src/shared/client.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { syncNow, tickAll } from "../../helpers/sync.ts";

let bucket = "";
let site = "";

const G = "studio/clients/lee-party";

/** A gallery with two photos in the local bucket. */
const gallery = async (): Promise<void> => {
  const d = join(scratch(), "Lee party");
  mkdirSync(d);
  await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
  await photo(d, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
  tickAll(G, d);
  await syncNow([d], { to: G });
};

beforeEach(() => {
  bucket = scratch();
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", bucket);
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("where galleries live", { tags: ["smoke"] }, () => {
  test("locally by default, never in CI", () => {
    const c = clientFromEnv(false, { MANAGE_CLIENT_DIR: bucket });
    expect(c).toMatchObject({ secret: LOCAL_SECRET, origin: "http://localhost:4321", dev: false });
    expect(clientFromEnv(false, {}).name).toMatch(/\.clients/);
    expect(() => clientFromEnv(false, { CI: "true" })).toThrow(/never in CI/);
    expect(wranglerEnv({ CLOUDFLARE_API_TOKEN: "x", HOME: "/h" })).toEqual({ HOME: "/h" });
  });

  test("the local KV answers like wrangler", () => {
    const kv = fileKv(join(scratch(), "kv", "kv.json"));
    expect(kv(["get", "a"])).toBe("Value not found");
    expect(kv(["list", "--prefix", "a"])).toBe("[]");
    kv(["put", "a:1", "1"]);
    expect(kv(["get", "a:1"])).toBe("1");
    expect(JSON.parse(kv(["list", "--prefix", "a:"]))).toEqual([{ name: "a:1" }]);
    // With no prefix it lists every key, not only those that start with the word "list".
    expect(JSON.parse(kv(["list"]))).toEqual([{ name: "a:1" }]);
    expect(() => kv(["delete", "a"])).toThrow(/no "delete"/);
  });

  test("a revoked list that can't be read is said as not read, never as nothing revoked", async () => {
    const c = {
      ...clientFromEnv(false),
      kv: () => {
        throw new Error("offline");
      },
    } as Client;
    expect(await revokedIds(c)).toBeUndefined();
  });
});

describe("client links", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("makes signed links, lists them with their shares, and revokes them", async () => {
    await expect(linkGallery(G, {})).rejects.toThrow("has no gallery");
    await gallery();
    await expect(linkGallery("studio/albums/antarctica", {})).rejects.toThrow(
      "is not a client gallery",
    );
    // More days than a date can say would break every later list of the links.
    await expect(linkGallery(G, { days: 10 ** 15 })).rejects.toThrow(
      "a link lasts a whole number of days, at most 36500",
    );
    const zero = linkGallery(G, { days: 0 });
    await expect(zero).rejects.toBeInstanceOf(InputError);
    await expect(zero).rejects.toThrow("whole number of days");
    expect(await linkGallery(G, {}, { dryRun: true })).toEqual({
      path: G,
      id: "",
      download: false,
      shareOne: true,
      shareSets: true,
    });

    // A look at a link that lasts some days says when it would end.
    const looked = await linkGallery(G, { days: 30 }, { dryRun: true });
    expect(looked.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 86_400);
    expect(looked).not.toHaveProperty("url");
    const link = await linkGallery(G, { download: true, days: 30, note: "for Lee" });
    expect(link.url).toMatch(/^http:\/\/localhost:4321\/studio\/clients\/#/);
    expect(link.expires).toBeGreaterThan(Date.now() / 1000);
    const claims = await verifyToken(
      link.url?.split("#")[1] as string,
      await importSecret(LOCAL_SECRET),
    );
    expect(claims).toMatchObject({
      gallery: "lee-party",
      kind: "client",
      download: true,
      id: link.id,
    });
    expect(await linkGallery(G, {})).not.toHaveProperty("expires");
    // Every link made now writes all three of its rights into its token, defaults too.
    const wire = JSON.parse(
      Buffer.from(link.url?.split("#")[1]?.split(".")[0] as string, "base64url").toString(),
    ) as Record<string, unknown>;
    expect(wire).toMatchObject({ v: 2, d: 1, o: 1, m: 1 });

    // A share the client made, one they deleted, and an expired link.
    const kv = join(bucket, "kv.json");
    writeFileSync(
      kv,
      JSON.stringify({
        [`share:${link.id}:s1`]: {
          value: "{}",
          metadata: { n: 3, d: false, m: "2026-06-20T10:00:00Z" },
        },
        [`share:${link.id}:s2`]: {
          value: "{}",
          metadata: { n: null, d: true, m: "2026-06-21T10:00:00Z", x: "gone" },
        },
        [`share:${link.id}:s3`]: {
          value: "{}",
          metadata: { n: null, d: true, m: "2026-06-22T10:00:00Z" },
        },
        // The day the client Worker keeps of a link's last opening.
        [`seen:${link.id}`]: { value: "2026-06-23", metadata: { t: "2026-06-23" } },
      }),
    );
    const c = clientFromEnv(false);
    await makeLink(
      c,
      "lee-party",
      { download: false, shareOne: true, shareSets: false, days: 1 },
      Date.parse("2020-01-01"),
    );
    const listed = await listLinks();
    expect(listed).toHaveLength(3);
    expect(listed[0]).toMatchObject({
      note: "for Lee",
      state: "live",
      download: true,
      shareOne: true,
      shareSets: true,
      opened: "2026-06-23",
      shares: [
        { id: "s1", download: false, photos: 3, made: "2026-06-20" },
        { id: "s3", download: true, photos: "all", made: "2026-06-22" },
      ],
    });
    expect(listed.map((l) => l.state)).toEqual(["live", "live", "expired"]);
    // What each allows is in its own token; one never opened says nothing of it.
    expect(listed[2]).toMatchObject({ download: false, shareOne: true, shareSets: false });
    expect(listed[1]).not.toHaveProperty("opened");
    // A link that ends says the day; one that doesn't, nothing.
    expect(listed[2]?.ends).toBe("2020-01-02");
    expect(listed.filter((l) => l.ends === undefined).length).toBeGreaterThan(0);

    await expect(revokeLink("x!")).rejects.toThrow(InputError);
    await expect(revokeLink("x!")).rejects.toThrow("is not a link id");
    expect(await revokeLink(link.id, { dryRun: true })).toEqual({
      revoked: link.id,
      written: false,
    });
    expect((await revokedIds(c))?.has(link.id)).toBe(false);
    expect(await revokeLink(link.id)).toEqual({ revoked: link.id, written: true });
    const rows = await linksOf(c, "lee-party");
    expect(rows.find((r) => r.id === link.id)).toMatchObject({ state: "revoked", shares: [] });
    // Cloudflare not reached: no link is called live, and none gives its address, the revoked
    // one least of all. What the ledger holds of each still shows.
    const offline = await linksOf(
      {
        ...c,
        kv: () => {
          throw new Error("offline");
        },
      } as Client,
      "lee-party",
    );
    expect(offline.map((l) => l.state)).toEqual(["unknown", "unknown", "unknown"]);
    expect(offline.every((l) => l.url === undefined && l.shares.length === 0)).toBe(true);
    expect(offline[0]).toMatchObject({ note: "for Lee", download: true });
    // One listing for the revoked list and one for every link's shares, however many links.
    const asked: string[] = [];
    await linksOf(
      { ...c, kv: (args: readonly string[]) => (asked.push(args.join(" ")), c.kv(args)) } as Client,
      "lee-party",
    );
    expect(asked.toSorted()).toEqual([
      "list --prefix revoked:",
      "list --prefix seen:",
      "list --prefix share:",
    ]);
    expect((await listLinks(G)).filter((l) => l.state === "live")).toHaveLength(1);
    expect(
      JSON.parse(readFileSync(join(bucket, "galleries/lee-party/links.json"), "utf8")),
    ).toHaveLength(3);
  });

  test("a link made before sharing was asked shares both; an unread opening day is left out", async () => {
    await gallery();
    const id = newLinkId();
    // Signed as links were before they said what they share: version 1, with no marks.
    const body = toBase64Url(
      new TextEncoder().encode(JSON.stringify({ v: 1, i: id, g: "lee-party", k: "c", d: 0 })),
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      await importSecret(LOCAL_SECRET),
      new TextEncoder().encode(body),
    );
    const token = `${body}.${toBase64Url(new Uint8Array(sig))}`;
    const at = join(bucket, "galleries/lee-party/links.json");
    writeFileSync(
      at,
      JSON.stringify([
        { id, token, download: false, made: "2026-06-01T00:00:00Z" },
        // A token the ledger can't read back still lists, as its ledger says.
        { id: newLinkId(), token: "x", download: true, made: "2026-06-02T00:00:00Z" },
      ]),
    );
    const base = clientFromEnv(false);
    const c = {
      ...base,
      kv: (args: readonly string[]) => {
        if (args.includes("seen:")) throw new Error("offline");
        return base.kv(args);
      },
    } as Client;
    const rows = await linksOf(c, "lee-party");
    expect(rows[0]).toMatchObject({ shareOne: true, shareSets: true });
    expect(rows[1]).toMatchObject({ download: true, shareOne: true, shareSets: true });
    expect(rows.some((r) => "opened" in r)).toBe(false);
  });

  test("lists none when there are no links yet", async () => {
    expect(await listLinks()).toEqual([]);
  });
});

describe("removing items", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("a gallery: its links are revoked and its files deleted", async () => {
    await expect(removeItem(G)).rejects.toThrow("has no gallery");
    await gallery();
    const { id } = await linkGallery(G, {});
    const dry = await removeItem(G, { dryRun: true });
    expect(dry).toMatchObject({ path: G, links: [id], removed: false });
    expect(dry.hosted).toBeGreaterThan(2);
    expect(existsSync(join(bucket, keys.gallery("lee-party")))).toBe(true);
    expect(await removeItem(G, { confirm: [G] })).toMatchObject({ links: [id], removed: true });
    expect(existsSync(join(bucket, keys.gallery("lee-party")))).toBe(false);
    expect((await revokedIds(clientFromEnv(false)))?.has(id)).toBe(true);
  });

  test("a gallery with no links revokes none", async () => {
    await gallery();
    expect(await removeItem(G, { dryRun: true })).toMatchObject({ links: [] });
  });

  test("a public item: its record and its own file go, its copies wait for a clean-up", async () => {
    const path = "studio/albums/antarctica";
    const record = putRecord(site, path, {
      kind: "album",
      next: 2,
      files: [imageEntry(1)],
      runs: [],
    });
    const own = join(site, "src/content/studio/albums/antarctica");
    expect(existsSync(join(own, "page.yaml"))).toBe(true);
    writeFileSync(join(own, "body.md"), "Words.\n");
    writeFileSync(join(own, ".DS_Store"), "");
    expect(await removeItem(path, { dryRun: true })).toEqual({
      path,
      // The page folder goes whole, its record in it.
      files: ["src/content/studio/albums/antarctica/"],
      // What was written by hand in it is named, so it isn't lost unseen.
      own: ["body.md", "page.yaml"],
      hosted: 1,
      links: [],
      removed: false,
    });
    expect(existsSync(record)).toBe(true);
    await expect(removeItem(path)).rejects.toThrow("confirm what this deletes");
    await expect(removeItem(path, { confirm: ["studio/albums/other"] })).rejects.toThrow(
      "changed since the preview",
    );
    expect((await removeItem(path, { confirm: [path] })).removed).toBe(true);
    expect(existsSync(record)).toBe(false);
    expect(existsSync(own)).toBe(false);
    await expect(removeItem(path)).rejects.toThrow("has no record and no file of its own");
  });

  test("an item with its own file but no record", async () => {
    expect(
      await removeItem("professional/speaking/what-survives-compression", { dryRun: true }),
    ).toMatchObject({ hosted: 0, removed: false });
  });

  test("a talk: its page folder goes whole, its record with it", async () => {
    const path = "professional/speaking/a-talk";
    const record = putRecord(site, path, { kind: "talk", next: 1, files: [], runs: [] });
    const own = join(site, "src/content", path, "page.yaml");
    writeFileSync(own, "title: A talk\n");
    expect(await removeItem(path, { dryRun: true })).toMatchObject({
      files: [`src/content/${path}/`],
      own: ["page.yaml"],
    });
    expect((await removeItem(path, { confirm: [path] })).removed).toBe(true);
    expect(existsSync(own)).toBe(false);
    expect(existsSync(dirname(record))).toBe(false);
  });

  test("an album with only a record: the record goes, and its emptied folder", async () => {
    const path = "studio/albums/record-only";
    const record = putRecord(site, path, { kind: "album", next: 1, files: [], runs: [] });
    expect((await removeItem(path, { confirm: [path] })).files).toEqual([
      `src/content/${path}/media.yaml`,
    ]);
    expect(existsSync(dirname(record))).toBe(false);
  });
});
