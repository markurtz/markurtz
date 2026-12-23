// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery, shown on the dev site exactly as a client sees it: the site's own client page
 * (`/studio/clients/`), with the client Worker's own code (apps/api) answering `/clients/api/` and
 * `/s/<token>` beside it in the dev server, reading the gallery from wherever the tool keeps them
 * (the client bucket, or `tools/manage/.clients` without R2).
 *
 * The preview can't change anything there or reach a real link:
 *
 * - The Worker's bucket is a read-only view of the client storage: it reads files and nothing
 *   else, and has no way to write or delete one.
 * - Its links are signed with a secret made for this launch, kept in memory only, so a preview
 *   link opens nothing on markurtz.com, and nothing after the tool stops. None is ever recorded
 *   in a gallery's ledger or written to a file.
 * - Its KV (the revoked list and the shares made in the preview) is in memory too: a share made
 *   from a preview is gone when the tool stops, and the real namespace is never read or written.
 *
 * @module
 */

import { createHash, randomBytes } from "node:crypto";
import { keys } from "@markurtz/media-contract/gallery";
import { importSecret, newLinkId, signToken } from "@markurtz/media-contract/token";
import type { Storage } from "../../storage.ts";

/** How long a preview link lasts, in seconds: a day, and never past the tool's own run. */
const PREVIEW_SECONDS = 86_400;

/** The reading half of the client storage: the only part the preview's Worker is handed. */
export type Reading = Pick<Storage, "name" | "bytes">;

/** Takes the reading half of a storage, so nothing given the preview can write. */
export const readingOf = (storage: Storage): Reading => ({
  name: storage.name,
  bytes: (key) => storage.bytes(key),
});

/** A file as the Worker reads one from R2: what it is, and, unless a condition held, its body. */
export interface BucketObject {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
  readonly httpEtag: string;
  readonly uploaded: Date;
  readonly body?: ReadableStream<Uint8Array>;
  readonly json?: () => Promise<unknown>;
  readonly text?: () => Promise<string>;
  readonly arrayBuffer?: () => Promise<ArrayBuffer>;
}

/** What the Worker asks of a read: a part of the file, or nothing when its etag is this one. */
export interface GetOptions {
  readonly range?: { readonly offset?: number; readonly length?: number; readonly suffix?: number };
  readonly onlyIf?: { readonly etagDoesNotMatch?: string };
}

/** The Worker's PHOTOS binding, as the preview gives it: reads only. */
export interface ReadOnlyBucket {
  head(key: string): Promise<BucketObject | null>;
  get(key: string, options?: GetOptions): Promise<BucketObject | null>;
}

const bodyOf = (bytes: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

/** The part of a file a range asks for. */
const partOf = (bytes: Uint8Array, range: GetOptions["range"]): Uint8Array => {
  if (!range) return bytes;
  if (range.suffix !== undefined) return bytes.subarray(Math.max(0, bytes.length - range.suffix));
  const start = range.offset ?? 0;
  return bytes.subarray(start, range.length === undefined ? undefined : start + range.length);
};

/**
 * The client storage as the Worker's bucket, for reading only: each file's etag is its bytes'
 * MD5, as R2's is for a file sent in one piece.
 */
export const bucketOf = (storage: Reading, now: () => Date = () => new Date()): ReadOnlyBucket => {
  const read = async (key: string): Promise<{ bytes: Uint8Array; etag: string } | undefined> => {
    const bytes = await storage.bytes(key);
    if (!bytes) return undefined;
    return { bytes, etag: createHash("md5").update(bytes).digest("hex") };
  };
  const about = (key: string, bytes: Uint8Array, etag: string): BucketObject => ({
    key,
    size: bytes.length,
    etag,
    httpEtag: `"${etag}"`,
    uploaded: now(),
  });
  return {
    async head(key) {
      const file = await read(key);
      return file ? about(key, file.bytes, file.etag) : null;
    },
    async get(key, options = {}) {
      const file = await read(key);
      if (!file) return null;
      const head = about(key, file.bytes, file.etag);
      if (options.onlyIf?.etagDoesNotMatch === file.etag) return head;
      const part = partOf(file.bytes, options.range);
      const text = (): Promise<string> => Promise.resolve(new TextDecoder().decode(part));
      return {
        ...head,
        body: bodyOf(part),
        text,
        json: async () => JSON.parse(await text()) as unknown,
        arrayBuffer: () => Promise.resolve(part.slice().buffer),
      };
    },
  };
};

/** A KV entry: its value and the metadata a list shows. */
interface Entry {
  readonly value: string;
  readonly metadata?: unknown;
}

/** The Worker's LINKS binding, kept in memory for one launch: the preview's shares. */
export const memoryKv = () => {
  const all = new Map<string, Entry>();
  return {
    get: (key: string): Promise<string | null> => Promise.resolve(all.get(key)?.value ?? null),
    put: (key: string, value: string, options: { metadata?: unknown } = {}): Promise<void> => {
      all.set(
        key,
        options.metadata === undefined ? { value } : { value, metadata: options.metadata },
      );
      return Promise.resolve();
    },
    delete: (key: string): Promise<void> => {
      all.delete(key);
      return Promise.resolve();
    },
    list: (options: { prefix?: string } = {}) =>
      Promise.resolve({
        keys: [...all]
          .filter(([name]) => name.startsWith(options.prefix ?? ""))
          .toSorted(([a], [b]) => a.localeCompare(b))
          .map(([name, e]) =>
            Object.assign({ name }, e.metadata === undefined ? {} : { metadata: e.metadata }),
          ),
        list_complete: true,
        cacheStatus: null,
      }),
  };
};

/** A rate limit that always lets the request through: the preview has one person. */
const NO_LIMIT = { limit: () => Promise.resolve({ success: true }) } as const;

/** The client Worker's module, as the preview runs it. */
export interface Worker {
  readonly fetch: (request: Request, env: unknown) => Response | Promise<Response>;
}

/* v8 ignore start -- the real Worker, which the preview's own tests load by this name */
/** Loads the client Worker's code. */
export const loadWorker = async (): Promise<Worker> => (await import("@markurtz/api")).default;
/* v8 ignore stop */

/** One launch's preview: its Worker, its secret, and the way to make a preview link. */
export interface Preview {
  /** Answers one of the Worker's requests. */
  readonly answer: (request: Request) => Promise<Response>;
  /** A preview link to a gallery: the client page's address, with the token after the #. */
  readonly link: (gallery: string) => Promise<string>;
}

/** What a preview needs. */
export interface PreviewOptions {
  /** The client storage in use now (it follows Production or Dev), reading only. */
  readonly storage: () => Reading;
  /** The site's own dev server, for the share page's shell. */
  readonly site: (path: string) => Promise<Response>;
  readonly worker?: () => Promise<Worker>;
  /** The secret, for tests; else a new one for this launch, in memory only. */
  readonly secret?: string;
  readonly now?: () => number;
}

/** Thrown for a gallery the storage has no gallery.json of: there is nothing to show yet. */
export class NotSent extends Error {}

/** Makes one launch's preview. */
export const previewOf = (options: PreviewOptions): Preview => {
  const secret = options.secret ?? randomBytes(32).toString("base64url");
  const now = options.now ?? Date.now;
  const kv = memoryKv();
  let worker: Promise<Worker> | undefined;
  const env = () => ({
    PHOTOS: bucketOf(options.storage()),
    LINKS: kv,
    SIGNING_SECRET: secret,
    SITE: { fetch: (url: URL | string) => options.site(new URL(url).pathname) },
    LIMITER: NO_LIMIT,
    LINK_LIMITER: NO_LIMIT,
  });
  return {
    answer: async (request) => {
      worker ??= (options.worker ?? loadWorker)();
      return (await worker).fetch(request, env());
    },
    link: async (gallery) => {
      if (!(await options.storage().bytes(keys.gallery(gallery))))
        throw new NotSent(`${gallery} has no photos sent yet: Send it first`);
      const token = await signToken(
        {
          id: newLinkId(),
          gallery,
          kind: "client",
          download: true,
          expires: Math.floor(now() / 1000) + PREVIEW_SECONDS,
        },
        await importSecret(secret),
      );
      return `/studio/clients/#${token}`;
    },
  };
};

/** Whether a request is the client Worker's: its API, or a share page (not the page's own shell). */
export const isWorkers = (url: string | undefined): boolean =>
  (url ?? "").startsWith("/clients/api/") || /^\/s\/[^/?#]+/.test(url ?? "");
