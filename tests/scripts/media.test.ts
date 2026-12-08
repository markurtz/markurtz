// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { encode, keyFor, prepareFolder, record, widthsFor } from "../../scripts/media/prepare";
import {
  checkKey,
  localStorage,
  r2Storage,
  signS3,
  storageFromEnv,
  type Storage,
} from "../../scripts/media/storage";

/** An S3 bucket in memory, answering the three calls the R2 driver makes. */
const fakeS3 = (): { fetch: typeof fetch; objects: Map<string, Uint8Array>; auth: string[] } => {
  const objects = new Map<string, Uint8Array>();
  const auth: string[] = [];
  const handler = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    auth.push(headers.get("authorization") ?? "");
    if (
      !/^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/.test(
        headers.get("authorization") ?? "",
      )
    )
      return new Response("denied", { status: 403 });
    const key = decodeURIComponent(url.pathname.replace(/^\/bucket\/?/, ""));
    const method = init?.method ?? "GET";
    if (method === "PUT") {
      objects.set(key, new Uint8Array(init?.body as ArrayBuffer));
      return new Response(null, { status: 200 });
    }
    if (method === "HEAD") return new Response(null, { status: objects.has(key) ? 200 : 404 });
    const prefix = url.searchParams.get("prefix") ?? "";
    const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
    return new Response(
      `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`,
    );
  };
  return { fetch: handler as typeof fetch, objects, auth };
};

const drivers: [string, () => Storage][] = [
  ["local", () => localStorage(mkdtempSync(join(tmpdir(), "media-")))],
  [
    "r2",
    () =>
      r2Storage({
        accountId: "acct",
        bucket: "bucket",
        accessKeyId: "key-id",
        secretAccessKey: "secret",
        publicUrl: "https://media.example.test",
        endpoint: "https://s3.example.test",
        fetch: fakeS3().fetch,
      }),
  ],
];

describe.each(drivers)("the %s storage driver (N-153)", (_name, make) => {
  test("stores, finds and lists files", async () => {
    const storage = make();
    expect(await storage.has("iceland-1-800.webp")).toBe(false);
    await storage.put("iceland-1-800.webp", new Uint8Array([1, 2, 3]), "image/webp");
    await storage.put("iceland-1-1600.webp", new Uint8Array([4]), "image/webp");
    await storage.put("other-1-800.webp", new Uint8Array([5]), "image/webp");
    expect(await storage.has("iceland-1-800.webp")).toBe(true);
    expect(await storage.list("iceland-")).toEqual(["iceland-1-1600.webp", "iceland-1-800.webp"]);
    expect(storage.url("iceland-1-800.webp")).toMatch(/iceland-1-800\.webp$/);
  });

  test("refuses keys that leave the folder", async () => {
    await expect(make().put("../escape.webp", new Uint8Array(), "image/webp")).rejects.toThrow(
      /Bad media key/,
    );
  });
});

describe("the R2 driver", () => {
  test("signs every request with Signature Version 4", async () => {
    const s3 = fakeS3();
    const storage = r2Storage({
      accountId: "a",
      bucket: "bucket",
      accessKeyId: "key-id",
      secretAccessKey: "secret",
      publicUrl: "https://m.test/",
      endpoint: "https://s3.example.test",
      fetch: s3.fetch,
    });
    await storage.put("x-800.webp", new Uint8Array([1]), "image/webp");
    expect(s3.auth[0]).toContain(
      "SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date",
    );
    expect(storage.url("x-800.webp")).toBe("https://m.test/x-800.webp");
  });

  test("a signature depends on the secret, the time and the body", () => {
    const base = {
      method: "PUT",
      url: new URL("https://s3.example.test/bucket/a.webp"),
      headers: {},
      body: "x",
      accessKeyId: "id",
      secretAccessKey: "s1",
      now: new Date("2026-12-07T00:00:00Z"),
    };
    const sig = (o: typeof base): string => signS3(o)["authorization"] ?? "";
    expect(sig(base)).toBe(sig({ ...base }));
    expect(sig(base)).not.toBe(sig({ ...base, secretAccessKey: "s2" }));
    expect(sig(base)).not.toBe(sig({ ...base, body: "y" }));
    expect(sig(base)).not.toBe(sig({ ...base, now: new Date("2026-12-08T00:00:00Z") }));
  });

  test("the environment picks the driver, and R2 needs its keys", () => {
    expect(storageFromEnv({}).name).toMatch(/^local/);
    expect(() => storageFromEnv({ MEDIA_DRIVER: "r2" })).toThrow(/R2_ACCOUNT_ID/);
  });
});

/** A JPEG with a GPS position in its EXIF. */
const gpsPhoto = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 160 } } })
    .withExif({
      IFD0: { Copyright: "Mark" },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "64/1 8/1 0/1",
        GPSLongitudeRef: "W",
        GPSLongitude: "21/1 56/1 0/1",
      },
    })
    .jpeg()
    .toBuffer();

describe("prepare", () => {
  test("writes no location data or any other metadata", async () => {
    const input = await gpsPhoto(1000, 600);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const { files } = await encode(input);
    const metas = await Promise.all([...files.values()].map((body) => sharp(body).metadata()));
    for (const meta of metas) {
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.format).toBe("webp");
    }
  });

  test("writes each width up to the original's, never wider", async () => {
    expect(widthsFor(3000)).toEqual([800, 1600, 2400]);
    expect(widthsFor(1700)).toEqual([800, 1600]);
    expect(widthsFor(640)).toEqual([640]);
    const { width, height, files } = await encode(await gpsPhoto(1700, 1000));
    expect([width, height]).toEqual([1700, 1000]);
    expect([...files.keys()]).toEqual([800, 1600]);
    expect((await sharp(files.get(800)).metadata()).width).toBe(800);
  });

  test("prepares a folder in name order and records it in media.yaml, keeping comments", async () => {
    const dir = mkdtempSync(join(tmpdir(), "export-"));
    writeFileSync(join(dir, "IMG_10.jpg"), await gpsPhoto(900, 600));
    writeFileSync(join(dir, "IMG_2.jpg"), await gpsPhoto(600, 900));
    writeFileSync(join(dir, "notes.txt"), "not a photo");
    const storage = localStorage(mkdtempSync(join(tmpdir(), "media-")));
    const done = await prepareFolder(dir, "Iceland Trip", storage);
    expect(done).toEqual([
      { key: "iceland-trip-1", width: 600, height: 900, widths: [600] },
      { key: "iceland-trip-2", width: 900, height: 600, widths: [800] },
    ]);
    expect(await storage.list()).toEqual(["iceland-trip-1-600.webp", "iceland-trip-2-800.webp"]);
    const yaml = record(
      "# Photos and films.\nimages:\n  - key: iceland-trip-1\n    width: 1\n    height: 1\n    widths: [1]\n    standin: true\n    credit: {title: t, artist: a, license: l, source: s}\nfilms: []\n",
      done,
    );
    expect(yaml).toMatch(/^# Photos and films\./);
    expect(yaml).not.toContain("credit");
    expect(yaml).toContain("key: iceland-trip-2");
    expect(yaml.match(/standin: false/g)).toHaveLength(2);
  });

  test("keys are lowercase and safe", () => {
    expect(keyFor("Burning Man 2026!", 3)).toBe("burning-man-2026-3");
    expect(checkKey(keyFor("Ä b", 1))).toBe("b-1");
  });
});
