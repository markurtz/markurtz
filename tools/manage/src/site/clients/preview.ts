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
import { createReadStream, mkdtempSync, rmSync } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { typeOf } from "../media.ts";
import { installRewriter } from "./rewriter.ts";

/** How long a preview link lasts, in seconds: a day, and never past the tool's own run. */
const PREVIEW_SECONDS = 86_400;

/** The reading half of the client storage: the only part the preview's Worker is handed. */
export type Reading = Pick<Storage, "name" | "bytes" | "save">;

/** Takes the reading half of a storage, so nothing given the preview can write. */
export const readingOf = (storage: Storage): Reading => ({
  name: storage.name,
  bytes: (key) => storage.bytes(key),
  save: (key, path) => storage.save(key, path),
});

/** A file as the Worker reads one from R2. */
export type BucketObject = WorkerObject;

/** What the Worker asks of a read. */
export type GetOptions = WorkerGetOptions;

/** The Worker's PHOTOS binding, as the preview gives it: reads only. */
export type ReadOnlyBucket = WorkerBucket;

/** How long a file read for the Worker is kept on disk, in ms: a page asks for the same one often. */
export const KEPT_MS = 30_000;

/** Where the preview keeps the files it reads, for this run only. */
let kept: string | undefined;
const keptDir = (): string => {
  if (kept !== undefined) return kept;
  const made = mkdtempSync(join(tmpdir(), "manage-preview-files-"));
  /* v8 ignore next -- runs as the tool stops */
  process.once("exit", () => rmSync(made, { recursive: true, force: true }));
  kept = made;
  return made;
};

/** A file kept on disk: where, how long it is, and its bytes' MD5. */
interface KeptFile {
  readonly path: string;
  readonly size: number;
  readonly etag: string;
}

/** The first and one-past-last byte a range asks for, of a file this long. */
const spanOf = (size: number, range: GetOptions["range"]): { start: number; end: number } => {
  if (!range) return { start: 0, end: size };
  if (range.suffix !== undefined) return { start: Math.max(0, size - range.suffix), end: size };
  const start = Math.min(range.offset ?? 0, size);
  return { start, end: range.length === undefined ? size : Math.min(size, start + range.length) };
};

/** A part of a file on disk, read into memory: only for what is asked for as text or bytes. */
const partOf = async (path: string, start: number, end: number): Promise<Uint8Array> => {
  const part = new Uint8Array(end - start);
  const file = await open(path, "r");
  try {
    await file.read(part, 0, part.length, start);
  } finally {
    await file.close();
  }
  return part;
};

/** A part of a file on disk as a stream, opened when it is first read and never held whole. */
const bodyOf = (path: string, start: number, end: number): ReadableStream<Uint8Array> => {
  let chunks: AsyncIterator<Buffer> | undefined;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (end <= start) return controller.close();
        chunks ??= createReadStream(path, { start, end: end - 1 })[Symbol.asyncIterator]();
        const next = await chunks.next();
        if (next.done) controller.close();
        else controller.enqueue(new Uint8Array(next.value));
      },
      async cancel() {
        await chunks?.return?.();
      },
    },
    { highWaterMark: 0 },
  );
};

/** The Worker's bucket over the client storage, with a way to drop what it keeps on disk. */
export interface PreviewBucket extends ReadOnlyBucket {
  /** Forgets every file kept, so the next read asks the storage again. */
  readonly forget: () => void;
}

/**
 * The client storage as the Worker's bucket, for reading only. A file asked for is saved to disk
 * once and kept a short while: its size, a part of it and its etag are read from there, so a long
 * film is never held in memory. Each file's etag is its bytes' MD5, as R2's is for a file sent in
 * one piece, and its type is told from its name.
 */
export const bucketOf = (
  storage: Pick<Reading, "save">,
  now: () => Date = () => new Date(),
  later: (remove: () => void) => void = (remove) => void setTimeout(remove, KEPT_MS).unref(),
): PreviewBucket => {
  const files = new Map<string, { at: number; file: Promise<KeptFile | undefined> }>();
  let made = 0;
  // A file let go leaves the disk a while later, not at once: an answer made from it a moment
  // ago may not have read its body yet. The whole folder goes when the tool stops.
  const drop = (file: Promise<KeptFile | undefined>): void => {
    void file.then(
      (f) => f && later(() => void rm(f.path, { force: true })),
      () => undefined,
    );
  };
  const save = async (key: string): Promise<KeptFile | undefined> => {
    const path = join(keptDir(), `${process.pid}-${randomBytes(6).toString("hex")}-${(made += 1)}`);
    if (!(await storage.save(key, path))) return undefined;
    const hash = createHash("md5");
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return { path, size: (await stat(path)).size, etag: hash.digest("hex") };
  };
  const fileOf = (key: string): Promise<KeptFile | undefined> => {
    const at = now().getTime();
    for (const [k, was] of files) {
      if (at - was.at < KEPT_MS) continue;
      files.delete(k);
      drop(was.file);
    }
    const hit = files.get(key);
    if (hit) return hit.file;
    const entry = { at, file: save(key) };
    files.set(key, entry);
    // A file that isn't there, or a read that failed, is asked for again the next time.
    const none = (): void => {
      if (files.get(key) === entry) files.delete(key);
    };
    entry.file.then((f) => (f ? undefined : none()), none);
    return entry.file;
  };
  const about = (key: string, file: KeptFile): BucketObject => ({
    key,
    size: file.size,
    etag: file.etag,
    httpEtag: `"${file.etag}"`,
    uploaded: now(),
    httpMetadata: { contentType: typeOf(key) },
  });
  return {
    async head(key) {
      const file = await fileOf(key);
      return file ? about(key, file) : null;
    },
    async get(key, options = {}) {
      const file = await fileOf(key);
      if (!file) return null;
      const head = about(key, file);
      if (options.onlyIf?.etagDoesNotMatch === file.etag) return head;
      const { start, end } = spanOf(file.size, options.range);
      const bytes = (): Promise<Uint8Array> => partOf(file.path, start, end);
      const text = async (): Promise<string> => new TextDecoder().decode(await bytes());
      return {
        ...head,
        body: bodyOf(file.path, start, end),
        text,
        json: async () => JSON.parse(await text()) as unknown,
        arrayBuffer: async () => (await bytes()).buffer as ArrayBuffer,
      };
    },
    forget() {
      for (const was of files.values()) drop(was.file);
      files.clear();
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
  /**
   * Forgets what it read of the galleries, after a Send or a sync changed them: a link already
   * open shows the gallery as it is now at its next request.
   */
  readonly forget: () => void;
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
const withDrafts = (
  storage: () => Reading,
  drafts: ReadonlyMap<string, Reading>,
): Pick<Reading, "save"> => ({
  save: (key, path) => (drafts.get(galleryOfKey(key) ?? "") ?? storage()).save(key, path),
});

/** Makes one launch's preview. */
export const previewOf = (options: PreviewOptions): Preview => {
  const secret = options.secret ?? randomBytes(32).toString("base64url");
  const now = options.now ?? Date.now;
  const kv = memoryKv();
  const drafts = new Map<string, Reading>();
  let worker: Promise<Worker> | undefined;
  // One bucket for each link made, over whichever storage is in use at each read: the Worker
  // keeps what it read of a gallery by its bucket, so a page's many requests share one read.
  let photos = bucketOf(withDrafts(options.storage, drafts));
  // A new bucket each time: the Worker reads a gallery again for a bucket it hasn't seen.
  const forget = (): void => {
    photos.forget();
    photos = bucketOf(withDrafts(options.storage, drafts));
  };
  const env = (): WorkerEnv => ({
    PHOTOS: photos,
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
    forget,
    link: async (gallery, as = ALL, job = {}) => {
      // Sent, the gallery shows as its clients see it; not yet, as its first Send would send it.
      drafts.delete(gallery);
      // A link asked for again shows the gallery as it is now, not as it was read a moment ago.
      forget();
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
