// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where prepared photos and films are kept: one interface with a local
 * driver, for the site's own `apps/web/public/media/` folder, and an R2 driver for the public and client buckets. R2
 * speaks the S3 API; the driver signs its requests (AWS Signature Version 4) with node:crypto, so it
 * needs no SDK. Sync and the item jobs work through it.
 *
 * @module
 */

import { createHash, createHmac, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeStream } from "node:stream/web";
import { REAL_BASE, siteDir } from "./shared/site.ts";
import { refuseInDev } from "./shared/dev.ts";
import { WRITING, writeWhole } from "./shared/yaml.ts";

/** What a file holds: bytes in memory, or a file on disk, which is streamed and never read whole. */
export type Body = Uint8Array | { readonly path: string };

/** How many times a request to R2 is tried before the run stops. */
export const ATTEMPTS = 3;
/** How long one request may take, in ms, whatever its size. */
export const TIMEOUT_MS = 10 * 60_000;
/** The slowest upload worth waiting for, in bytes per ms (4 Mbit/s): a large file gets longer. */
const SLOWEST_UPLOAD = 500;
/** How long a request with a body this big may take, in ms. */
export const timeoutFor = (bytes: number): number => Math.max(TIMEOUT_MS, bytes / SLOWEST_UPLOAD);
/** The wait before the first retry, in ms; it doubles each time. */
const RETRY_MS = 1000;
/** S3's marker for a body that isn't hashed into the signature, so it can be streamed. */
const UNSIGNED = "UNSIGNED-PAYLOAD";

/** What every storage driver offers. */
export interface Storage {
  /** The driver's name, for messages. */
  readonly name: string;
  /** Writes one file, replacing any with the same key; given a signal, it stops when that aborts. */
  put(key: string, body: Body, type: string, signal?: AbortSignal): Promise<void>;
  /** Whether a file exists. */
  has(key: string): Promise<boolean>;
  /** A text file's contents; undefined when it doesn't exist. */
  read(key: string): Promise<string | undefined>;
  /** A file's bytes; undefined when it doesn't exist. */
  bytes(key: string): Promise<Uint8Array | undefined>;
  /** Saves a file to disk, streamed, however big; false when it doesn't exist. */
  save(key: string, path: string): Promise<boolean>;
  /** Every key that starts with a prefix, sorted. */
  list(prefix?: string): Promise<string[]>;
  /**
   * Every key that starts with a prefix, sorted, with when its file was last written (ms since
   * 1970). A driver that can't tell has none.
   */
  listAged?(prefix?: string): Promise<{ readonly key: string; readonly at: number }[]>;
  /** Removes one file; a file that is already gone is not an error. */
  delete(key: string): Promise<void>;
  /** The public address of a key. */
  url(key: string): string;
  /**
   * A text file's contents with a tag naming this version of it, for {@link Storage.putIf};
   * undefined when it doesn't exist. A driver that can't tell versions apart has none.
   */
  readTagged?(key: string): Promise<{ readonly text: string; readonly tag: string } | undefined>;
  /**
   * Writes one file only if it is still the version a tag names, or, with no tag, only if there
   * is none yet.
   *
   * @returns false when the file changed since (or exists, with no tag), writing nothing.
   */
  putIf?(key: string, body: Uint8Array, type: string, tag: string | undefined): Promise<boolean>;
}

/** Rejects keys that could escape the folder or bucket. */
const checkKey = (key: string): string => {
  if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(key) || key.split("/").some((p) => p === ".." || p === ""))
    throw new Error(`Bad media key: ${key}`);
  return key;
};

/** A local file's version tag: its contents' hash. */
const tagOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The last write under way of each local file, by its path: the next one of that file waits for it. */
const writes = new Map<string, Promise<unknown>>();

/** Runs a write of a local file once every write of it before has ended. */
const inTurn = async <T>(path: string, write: () => Promise<T>): Promise<T> => {
  const before = writes.get(path) ?? Promise.resolve();
  const mine = before.then(write, write);
  writes.set(path, mine);
  try {
    return await mine;
  } finally {
    if (writes.get(path) === mine) writes.delete(path);
  }
};

/** Writes a local file whole or not at all, from memory or as a copy of a file on disk. */
const writeLocal = async (path: string, body: Body): Promise<void> => {
  if (!("path" in body)) {
    writeWhole(path, body);
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  const next = `${path}.${process.pid}-${randomUUID()}${WRITING}`;
  try {
    await copyFile(body.path, next);
    await rename(next, path);
  } catch (error) {
    await rm(next, { force: true });
    throw error;
  }
};

/** The local driver: files in a folder, served by the site under `media/`. */
export const localStorage = (dir: string, publicBase = "media/"): Storage => ({
  name: `local (${dir})`,
  async put(key, body, _type, signal) {
    signal?.throwIfAborted();
    const path = join(dir, checkKey(key));
    await inTurn(path, () => writeLocal(path, body));
  },
  async has(key) {
    try {
      return (await stat(join(dir, checkKey(key)))).isFile();
    } catch {
      return false;
    }
  },
  async read(key) {
    try {
      return await readFile(join(dir, checkKey(key)), "utf8");
    } catch {
      return undefined;
    }
  },
  async readTagged(key) {
    const text = await this.read(key);
    return text === undefined ? undefined : { text, tag: tagOf(text) };
  },
  async putIf(key, body, _type, tag) {
    // One machine writes a local folder, one write of a file at a time: what is there is compared,
    // then written, with no other write between.
    const path = join(dir, checkKey(key));
    return inTurn(path, async () => {
      const now = await this.read(key);
      if ((now === undefined ? undefined : tagOf(now)) !== tag) return false;
      await writeLocal(path, body);
      return true;
    });
  },
  async bytes(key) {
    try {
      return new Uint8Array(await readFile(join(dir, checkKey(key))));
    } catch {
      return undefined;
    }
  },
  async save(key, path) {
    // Only a file that isn't here is "not there": one that can't be written where asked throws.
    if (!(await this.has(key))) return false;
    await mkdir(dirname(path), { recursive: true });
    await copyFile(join(dir, checkKey(key)), path);
    return true;
  },
  async list(prefix = "") {
    const walk = async (d: string): Promise<string[]> => {
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        return [];
      }
      return (
        await Promise.all(
          entries.map((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])),
        )
      ).flat();
    };
    // From the prefix's deepest folder, not the whole host: a prefix names one item's files.
    const under = prefix.slice(0, prefix.lastIndexOf("/") + 1);
    const from = under.split("/").includes("..") ? dir : join(dir, under);
    return (
      (await walk(from))
        .map((f) => relative(dir, f).split("\\").join("/"))
        // A write cut short may have left its unfinished copy: no file of the host.
        .filter((k) => k.startsWith(prefix) && !k.endsWith(WRITING))
        .toSorted()
    );
  },
  async listAged(prefix = "") {
    const keys = await this.list(prefix);
    const aged = await Promise.all(
      keys.map(async (key) => {
        try {
          return [{ key, at: (await stat(join(dir, key))).mtimeMs }];
        } catch {
          // Deleted since it was listed: it is no longer there to have an age.
          return [];
        }
      }),
    );
    return aged.flat();
  },
  async delete(key) {
    await rm(join(dir, checkKey(key)), { force: true });
  },
  url: (key) => `${publicBase}${checkKey(key)}`,
});

/** What the R2 driver needs; the keys come from the environment, never from content. */
export interface R2Options {
  readonly accountId: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** The bucket's public address, such as `https://media.example.com/`. */
  readonly publicUrl: string;
  /**
   * The Cache-Control each file is stored with. Default: a year, immutable, since a public copy's
   * key carries its version. A private bucket's files (gallery.json is rewritten) pass another.
   */
  readonly cacheControl?: string;
  /** The S3 endpoint; defaults to the account's R2 endpoint. Tests point it at a fake. */
  readonly endpoint?: string;
  /** The fetch to use; tests pass a fake. */
  readonly fetch?: typeof fetch;
  /** The clock, for signing; tests pin it. */
  readonly now?: () => Date;
  /** The wait between attempts; tests skip it. */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** XML's five escapes, as S3 writes them in a listing's keys and tokens. */
const XML_ESCAPES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Undoes XML escaping. */
export const unescapeXml = (text: string): string =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ESCAPES[name] as string);

const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest();
/** RFC 3986 encoding, as Signature Version 4 wants it. */
const enc = (s: string): string =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * Signs one S3 request with Signature Version 4 (region `auto`, as R2 uses).
 *
 * @returns The headers to send, Authorization included.
 */
export const signS3 = (o: {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: Uint8Array | string;
  /** The payload's hash as sent; UNSIGNED-PAYLOAD for a streamed body. Default: the body's. */
  payloadHash?: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
  /** R2 signs for `auto`; the AWS test vectors use a real region. */
  region?: string;
}): Record<string, string> => {
  const region = o.region ?? "auto";
  const amzDate = o.now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const payload = o.payloadHash ?? sha256(o.body);
  const headers: Record<string, string> = {
    ...o.headers,
    host: o.url.host,
    "x-amz-content-sha256": payload,
    "x-amz-date": amzDate,
  };
  // A name given twice in different case is signed once.
  const names = [...new Set(Object.keys(headers).map((k) => k.toLowerCase()))].toSorted();
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()]),
  );
  const query = [...o.url.searchParams]
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .toSorted(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0));
  const canonical = [
    o.method,
    o.url.pathname
      .split("/")
      .map((p) => enc(decodeURIComponent(p)))
      .join("/"),
    query.map(([k, v]) => `${k}=${v}`).join("&"),
    names.map((n) => `${n}:${lower[n]}\n`).join(""),
    names.join(";"),
    payload,
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${o.secretAccessKey}`, day), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${o.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
};

/** Lets go of a response's body that won't be read, so its connection is freed. */
const discard = async (res: Response): Promise<void> => {
  try {
    await res.body?.cancel();
  } catch {
    // Already read or gone: nothing holds the connection.
  }
};

/** The R2 driver: a bucket, through its S3 API. */
export const r2Storage = (o: R2Options): Storage => {
  const endpoint = (o.endpoint ?? `https://${o.accountId}.r2.cloudflarestorage.com`).replace(
    /\/$/,
    "",
  );
  const doFetch = o.fetch ?? fetch;
  const now = o.now ?? (() => new Date());
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  /** Each download's timer for its body, cleared when the body has been read. */
  const bodyTimers = new WeakMap<Response, NodeJS.Timeout>();
  /** One request, signed afresh, with a file body opened afresh, on each attempt. */
  const once = async (
    method: string,
    url: URL,
    body: Body | string,
    headers: Record<string, string>,
    stop?: AbortSignal,
    download = false,
  ): Promise<Response> => {
    const streamed = typeof body !== "string" && "path" in body;
    const size = streamed ? (await stat(body.path)).size : 0;
    const signed = signS3({
      method,
      url,
      headers: streamed ? { ...headers, "content-length": String(size) } : headers,
      body: streamed ? "" : body,
      ...(streamed ? { payloadHash: UNSIGNED } : {}),
      accessKeyId: o.accessKeyId,
      secretAccessKey: o.secretAccessKey,
      now: now(),
    });
    const payload = streamed
      ? { body: Readable.toWeb(createReadStream(body.path)) as ReadableStream, duplex: "half" }
      : { body: typeof body === "string" ? body : new Uint8Array(body) };
    // A download's answer may take as long as any request; its body then gets the time its
    // size needs, as the host states it, so a film of several GB isn't cut off part way.
    const late = new AbortController();
    const within = (ms: number): NodeJS.Timeout =>
      setTimeout(() => late.abort(new DOMException("The download timed out", "TimeoutError")), ms);
    const limit = download ? late.signal : AbortSignal.timeout(timeoutFor(size));
    const answer = download ? within(TIMEOUT_MS) : undefined;
    try {
      const res = await doFetch(url, {
        method,
        headers: signed,
        signal: stop ? AbortSignal.any([limit, stop]) : limit,
        ...(method === "PUT" ? payload : {}),
      } as RequestInit);
      if (download)
        bodyTimers.set(res, within(timeoutFor(Number(res.headers.get("content-length")) || 0)));
      return res;
    } finally {
      clearTimeout(answer);
    }
  };
  /** A request, tried again after a network failure, a timeout, a 429 or a 5xx. */
  const call = async (
    method: string,
    path: string,
    body: Body | string = "",
    headers: Record<string, string> = {},
    query = "",
    stop?: AbortSignal,
    download = false,
  ): Promise<Response> => {
    const url = new URL(`${endpoint}/${o.bucket}${path}${query}`);
    for (let attempt = 1; ; attempt++) {
      // Stopped: no next try.
      stop?.throwIfAborted();
      try {
        // oxlint-disable-next-line no-await-in-loop -- each attempt waits for the last
        const res = await once(method, url, body, headers, stop, download);
        if ((res.status !== 429 && res.status < 500) || attempt === ATTEMPTS) return res;
        // oxlint-disable-next-line no-await-in-loop -- the failed answer goes before the next try
        await discard(res);
      } catch (error) {
        if (attempt === ATTEMPTS || stop?.aborted) throw error;
      }
      // oxlint-disable-next-line no-await-in-loop -- the backoff between attempts
      await sleep(RETRY_MS * 2 ** (attempt - 1));
    }
  };
  const publicUrl = o.publicUrl.endsWith("/") ? o.publicUrl : `${o.publicUrl}/`;
  /** Every object under a prefix, sorted, with when it was last written (none: not a number). */
  const listed = async (prefix = ""): Promise<{ key: string; at: number }[]> => {
    // One page after another: each page names the token for the next.
    const page = async (token: string): Promise<{ key: string; at: number }[]> => {
      const q = new URLSearchParams({
        "list-type": "2",
        prefix,
        ...(token ? { "continuation-token": token } : {}),
      });
      const res = await call("GET", "", "", {}, `?${q}`);
      if (!res.ok) {
        await discard(res);
        throw new Error(`R2 list failed: ${res.status}`);
      }
      const xml = await res.text();
      const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => {
        const part = m[1] ?? "";
        const when = /<LastModified>([^<]*)<\/LastModified>/.exec(part)?.[1];
        return {
          key: unescapeXml(/<Key>([^<]*)<\/Key>/.exec(part)?.[1] ?? ""),
          at: when === undefined ? Number.NaN : Date.parse(when),
        };
      });
      const next = /<IsTruncated>true<\/IsTruncated>/.test(xml)
        ? unescapeXml(/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? "")
        : "";
      return next ? [...objects, ...(await page(next))] : objects;
    };
    return (await page("")).toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };
  return {
    name: `r2 (${o.bucket})`,
    async put(key, body, type, signal) {
      const res = await call(
        "PUT",
        `/${checkKey(key)}`,
        body,
        {
          "content-type": type,
          "cache-control": o.cacheControl ?? "public, max-age=31536000, immutable",
        },
        "",
        signal,
      );
      if (!res.ok) throw new Error(`R2 put ${key} failed: ${res.status} ${await res.text()}`);
      await discard(res);
    },
    async has(key) {
      const res = await call("HEAD", `/${checkKey(key)}`);
      await discard(res);
      if (res.status === 404) return false;
      if (!res.ok) throw new Error(`R2 head ${key} failed: ${res.status}`);
      return true;
    },
    async read(key) {
      const res = await call("GET", `/${checkKey(key)}`);
      if (!res.ok) await discard(res);
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`R2 get ${key} failed: ${res.status}`);
      return res.text();
    },
    async readTagged(key) {
      const res = await call("GET", `/${checkKey(key)}`);
      if (!res.ok) await discard(res);
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`R2 get ${key} failed: ${res.status}`);
      const tag = res.headers.get("etag");
      if (!tag) throw new Error(`R2 get ${key} gave no ETag`);
      return { text: await res.text(), tag };
    },
    async putIf(key, body, type, tag) {
      // R2 writes only if the object is still the version named, or, with If-None-Match, absent.
      const res = await call("PUT", `/${checkKey(key)}`, body, {
        "content-type": type,
        "cache-control": o.cacheControl ?? "public, max-age=31536000, immutable",
        ...(tag === undefined ? { "if-none-match": "*" } : { "if-match": tag }),
      });
      if (res.status === 412) {
        await discard(res);
        return false;
      }
      if (!res.ok) throw new Error(`R2 put ${key} failed: ${res.status} ${await res.text()}`);
      await discard(res);
      return true;
    },
    async bytes(key) {
      const res = await call("GET", `/${checkKey(key)}`);
      if (!res.ok) await discard(res);
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`R2 get ${key} failed: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async save(key, path) {
      const res = await call("GET", `/${checkKey(key)}`, "", {}, "", undefined, true);
      try {
        if (!res.ok) await discard(res);
        if (res.status === 404) return false;
        if (!res.ok || !res.body) throw new Error(`R2 get ${key} failed: ${res.status}`);
        await mkdir(dirname(path), { recursive: true });
        try {
          await pipeline(Readable.fromWeb(res.body as NodeStream), createWriteStream(path));
        } catch (error) {
          // A download cut off leaves no part of a file to be taken for the whole.
          await rm(path, { force: true });
          throw error;
        }
        return true;
      } finally {
        clearTimeout(bodyTimers.get(res));
      }
    },
    list: async (prefix = "") => (await listed(prefix)).map((object) => object.key),
    listAged: listed,
    async delete(key) {
      // S3 answers 204 whether or not the file was there.
      const res = await call("DELETE", `/${checkKey(key)}`);
      if (!res.ok && res.status !== 404)
        throw new Error(`R2 delete ${key} failed: ${res.status} ${await res.text()}`);
      await discard(res);
    },
    url: (key) => `${publicUrl}${checkKey(key)}`,
  };
};

/**
 * Every key under a prefix with when its file was last written; a driver that can't tell gives
 * each one no time (not a number), which nothing reads as old.
 */
export const agedOf = async (
  storage: Storage,
  prefix?: string,
): Promise<{ readonly key: string; readonly at: number }[]> =>
  storage.listAged
    ? storage.listAged(prefix)
    : (await storage.list(prefix)).map((key) => ({ key, at: Number.NaN }));

/**
 * Where the Site manager stages web copies, set while it runs: copies are made into this folder by
 * their key on the host and wait there until Publish uploads them (see {@link stagedStorage}).
 */
export const STAGED_ENV = "MANAGE_STAGED";

/**
 * The host as it stands while copies wait to be uploaded: new copies go into the staging folder,
 * and a file is read from there first, then from the host, so a staged file counts as on the
 * host for every check. Taking a file away takes it from both.
 */
export const stagedStorage = (staged: Storage, host: Storage): Storage => ({
  name: `${host.name}, staged in ${staged.name}`,
  put: (key, body, type, signal) => staged.put(key, body, type, signal),
  has: async (key) => (await staged.has(key)) || host.has(key),
  read: async (key) => (await staged.read(key)) ?? host.read(key),
  bytes: async (key) => (await staged.bytes(key)) ?? host.bytes(key),
  save: async (key, path) => (await staged.save(key, path)) || host.save(key, path),
  list: async (prefix) => {
    const [here, there] = await Promise.all([staged.list(prefix), host.list(prefix)]);
    return [...new Set([...here, ...there])].toSorted();
  },
  // A file staged here and on the host is as new as its newer copy.
  listAged: async (prefix) => {
    const [here, there] = await Promise.all([agedOf(staged, prefix), agedOf(host, prefix)]);
    const at = new Map<string, number>();
    for (const o of [...there, ...here]) at.set(o.key, Math.max(at.get(o.key) ?? o.at, o.at));
    return [...at.keys()].toSorted().map((key) => ({ key, at: at.get(key) as number }));
  },
  // The host first: where it refuses, the staged copy stays too.
  delete: async (key) => {
    await host.delete(key);
    await staged.delete(key);
  },
  url: (key) => host.url(key),
});

/**
 * The driver the environment names: `MANAGE_DRIVER=r2` with the `R2_*` keys, else local; with
 * {@link STAGED_ENV} set, staged in that folder over it.
 */
export const storageFromEnv = (
  env: NodeJS.ProcessEnv = process.env,
  localDir = join(siteDir(), "public/media"),
): Storage => {
  const host = hostFromEnv(env, localDir);
  const staged = env[STAGED_ENV];
  return staged ? stagedStorage(localStorage(staged), host) : host;
};

/**
 * A host whose uploads stop when a job is stopped: the one in flight is cut off, not waited for,
 * and none after it starts.
 */
export const stoppable = (host: Storage, signal: AbortSignal | undefined): Storage =>
  signal
    ? { ...host, put: (key, body, type, own) => host.put(key, body, type, own ?? signal) }
    : host;

/** A host that refuses to change while Dev is on (see shared/dev.ts); reading goes on as before. */
const liveHost = (host: Storage): Storage => {
  // Every write goes through put, so Dev is asked: no conditional write of its own.
  const { putIf: _conditional, ...rest } = host;
  return {
    ...rest,
    put: async (key, body, type, signal) => {
      refuseInDev(`uploading ${key}`);
      return host.put(key, body, type, signal);
    },
    delete: async (key) => {
      refuseInDev(`removing ${key}`);
      return host.delete(key);
    },
  };
};

/** The host the environment names, never staged: where Publish uploads to. */
export const hostFromEnv = (
  env: NodeJS.ProcessEnv = process.env,
  localDir = join(siteDir(), "public/media"),
): Storage => liveHost(namedHost(env, localDir));

/** The host the environment names, as it is. */
const namedHost = (env: NodeJS.ProcessEnv, localDir: string): Storage => {
  if (env["MANAGE_DRIVER"] !== "r2") return localStorage(localDir);
  // The token lives in Mark's own .env: uploads never run in CI.
  if (env["CI"]) throw new Error("MANAGE_DRIVER=r2 uploads from your own machine, never from CI");
  const need = (name: string): string => {
    const value = env[name];
    if (!value)
      throw new Error(
        `MANAGE_DRIVER=r2 needs ${name} in the environment; see "Photos and films" in DEVELOPING.md`,
      );
    return value;
  };
  return r2Storage({
    accountId: need("R2_ACCOUNT_ID"),
    bucket: need("R2_BUCKET"),
    accessKeyId: need("R2_ACCESS_KEY_ID"),
    secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
    // While the Site manager runs, the dev site's base points at it; the real one is kept aside.
    publicUrl: env[REAL_BASE] || need("PUBLIC_MEDIA_BASE"),
  });
};
