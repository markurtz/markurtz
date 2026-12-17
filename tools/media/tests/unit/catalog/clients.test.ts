// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client links and removing items: catalog link, links, revoke and remove, on a scratch site and a
// local private bucket whose KV is a file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keys } from "@markurtz/media-contract/gallery";
import { importSecret, verifyToken } from "@markurtz/media-contract/token";
import { main } from "../../../src/cli.ts";
import { isRevoked, linksOf, makeLink } from "../../../src/catalog/links.ts";
import {
  type Client,
  clientFromEnv,
  fileKv,
  LOCAL_SECRET,
  wranglerEnv,
} from "../../../src/shared/client.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { sink } from "../shared/output.test.ts";

let bucket = "";
let site = "";

const run = async (args: string[], answer?: boolean) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err, async () => answer);
  return { code, out: out.text, err: err.text };
};

const G = "studio/clients/lee-party";

/** A gallery with two photos in the local bucket. */
const gallery = async (): Promise<void> => {
  const d = join(scratch(), "Lee party");
  mkdirSync(d);
  await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
  await photo(d, "p2.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" });
  expect((await run(["sync", d, "--to", G, "--yes"])).code).toBe(0);
};

beforeEach(() => {
  bucket = scratch();
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", bucket);
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("where galleries live", { tags: ["smoke"] }, () => {
  test("locally by default, never in CI", () => {
    const c = clientFromEnv(false, { MEDIA_CLIENT_DIR: bucket });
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
    expect(() => kv(["delete", "a"])).toThrow(/no "delete"/);
  });

  test("a link whose revoked state can't be read counts as live", () => {
    const c = {
      ...clientFromEnv(false),
      kv: () => {
        throw new Error("offline");
      },
    } as Client;
    expect(isRevoked(c, "abc")).toBe(false);
  });
});

describe("media catalog link, links and revoke", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("makes signed links, lists them with their shares, and revokes them", async () => {
    expect(await run(["catalog", "link", G])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no gallery"),
    });
    await gallery();
    expect(await run(["catalog", "link", "studio/albums/antarctica"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("is not a client gallery"),
    });
    expect(await run(["catalog", "link", G, "--expires", "0"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("whole number of days"),
    });
    expect((await run(["catalog", "link", G, "--dry-run"])).out).toContain("Dry run: no link made");

    const made = await run([
      "catalog",
      "link",
      G,
      "--download",
      "--expires",
      "30",
      "--note",
      "for Lee",
      "--json",
    ]);
    const link = JSON.parse(made.out) as { id: string; url: string; expires: number };
    expect(link.url).toMatch(/^http:\/\/localhost:4321\/studio\/clients\/#/);
    const claims = await verifyToken(
      link.url.split("#")[1] as string,
      await importSecret(LOCAL_SECRET),
    );
    expect(claims).toMatchObject({
      gallery: "lee-party",
      kind: "client",
      download: true,
      id: link.id,
    });
    const view = await run(["catalog", "link", G]);
    expect(view.out).toContain("view only. Stop it with: media catalog revoke");
    expect(made.err).toBe("");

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
      }),
    );
    const c = clientFromEnv(false);
    await makeLink(c, "lee-party", { download: false, days: 1 }, Date.parse("2020-01-01"));
    const listed = await run(["catalog", "links"]);
    expect(listed.out).toContain("share s1  view  3 photos  2026-06-20");
    expect(listed.out).toContain("share s3  download  whole gallery  2026-06-22");
    // The deleted share is left out (a link's random id could hold the letters "s2" itself).
    expect(listed.out).not.toContain("share s2");
    expect(listed.out).toContain("for Lee");
    expect(listed.out).toMatch(/expired/);
    expect(listed.out).toContain("3 links, 2 live.");

    expect(await run(["catalog", "revoke"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("name the link"),
    });
    expect(await run(["catalog", "revoke", "x!"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("is not a link id"),
    });
    expect((await run(["catalog", "revoke", link.id, "--dry-run"])).out).toContain(
      "was not revoked",
    );
    expect((await run(["catalog", "revoke", link.id])).out).toContain(`Revoked ${link.id}`);
    const rows = await linksOf(c, "lee-party");
    expect(rows.find((r) => r.id === link.id)).toMatchObject({ state: "revoked", shares: [] });
    expect((await run(["catalog", "links", G])).out).toContain("3 links, 1 live.");
    expect(
      JSON.parse(readFileSync(join(bucket, "galleries/lee-party/links.json"), "utf8")),
    ).toHaveLength(3);
  });

  test("says so when there are no links yet", async () => {
    expect((await run(["catalog", "links"])).out).toContain("No client links yet");
  });
});

describe("media catalog remove", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("a gallery: its links are revoked and its files deleted", async () => {
    expect(await run(["catalog", "remove", G, "--yes"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no gallery"),
    });
    await gallery();
    const { out } = await run(["catalog", "link", G, "--json"]);
    const id = (JSON.parse(out) as { id: string }).id;
    const dry = await run(["catalog", "remove", G, "--dry-run"]);
    expect(dry.out).toContain(`1 client link revoked: ${id}`);
    expect(dry.out).toContain("Dry run: nothing was removed.");
    expect((await run(["catalog", "remove", G], false)).out).toContain("Nothing removed.");
    const gone = await run(["catalog", "remove", G, "--yes"]);
    expect(gone.out).toMatch(
      /Removed studio\/clients\/lee-party: \d+ files deleted, 1 link revoked/,
    );
    expect(existsSync(join(bucket, keys.gallery("lee-party")))).toBe(false);
    expect(isRevoked(clientFromEnv(false), id)).toBe(true);
  });

  test("a gallery with no links says none", async () => {
    await gallery();
    expect((await run(["catalog", "remove", G, "--dry-run"])).out).toContain(
      "0 client links revoked: none",
    );
  });

  test("a public item: its record and its own file go, its copies wait for clean", async () => {
    const path = "studio/albums/antarctica";
    const record = putRecord(site, path, {
      kind: "album",
      next: 2,
      files: [imageEntry(1)],
      runs: [],
    });
    const own = join(site, "src/content/studio/antarctica.yaml");
    expect(existsSync(own)).toBe(true);
    const dry = await run(["catalog", "remove", path, "--dry-run"]);
    expect(dry.out).toContain("1 file stay on the host until media catalog clean");
    expect(dry.out).toContain("Dry run: nothing was removed.");
    expect((await run(["catalog", "remove", path], false)).out).toContain("Nothing removed.");
    const r = await run(["catalog", "remove", path, "--yes"]);
    expect(r.out).toContain("Removed studio/albums/antarctica.");
    expect(existsSync(record)).toBe(false);
    expect(existsSync(own)).toBe(false);
    expect(await run(["catalog", "remove", path, "--yes"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no record and no file of its own"),
    });
  });

  test("an item with its own file but no record", async () => {
    const r = await run([
      "catalog",
      "remove",
      "professional/speaking/what-survives-compression",
      "--dry-run",
    ]);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("stay on the host");
  });
});
