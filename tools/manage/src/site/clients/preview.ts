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
 * - A gallery not sent yet is shown from a draft made from its folder into a folder of the
 *   preview's own, never the client storage: nothing reaches a client until the first Send.
 *
 * @module
 */

import { createHash, randomBytes } from "node:crypto";
import { keys } from "@markurtz/media-contract/gallery";
import { importSecret, newLinkId, signToken } from "@markurtz/media-contract/token";
import type {
  WorkerBucket,
  WorkerEnv,
  WorkerGetOptions,
  WorkerKv,
  WorkerKvKey,
  WorkerObject,
} from "@markurtz/api";
import type { Job } from "../../shared/job.ts";
import type { Storage } from "../../storage.ts";
import { installRewriter } from "./rewriter.ts";

/** How long a preview link lasts, in seconds: a day, and never past the tool's own run. */
const PREVIEW_SECONDS = 86_400;

/** The reading half of the client storage: the only part the preview's Worker is handed. */
export type Reading = Pick<Storage, "name" | "bytes">;

/** Takes the reading half of a storage, so nothing given the preview can write. */
export const readingOf = (storage: Storage): Reading => ({
  name: storage.name,
  bytes: (key) => storage.bytes(key),
});

/** A file as the Worker reads one from R2. */
export type BucketObject = WorkerObject;

/** What the Worker asks of a read. */
export type GetOptions = WorkerGetOptions;

/** The Worker's PHOTOS binding, as the preview gives it: reads only. */
export type ReadOnlyBucket = WorkerBucket;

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

/** Whether a KV read asks for its value parsed. */
const asJson = (options: unknown): boolean =>
  options === "json" ||
  (typeof options === "object" &&
    options !== null &&
    (options as { type?: unknown }).type === "json");

/**
 * The Worker's LINKS binding, kept in memory for one launch: the preview's shares. It answers
 * each call the Worker makes as KV does: a value read as "json" comes parsed, and
 * getWithMetadata gives both.
 */
export const memoryKv = (): WorkerKv & { delete(key: string): Promise<void> } => {
  const all = new Map<string, Entry>();
  const valueOf = (key: string, options: unknown): unknown => {
    const value = all.get(key)?.value;
    if (value === undefined) return null;
    return asJson(options) ? (JSON.parse(value) as unknown) : value;
  };
  const get = (key: string, options?: unknown): Promise<unknown> =>
    Promise.resolve(valueOf(key, options));
  return {
    get: get as WorkerKv["get"],
    getWithMetadata: (key, type) =>
      Promise.resolve({ value: valueOf(key, type), metadata: all.get(key)?.metadata ?? null }),
    put: (key, value, options = {}) => {
      all.set(
        key,
        options.metadata === undefined ? { value } : { value, metadata: options.metadata },
      );
      return Promise.resolve();
    },
    delete: (key) => {
      all.delete(key);
      return Promise.resolve();
    },
    list: (options = {}) =>
      Promise.resolve({
        keys: [...all]
          .filter(([name]) => name.startsWith(options.prefix ?? ""))
          .toSorted(([a], [b]) => a.localeCompare(b))
          .map(([name, e]): WorkerKvKey =>
            e.metadata === undefined ? { name } : { name, metadata: e.metadata },
          ),
        list_complete: true,
      }),
  };
};

/** A rate limit that always lets the request through: the preview has one person. */
const NO_LIMIT = { limit: () => Promise.resolve({ success: true }) } as const;

/** The client Worker's module, as the preview runs it. */
export interface Worker {
  readonly fetch: (request: Request, env: WorkerEnv) => Response | Promise<Response>;
}

/**
 * Loads the client Worker's code, with the share page's HTML rewriter it finds in the Workers
 * runtime put in place first.
 */
export const loadWorker = async (): Promise<Worker> => {
  installRewriter();
  return (await import("@markurtz/api")).default;
};

/** One launch's preview: its Worker, its secret, and the way to make a preview link. */
export interface Preview {
  /** Answers one of the Worker's requests. */
  readonly answer: (request: Request) => Promise<Response>;
  /**
   * A preview link to a gallery: the client page's address, with the token after the #. With `as`,
   * it allows only what one client link allows, so the page shows what that link's client sees;
   * else everything.
   */
  readonly link: (gallery: string, as?: Rights, job?: Job) => Promise<string>;
}

/** What a client link allows its client, for a preview seen as that link. */
export interface Rights {
  readonly download: boolean;
  readonly shareOne: boolean;
  readonly shareSets: boolean;
}

/** Everything: the gallery as Mark sees it. */
const ALL: Rights = { download: true, shareOne: true, shareSets: true };

/** What a preview needs. */
export interface PreviewOptions {
  /** The client storage in use now (it follows Production or Dev), reading only. */
  readonly storage: () => Reading;
  /** The site's own dev server, for the share page's shell. */
  readonly site: (path: string) => Promise<Response>;
  /**
   * Makes a gallery not sent yet into a draft from its folder, as its first Send would send it,
   * and gives the draft's storage to read; none for a gallery with nothing to show.
   */
  readonly draft?: (gallery: string, job: Job) => Promise<Reading | undefined>;
  readonly worker?: () => Promise<Worker>;
  /** The secret, for tests; else a new one for this launch, in memory only. */
  readonly secret?: string;
  readonly now?: () => number;
}

/** Thrown for a gallery with nothing to show: none sent, and no photos in its folder to draft. */
export class NotSent extends Error {}

/** The galleries' folder of a key, such as `lee` for `galleries/lee/gallery.json`. */
const galleryOfKey = (key: string): string | undefined => /^galleries\/([^/]+)\//.exec(key)?.[1];

/** The client storage, with each drafted gallery's files read from its draft instead. */
const withDrafts = (storage: Reading, drafts: ReadonlyMap<string, Reading>): Reading => ({
  name: storage.name,
  bytes: (key) => (drafts.get(galleryOfKey(key) ?? "") ?? storage).bytes(key),
});

/** Makes one launch's preview. */
export const previewOf = (options: PreviewOptions): Preview => {
  const secret = options.secret ?? randomBytes(32).toString("base64url");
  const now = options.now ?? Date.now;
  const kv = memoryKv();
  const drafts = new Map<string, Reading>();
  let worker: Promise<Worker> | undefined;
  const env = (): WorkerEnv => ({
    PHOTOS: bucketOf(withDrafts(options.storage(), drafts)),
    LINKS: kv,
    SIGNING_SECRET: secret,
    SITE: { fetch: (url) => options.site(new URL(url).pathname) },
    LIMITER: NO_LIMIT,
    LINK_LIMITER: NO_LIMIT,
  });
  return {
    answer: async (request) => {
      worker ??= (options.worker ?? loadWorker)();
      return (await worker).fetch(request, env());
    },
    link: async (gallery, as = ALL, job = {}) => {
      // Sent, the gallery shows as its clients see it; not yet, as its first Send would send it.
      drafts.delete(gallery);
      if (!(await options.storage().bytes(keys.gallery(gallery)))) {
        const draft = await options.draft?.(gallery, job);
        if (!(await draft?.bytes(keys.gallery(gallery))))
          throw new NotSent(`${gallery} has no photos to show yet: tick some in its folder`);
        drafts.set(gallery, draft as Reading);
      }
      const token = await signToken(
        {
          id: newLinkId(),
          gallery,
          kind: "client",
          download: as.download,
          shareOne: as.shareOne,
          shareSets: as.shareSets,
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
