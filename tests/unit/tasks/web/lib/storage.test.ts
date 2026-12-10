// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The storage drivers web:setup --media uploads through (media plan N-032), restored with their
// tests from the scripts/media tool.
// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  localStorage,
  r2Storage,
  signS3,
  storageFromEnv,
  type Storage,
} from "../../../../../.config/mise/tasks/web/lib/storage";

/** An S3 bucket in memory, answering the four calls the R2 driver makes. */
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
    if (method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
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

describe.each(drivers)("the %s storage driver (N-153)", { tags: ["sanity"] }, (_name, make) => {
  test("stores, finds and lists files", async () => {
    const storage = make();
    const a = "studio/iceland-2025/01/480-3fa9c2e1.webp";
    const b = "studio/iceland-2025/01/960-3fa9c2e1.webp";
    expect(await storage.has(a)).toBe(false);
    await storage.put(a, new Uint8Array([1, 2, 3]), "image/webp");
    await storage.put(b, new Uint8Array([4]), "image/webp");
    await storage.put("studio/other/01/480-00000000.webp", new Uint8Array([5]), "image/webp");
    expect(await storage.has(a)).toBe(true);
    expect(await storage.list("studio/iceland-2025/")).toEqual([a, b]);
    expect(storage.url(a)).toMatch(/studio\/iceland-2025\/01\/480-3fa9c2e1\.webp$/);
  });

  test("deletes a file, and deleting one already gone is no error", async () => {
    const storage = make();
    const a = "studio/x/01/480-3fa9c2e1.webp";
    await storage.put(a, new Uint8Array([1]), "image/webp");
    await storage.delete(a);
    await storage.delete(a);
    expect(await storage.has(a)).toBe(false);
    expect(await storage.list("studio/x/")).toEqual([]);
  });

  test("refuses keys that leave the folder", async () => {
    await expect(make().put("../escape.webp", new Uint8Array(), "image/webp")).rejects.toThrow(
      /Bad media key/,
    );
  });
});

const sign = (url: string): string =>
  signS3({
    method: "GET",
    url: new URL(url),
    headers: {},
    body: "",
    accessKeyId: "id",
    secretAccessKey: "s",
    now: new Date("2026-12-07T00:00:00Z"),
  })["authorization"] ?? "";

/** An R2 that answers every call with one status. */
const answering = (status: number, body = "nope") =>
  r2Storage({
    accountId: "acct",
    bucket: "b",
    accessKeyId: "k",
    secretAccessKey: "s",
    publicUrl: "https://m.test",
    fetch: async () =>
      new Response(status === 204 || (status === 404 && body === "") ? null : body, { status }),
    now: () => new Date("2026-12-07T00:00:00Z"),
  });

describe("the R2 driver", { tags: ["sanity"] }, () => {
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

  test("matches AWS's published Signature Version 4 example (GET Object)", () => {
    const headers = signS3({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: { Range: "bytes=0-9" },
      body: "",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      now: new Date("2013-05-24T00:00:00Z"),
      region: "us-east-1",
    });
    expect(headers["authorization"]).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  test("encodes reserved characters in the path and sorts the query", () => {
    // The same request however its query is ordered or its path is escaped.
    expect(sign("https://s.test/b/it's (1)*.webp?b=2&a=1")).toBe(
      sign("https://s.test/b/it%27s%20%281%29%2A.webp?a=1&b=2"),
    );
    expect(sign("https://s.test/b/k?a=1&a=1")).toBe(sign("https://s.test/b/k?a=1&a=1"));
  });

  test.each([
    [
      "put",
      (s: Storage) => s.put("a.webp", new TextEncoder().encode("x"), "image/webp"),
      "R2 put a.webp failed: 500 nope",
    ],
    ["head", (s: Storage) => s.has("a.webp"), "R2 head a.webp failed: 500"],
    ["list", (s: Storage) => s.list("a/"), "R2 list failed: 500"],
    ["delete", (s: Storage) => s.delete("a.webp"), "R2 delete a.webp failed: 500 nope"],
  ])("a failed %s says so, with its status", async (_name, call, message) => {
    await expect(call(answering(500))).rejects.toThrow(message);
  });

  test("a missing file is no error to head or delete, and the public URL gains its slash", async () => {
    const s = answering(404, "");
    expect(await s.has("a.webp")).toBe(false);
    await expect(s.delete("a.webp")).resolves.toBeUndefined();
    expect(s.url("a.webp")).toBe("https://m.test/a.webp");
  });

  test("a listing follows each continuation token and unescapes keys", async () => {
    const pages = [
      "<ListBucketResult><Contents><Key>b/2 &amp; 3.webp</Key></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>t1</NextContinuationToken></ListBucketResult>",
      "<ListBucketResult><Contents><Key>b/1.webp</Key></Contents><IsTruncated>false</IsTruncated></ListBucketResult>",
    ];
    const urls: string[] = [];
    const s = r2Storage({
      accountId: "acct",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
      publicUrl: "https://m.test/",
      fetch: async (url) => {
        urls.push(String(url));
        return new Response(pages.shift() ?? "");
      },
    });
    expect(await s.list("b/")).toEqual(["b/1.webp", "b/2 & 3.webp"]);
    expect(urls[0]).toMatch(
      /^https:\/\/acct\.r2\.cloudflarestorage\.com\/b\?list-type=2&prefix=b%2F$/,
    );
    expect(urls[1]).toContain("continuation-token=t1");
  });

  test("the environment picks the driver, and R2 needs its keys", () => {
    expect(storageFromEnv({}).name).toMatch(/^local/);
    expect(() => storageFromEnv({ MEDIA_DRIVER: "r2" })).toThrow(/R2_ACCOUNT_ID/);
    const keys = {
      MEDIA_DRIVER: "r2",
      R2_ACCOUNT_ID: "a",
      R2_BUCKET: "media",
      R2_ACCESS_KEY_ID: "k",
      R2_SECRET_ACCESS_KEY: "s",
      PUBLIC_MEDIA_BASE: "https://m.test/",
    };
    expect(storageFromEnv(keys).name).toBe("r2 (media)");
  });
});

describe("uploads stay off CI", { tags: ["sanity"] }, () => {
  test("the R2 driver refuses to run in CI", () => {
    expect(() =>
      storageFromEnv({
        MEDIA_DRIVER: "r2",
        CI: "true",
        R2_ACCOUNT_ID: "a",
        R2_BUCKET: "b",
        R2_ACCESS_KEY_ID: "k",
        R2_SECRET_ACCESS_KEY: "s",
        PUBLIC_MEDIA_BASE: "https://m.test/",
      }),
    ).toThrow(/never from CI/);
  });
});

describe("the local driver", { tags: ["sanity"] }, () => {
  test("a folder that doesn't exist yet lists nothing", async () => {
    expect(await localStorage(join(tmpdir(), "no-such-media-folder")).list()).toEqual([]);
  });
});
