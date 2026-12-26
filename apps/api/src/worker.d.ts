// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The client Worker as code outside the Workers runtime sees it: one fetch handler, and the parts
 * of each binding it calls. The Site manager runs it in the dev site to show a client gallery as a
 * client sees it, with bindings of its own; they are checked against these, so a binding that
 * lacks a call the Worker makes fails to compile there. The Workers types (R2Bucket, KVNamespace)
 * stay out of the tool's.
 *
 * @module
 */

/** A file as the Worker reads one from R2: what it is, and, unless a condition held, its body. */
export interface WorkerObject {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
  readonly httpEtag: string;
  /** What it was stored as: a download of an original is sent as its own content type. */
  readonly httpMetadata?: { readonly contentType?: string };
  readonly uploaded: Date;
  readonly body?: ReadableStream<Uint8Array>;
  readonly json?: () => Promise<unknown>;
  readonly text?: () => Promise<string>;
  readonly arrayBuffer?: () => Promise<ArrayBuffer>;
}

/**
 * What the Worker asks of a read: a part of the file, and a condition on its etag. A read whose
 * condition fails (the etag is the one not wanted, or no longer the one wanted) answers with no
 * body.
 */
export interface WorkerGetOptions {
  readonly range?: { readonly offset?: number; readonly length?: number; readonly suffix?: number };
  readonly onlyIf?: { readonly etagDoesNotMatch?: string; readonly etagMatches?: string };
}

/** PHOTOS: the Worker only reads it. */
export interface WorkerBucket {
  head(key: string): Promise<WorkerObject | null>;
  get(key: string, options?: WorkerGetOptions): Promise<WorkerObject | null>;
}

/** One key of a listing, with the metadata it was put with. */
export interface WorkerKvKey {
  readonly name: string;
  readonly metadata?: unknown;
}

/** LINKS: the revoked list and the share records, as KV answers each call the Worker makes. */
export interface WorkerKv {
  get(key: string, options?: { readonly cacheTtl?: number }): Promise<string | null>;
  get(
    key: string,
    options: "json" | { readonly type: "json"; readonly cacheTtl?: number },
  ): Promise<unknown>;
  getWithMetadata(key: string, type: "json"): Promise<{ value: unknown; metadata: unknown }>;
  put(
    key: string,
    value: string,
    options?: { readonly metadata?: unknown; readonly expirationTtl?: number },
  ): Promise<void>;
  list(options?: { readonly prefix?: string; readonly cursor?: string }): Promise<{
    readonly keys: readonly WorkerKvKey[];
    readonly list_complete: boolean;
    readonly cursor?: string;
  }>;
}

/** LIMITER and LINK_LIMITER. */
export interface WorkerLimit {
  limit(options: { readonly key: string }): Promise<{ readonly success: boolean }>;
}

/** The bindings the Worker is handed. */
export interface WorkerEnv {
  readonly PHOTOS: WorkerBucket;
  readonly LINKS: WorkerKv;
  readonly SIGNING_SECRET: string;
  /** The site, for the share page's shell. */
  readonly SITE: { fetch(url: URL | string): Promise<Response> };
  readonly LIMITER: WorkerLimit;
  readonly LINK_LIMITER: WorkerLimit;
}

/** What the Workers runtime adds to a request: work it lets finish after the answer is sent. */
export interface WorkerRuntime {
  waitUntil(work: Promise<unknown>): void;
}

/**
 * The Worker: answers one request with the bindings it is given. Without a runtime, it finishes
 * all its work before it answers.
 */
declare const worker: {
  readonly fetch: (
    request: Request,
    env: WorkerEnv,
    runtime?: WorkerRuntime,
  ) => Response | Promise<Response>;
};

export default worker;
