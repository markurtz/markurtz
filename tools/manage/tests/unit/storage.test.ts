// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The storage drivers syncs and the catalog work through.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  localStorage,
  timeoutFor,
  unescapeXml,
  r2Storage,
  signS3,
  hostFromEnv,
  stagedStorage,
  stoppable,
  storageFromEnv,
  type Storage,
} from "../../src/storage.ts";
import { tempFolder } from "../helpers/temp.ts";

const TIMEOUT_MS = 10 * 60_000;

const ATTEMPTS = 3;

/** Text as bytes. */
const bytes = (t: string): Uint8Array => new TextEncoder().encode(t);

/** An object's ETag, as S3 gives it: quoted. */
const etagOf = (body: Uint8Array): string => `"${createHash("md5").update(body).digest("hex")}"`;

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
      const body = new Uint8Array(await new Response(init?.body).arrayBuffer());
      // R2's conditional writes: If-Match names the version, If-None-Match * wants none.
      const match = headers.get("if-match");
      const none = headers.get("if-none-match");
      const now = objects.get(key);
      if (
        (match !== null && (now === undefined || etagOf(now) !== match)) ||
        (none === "*" && now !== undefined)
      )
        return new Response("precondition failed", { status: 412 });
      objects.set(key, body);
      return new Response(null, { status: 200 });
    }
    if (method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (method === "HEAD") return new Response(null, { status: objects.has(key) ? 200 : 404 });
    if (key) {
      const body = objects.get(key);
      return body
        ? new Response(new Blob([body.slice()]), { headers: { etag: etagOf(body) } })
        : new Response(null, { status: 404 });
    }
    const prefix = url.searchParams.get("prefix") ?? "";
    const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
    return new Response(
      `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key><LastModified>2026-12-01T10:00:00.000Z</LastModified><Size>1</Size></Contents>`).join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`,
    );
  };
  return { fetch: handler as typeof fetch, objects, auth };
};

const drivers: [string, () => Storage][] = [
  ["local", () => localStorage(tempFolder("media-"))],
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

describe("the local driver's lists", { tags: ["regression"] }, () => {
  test("a list starts at its prefix's folder, and a file deleted since has no age", async () => {
    const dir = tempFolder("manage-list-");
    const s = localStorage(dir);
    await s.put("a/b/1.txt", bytes("1"), "text/plain");
    await s.put("a/b2/2.txt", bytes("2"), "text/plain");
    await s.put("c/3.txt", bytes("3"), "text/plain");
    expect(await s.list("a/b")).toEqual(["a/b/1.txt", "a/b2/2.txt"]);
    expect(await s.list("a/b/")).toEqual(["a/b/1.txt"]);
    expect(await s.list("a/none/")).toEqual([]);
    expect(await s.list()).toEqual(["a/b/1.txt", "a/b2/2.txt", "c/3.txt"]);
    // A prefix that climbs out names nothing, and nothing outside the folder is read.
    expect(await s.list("../")).toEqual([]);
    // Another run deletes a file between the list and its age.
    const racing: Storage = { ...s, list: async () => ["a/b/1.txt", "a/gone.txt"] };
    expect((await racing.listAged?.("a/"))?.map((o) => o.key)).toEqual(["a/b/1.txt"]);
  });
});

describe("the local driver's writes", { tags: ["regression"] }, () => {
  test("a write cut short leaves the file as it was, and nothing beside it", async () => {
    const dir = tempFolder("manage-put-");
    const s = localStorage(dir);
    await s.put("a/film.mp4", bytes("whole"), "video/mp4");
    // The copy stops: what it is copied from isn't there.
    await expect(s.put("a/film.mp4", { path: join(dir, "gone.mp4") }, "video/mp4")).rejects.toThrow(
      "ENOENT",
    );
    expect(await s.read("a/film.mp4")).toBe("whole");
    expect(readdirSync(join(dir, "a"))).toEqual(["film.mp4"]);
    // What a crash left half written is no file of the host.
    writeFileSync(join(dir, "a/film.mp4.1-x.writing"), "wh");
    expect(await s.list("a/")).toEqual(["a/film.mp4"]);
  });

  test("of two writes over one version, only the first goes through", async () => {
    const dir = tempFolder("manage-put-");
    // Two drivers of one folder, as two parts of the tool each make their own.
    const tries = ["1", "2", "3"].map((n) =>
      localStorage(dir).putIf?.("a.json", bytes(n), "application/json", undefined),
    );
    expect(await Promise.all(tries)).toEqual([true, false, false]);
    expect(await localStorage(dir).read("a.json")).toBe("1");
  });
});

describe.each(drivers)("the %s storage driver", { tags: ["sanity"] }, (_name, make) => {
  test("lists files with when each was last written", async () => {
    const s = make();
    await s.put("a/2.txt", bytes("2"), "text/plain");
    await s.put("a/1.txt", bytes("1"), "text/plain");
    await s.put("b/3.txt", bytes("3"), "text/plain");
    const aged = await (s.listAged as NonNullable<Storage["listAged"]>)("a/");
    expect(aged.map((o) => o.key)).toEqual(["a/1.txt", "a/2.txt"]);
    for (const o of aged) expect(Number.isFinite(o.at)).toBe(true);
  });

  test("writes a file only over the version it read, or only when there is none", async () => {
    const s = make();
    expect(await s.readTagged?.("a/x.json")).toBeUndefined();
    expect(await s.putIf?.("a/x.json", bytes("1"), "application/json", undefined)).toBe(true);
    // There is one now: a write that wants none is refused.
    expect(await s.putIf?.("a/x.json", bytes("2"), "application/json", undefined)).toBe(false);
    const first = await s.readTagged?.("a/x.json");
    expect(first?.text).toBe("1");
    expect(await s.putIf?.("a/x.json", bytes("2"), "application/json", first?.tag)).toBe(true);
    // Its version moved on: the old tag writes nothing.
    expect(await s.putIf?.("a/x.json", bytes("3"), "application/json", first?.tag)).toBe(false);
    expect(await s.read("a/x.json")).toBe("2");
    expect((await s.readTagged?.("a/x.json"))?.tag).not.toBe(first?.tag);
  });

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

  test("reads a file back as text, and a missing one as undefined", async () => {
    const storage = make();
    await storage.put("g/gallery.json", new TextEncoder().encode('{"a":1}'), "application/json");
    expect(await storage.read("g/gallery.json")).toBe('{"a":1}');
    expect(await storage.read("g/none.json")).toBeUndefined();
    expect(await storage.bytes("g/gallery.json")).toEqual(new TextEncoder().encode('{"a":1}'));
    expect(await storage.bytes("g/none.json")).toBeUndefined();
    // Saved to disk, as a film too big to hold is.
    // Into a folder that isn't there yet: it is made.
    const path = join(tempFolder("manage-save-"), "new", "gallery.json");
    expect(await storage.save("g/gallery.json", path)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe('{"a":1}');
    expect(await storage.save("g/none.json", path)).toBe(false);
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
    sleep: async () => undefined,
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

  test("signs a header named twice in different case once", () => {
    const signed = signS3({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: { Range: "bytes=0-9", range: "bytes=0-9" },
      body: "",
      accessKeyId: "k",
      secretAccessKey: "s",
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(signed["authorization"]).toContain(
      "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,",
    );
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
    // A key given twice is sorted by its values too.
    expect(sign("https://s.test/b/k?a=2&a=1")).toBe(sign("https://s.test/b/k?a=1&a=2"));
  });

  test.each([
    [
      "put",
      (s: Storage) => s.put("a.webp", new TextEncoder().encode("x"), "image/webp"),
      "R2 put a.webp failed: 500 nope",
    ],
    ["head", (s: Storage) => s.has("a.webp"), "R2 head a.webp failed: 500"],
    ["get", (s: Storage) => s.read("a.webp"), "R2 get a.webp failed: 500"],
    ["get bytes", (s: Storage) => s.bytes("a.webp"), "R2 get a.webp failed: 500"],
    ["save", (s: Storage) => s.save("a.webp", "/nowhere/a.webp"), "R2 get a.webp failed: 500"],
    ["list", (s: Storage) => s.list("a/"), "R2 list failed: 500"],
    ["delete", (s: Storage) => s.delete("a.webp"), "R2 delete a.webp failed: 500 nope"],
  ])("a failed %s says so, with its status", async (_name, call, message) => {
    await expect(call(answering(500))).rejects.toThrow(message);
  });

  test("every answer's body is read or let go, and the bucket's Cache-Control is kept", async () => {
    const cancelled: string[] = [];
    const sent: Record<string, string>[] = [];
    let status = 503;
    const s = r2Storage({
      accountId: "acct",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
      publicUrl: "https://m.test",
      cacheControl: "private, no-store",
      fetch: async (_url, init) => {
        sent.push(init?.headers as Record<string, string>);
        const answer = status;
        status = answer === 503 ? 404 : 200;
        if (answer === 200) return new Response(null, { status: 200 });
        const body = new ReadableStream({
          cancel: () => {
            cancelled.push(String(answer));
          },
        });
        return new Response(body, { status: answer });
      },
      sleep: async () => undefined,
    });
    expect(await s.read("a.json")).toBeUndefined();
    expect(cancelled).toEqual(["503", "404"]);
    await s.put("a.json", new Uint8Array([1]), "application/json");
    expect(sent.at(-1)?.["cache-control"]).toBe("private, no-store");
  });

  test("a missing file is no error to head or delete, and the public URL gains its slash", async () => {
    const s = answering(404, "");
    expect(await s.has("a.webp")).toBe(false);
    await expect(s.delete("a.webp")).resolves.toBeUndefined();
    expect(s.url("a.webp")).toBe("https://m.test/a.webp");
  });

  test("a listing follows each continuation token and unescapes keys", async () => {
    const pages = [
      "<ListBucketResult><Contents><Key>b/2 &amp; 3.webp</Key></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>t1&amp;x=&lt;2&gt;</NextContinuationToken></ListBucketResult>",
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
    // The token goes back as S3 wrote it, unescaped from the XML.
    expect(new URL(urls[1] ?? "").searchParams.get("continuation-token")).toBe("t1&x=<2>");
  });

  test("the environment picks the driver, and R2 needs its keys", () => {
    expect(storageFromEnv({}).name).toMatch(/^local/);
    expect(() => storageFromEnv({ MANAGE_DRIVER: "r2" })).toThrow(/R2_ACCOUNT_ID/);
    const keys = {
      MANAGE_DRIVER: "r2",
      R2_ACCOUNT_ID: "a",
      R2_BUCKET: "media",
      R2_ACCESS_KEY_ID: "k",
      R2_SECRET_ACCESS_KEY: "s",
      PUBLIC_MEDIA_BASE: "https://m.test/",
    };
    expect(storageFromEnv(keys).name).toBe("r2 (media)");
    // While the Site manager points the dev site's base at itself, the real one is kept aside.
    const managed = { ...keys, PUBLIC_MEDIA_BASE: "http://127.0.0.1:5180/_manage/media/" };
    expect(
      storageFromEnv({ ...managed, MANAGE_MEDIA_BASE: "https://m.test/" }).url("a/b.webp"),
    ).toBe("https://m.test/a/b.webp");
    expect(storageFromEnv(keys).url("a/b.webp")).toBe("https://m.test/a/b.webp");
  });
});

describe("uploads stay off CI", { tags: ["sanity"] }, () => {
  test("the R2 driver refuses to run in CI", () => {
    expect(() =>
      storageFromEnv({
        MANAGE_DRIVER: "r2",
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

/** An R2 driver whose fetch gives each answer in turn, recording each request. */
const flaky = (answers: (number | Error)[]) => {
  const seen: RequestInit[] = [];
  const waits: number[] = [];
  const s = r2Storage({
    accountId: "acct",
    bucket: "b",
    accessKeyId: "k",
    secretAccessKey: "s",
    publicUrl: "https://m.test",
    fetch: async (_url, init) => {
      seen.push(init ?? {});
      if (init?.body instanceof ReadableStream) await new Response(init.body).arrayBuffer();
      const next = answers.shift() ?? 200;
      if (next instanceof Error) throw next;
      return new Response(next === 200 ? null : "busy", { status: next });
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  return { s, seen, waits };
};

describe("R2 uploads that fail or are large", { tags: ["regression"] }, () => {
  test("a download's body gets the time its size needs, not one request's ten minutes", async () => {
    vi.useFakeTimers();
    try {
      const signals: AbortSignal[] = [];
      const sized = (length: string) =>
        r2Storage({
          accountId: "acct",
          bucket: "b",
          accessKeyId: "k",
          secretAccessKey: "s",
          publicUrl: "https://m.test",
          fetch: async (_url, init) => {
            signals.push(init?.signal as AbortSignal);
            return new Response("film", { headers: { "content-length": length } });
          },
        });
      const out = join(tempFolder("manage-save-"), "film.mp4");
      // A film of 3 GB whose body is still arriving: within its time after the ten minutes a
      // small request gets, and cut off only once the time its size needs is up.
      const slow = r2Storage({
        accountId: "acct",
        bucket: "b",
        accessKeyId: "k",
        secretAccessKey: "s",
        publicUrl: "https://m.test",
        fetch: async (_url, init) => {
          signals.push(init?.signal as AbortSignal);
          const body = new ReadableStream<Uint8Array>({
            start(c) {
              init?.signal?.addEventListener("abort", () => c.error(init.signal?.reason));
            },
          });
          return new Response(body, { headers: { "content-length": String(3 * 1024 ** 3) } });
        },
      });
      const cut = slow.save("g/film.mp4", out).then(
        () => undefined,
        (error: Error) => error,
      );
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS + 1000);
      expect(signals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(timeoutFor(3 * 1024 ** 3));
      expect(signals[0]?.aborted).toBe(true);
      expect((await cut)?.message).toContain("timed out");
      // Cut off, it leaves no part of the film to be taken for the whole.
      expect(existsSync(out)).toBe(false);
      // One that has arrived is done with its timer: nothing is cut off, or left waiting, later.
      expect(await sized("").save("g/film.mp4", out)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS + 1000);
      expect(signals[1]?.aborted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a guarded read or write the bucket refuses says so", async () => {
    await expect(flaky([403]).s.readTagged?.("a.json")).rejects.toThrow(
      "R2 get a.json failed: 403",
    );
    // An answer with no ETag can't guard a write.
    await expect(flaky([200]).s.readTagged?.("a.json")).rejects.toThrow(
      "R2 get a.json gave no ETag",
    );
    await expect(
      flaky([403]).s.putIf?.("a.json", bytes("1"), "application/json", '"t"'),
    ).rejects.toThrow("R2 put a.json failed: 403 busy");
    const { s, seen } = flaky([200]);
    expect(await s.putIf?.("a.json", bytes("1"), "application/json", '"t"')).toBe(true);
    expect(new Headers(seen[0]?.headers).get("if-match")).toBe('"t"');
  });

  test("a dropped connection, a 429 or a 5xx is tried again with a growing wait", async () => {
    const { s, seen, waits } = flaky([new TypeError("fetch failed"), 503]);
    await s.put("a.webp", new Uint8Array([1]), "image/webp");
    expect(seen).toHaveLength(3);
    expect(waits).toEqual([1000, 2000]);
    expect(seen.every((i) => i.signal instanceof AbortSignal)).toBe(true);
    expect(timeoutFor(0)).toBe(TIMEOUT_MS);
    // The largest zip, on a slow uplink: hours, not minutes.
    expect(timeoutFor(4.9 * 1024 ** 3)).toBeGreaterThan(2 * 60 * 60_000);
  });

  test("after the last attempt the failure stops the run; a 4xx is never retried", async () => {
    const down = flaky(Array.from({ length: ATTEMPTS }, () => 500));
    await expect(down.s.put("a.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow(
      "R2 put a.webp failed: 500 busy",
    );
    expect(down.seen).toHaveLength(ATTEMPTS);
    const gone = flaky(Array.from({ length: ATTEMPTS }, () => new TypeError("fetch failed")));
    await expect(gone.s.has("a.webp")).rejects.toThrow("fetch failed");
    const denied = flaky([403]);
    await expect(denied.s.put("a.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow(/403/);
    expect(denied.seen).toHaveLength(1);
  });

  test("a file is streamed from disk with its length, unsigned, and reopened for a retry", async () => {
    const dir = tempFolder("film-");
    const film = join(dir, "clip.mp4");
    writeFileSync(film, "0123456789");
    const { s, seen } = flaky([502]);
    await s.put("studio/a/film/video-aaaaaaaa.mp4", { path: film }, "video/mp4");
    expect(seen).toHaveLength(2);
    for (const init of seen) {
      const headers = new Headers(init.headers);
      expect(init.body).toBeInstanceOf(ReadableStream);
      expect(headers.get("content-length")).toBe("10");
      expect(headers.get("x-amz-content-sha256")).toBe("UNSIGNED-PAYLOAD");
    }
  });

  test("a stopped job cuts off the upload in flight, and tries no more", async () => {
    const stop = new AbortController();
    const seen: RequestInit[] = [];
    const s = r2Storage({
      accountId: "acct",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
      publicUrl: "https://m.test",
      // The upload hangs until its signal aborts, as a slow one does.
      fetch: (_url, init) =>
        new Promise((_done, fail) => {
          seen.push(init ?? {});
          init?.signal?.addEventListener("abort", () => fail(init.signal?.reason));
          stop.abort(new Error("stopped"));
        }),
      sleep: async () => undefined,
    });
    const host = stoppable(s, stop.signal);
    await expect(host.put("a.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow("stopped");
    expect(seen).toHaveLength(1);
    // Stopped before it starts: nothing is asked.
    await expect(host.put("b.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow("stopped");
    expect(seen).toHaveLength(1);
    const local = stoppable(localStorage(tempFolder("media-")), stop.signal);
    await expect(local.put("c.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow("stopped");
    expect(await local.has("c.webp")).toBe(false);
    // No job, no signal: the host as it is.
    expect(stoppable(s, undefined)).toBe(s);
  });

  test("the local driver copies a file from disk", async () => {
    const dir = tempFolder("media-");
    const film = join(dir, "clip.mp4");
    writeFileSync(film, "film");
    const local = localStorage(join(dir, "out"));
    await local.put("f/video.mp4", { path: film }, "video/mp4");
    expect(await local.has("f/video.mp4")).toBe(true);
  });

  test("with no wait given, a retry waits a second", async () => {
    let calls = 0;
    const s = r2Storage({
      accountId: "acct",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
      publicUrl: "https://m.test",
      fetch: async () => new Response(null, { status: calls++ ? 200 : 503 }),
    });
    const start = Date.now();
    await s.put("a.webp", new Uint8Array([1]), "image/webp");
    expect(Date.now() - start).toBeGreaterThanOrEqual(900);
  });

  test("XML's five escapes are undone", () => {
    expect(unescapeXml("a&amp;b&lt;c&gt;d&quot;e&apos;f&amp;lt;")).toBe(`a&b<c>d"e'f&lt;`);
  });
});

describe("staged copies", { tags: ["smoke"] }, () => {
  test("are as new as their newer copy, and a host with no dates leaves them dateless", async () => {
    const here = localStorage(tempFolder("media-"));
    const there = localStorage(tempFolder("media-"));
    await there.put("a/x.webp", bytes("old"), "image/webp");
    await here.put("a/x.webp", bytes("new"), "image/webp");
    await there.put("a/y.webp", bytes("y"), "image/webp");
    const both = await (stagedStorage(here, there).listAged as NonNullable<Storage["listAged"]>)(
      "a/",
    );
    expect(both.map((o) => o.key)).toEqual(["a/x.webp", "a/y.webp"]);
    const { listAged: _l, ...plain } = there;
    const blind = await (stagedStorage(here, plain).listAged as NonNullable<Storage["listAged"]>)(
      "a/",
    );
    expect(blind.map((o) => Number.isNaN(o.at))).toEqual([true, true]);
  });

  test("go into the staging folder and read from it first, then the host", async () => {
    const here = tempFolder("staged-");
    const there = tempFolder("host-");
    const host = localStorage(there, "https://m.test/");
    await host.put("a/on-host.webp", new TextEncoder().encode("host"), "image/webp");
    await host.put("a/both.webp", new TextEncoder().encode("old"), "image/webp");
    // A delete the host refuses leaves the staged copy too.
    const kept = localStorage(tempFolder("staged-"));
    await kept.put("a/kept.webp", new TextEncoder().encode("staged"), "image/webp");
    const refuses: Storage = {
      ...host,
      delete: async () => {
        throw new Error("refused");
      },
    };
    await expect(stagedStorage(kept, refuses).delete("a/kept.webp")).rejects.toThrow("refused");
    expect(await kept.has("a/kept.webp")).toBe(true);
    const s = stagedStorage(localStorage(here), host);
    expect(s.name).toBe(`local (${there}), staged in local (${here})`);
    await s.put("a/both.webp", new TextEncoder().encode("new"), "image/webp");
    await s.put("a/new.webp", new TextEncoder().encode("staged"), "image/webp");
    expect(existsSync(join(there, "a/new.webp"))).toBe(false);
    expect(await s.read("a/both.webp")).toBe("new");
    expect(await s.read("a/on-host.webp")).toBe("host");
    expect(await s.read("a/none.webp")).toBeUndefined();
    expect(new TextDecoder().decode(await s.bytes("a/new.webp"))).toBe("staged");
    expect(new TextDecoder().decode(await s.bytes("a/on-host.webp"))).toBe("host");
    expect(await s.has("a/new.webp")).toBe(true);
    expect(await s.has("a/on-host.webp")).toBe(true);
    expect(await s.has("a/none.webp")).toBe(false);
    const out = join(tempFolder("manage-saved-"), "saved");
    expect(await s.save("a/new.webp", out)).toBe(true);
    expect(readFileSync(out, "utf8")).toBe("staged");
    expect(await s.save("a/on-host.webp", out)).toBe(true);
    expect(readFileSync(out, "utf8")).toBe("host");
    expect(await s.save("a/none.webp", out)).toBe(false);
    expect(await s.list("a/")).toEqual(["a/both.webp", "a/new.webp", "a/on-host.webp"]);
    expect(s.url("a/new.webp")).toBe("https://m.test/a/new.webp");
    await s.delete("a/both.webp");
    expect(await host.has("a/both.webp")).toBe(false);
    expect(await localStorage(here).has("a/both.webp")).toBe(false);
  });

  test("the environment stages over its host while the Site manager runs", () => {
    const here = tempFolder("staged-");
    expect(storageFromEnv({ MANAGE_STAGED: here }).name).toMatch(/^local .*, staged in local/);
    expect(hostFromEnv({ MANAGE_STAGED: here }).name).toMatch(/^local \([^,]*\)$/);
  });
});
