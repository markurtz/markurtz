// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * In-memory stand-ins for the Worker's bindings, holding only what the Worker calls: an R2 bucket
 * that reads byte ranges, answers a condition on a file's etag and describes files, a KV
 * namespace that reads, writes and lists with metadata, a rate limiter that counts, and the
 * site's share page. A sample gallery of six photos in two parts and two deliveries, and helpers
 * to mint links and call the app.
 */

import { createHash } from "node:crypto";
import app, { type Env } from "../../src/index.ts";
import { keys, type Gallery } from "@markurtz/media-contract/gallery";
import {
  importSecret,
  newLinkId,
  signToken,
  toBase64Url,
  type Claims,
} from "@markurtz/media-contract/token";

export const SECRET = "test-secret-test-secret-test-secret-0123";

/**
 * What R2 says of a stored file without its body: its size in bytes, an etag that follows its
 * content, and the content type it was stored with, if any.
 */
const aboutOf = (
  files: Record<string, string>,
  types: Record<string, string>,
  key: string,
):
  | { size: number; etag: string; httpEtag: string; httpMetadata: { contentType?: string } }
  | undefined => {
  const text = files[key];
  if (text === undefined) return undefined;
  const etag = createHash("md5").update(text).digest("hex");
  const httpMetadata = types[key] === undefined ? {} : { contentType: types[key] };
  return { size: new TextEncoder().encode(text).length, etag, httpEtag: `"${etag}"`, httpMetadata };
};

/**
 * @param types The content type each key was stored with; a key with none was stored with none.
 */
export const fakeBucket = (
  files: Record<string, string>,
  types: Record<string, string> = {},
): R2Bucket =>
  ({
    async get(
      key: string,
      options?: {
        range?: { offset: number; length: number };
        onlyIf?: { etagDoesNotMatch?: string; etagMatches?: string };
      },
    ) {
      const about = aboutOf(files, types, key);
      if (!about) return null;
      // A request whose copy is still this one, or is no longer the one it asked for, gets the
      // file's details and no body, as R2 does.
      const { etagDoesNotMatch, etagMatches } = options?.onlyIf ?? {};
      if (
        etagDoesNotMatch === about.etag ||
        (etagMatches !== undefined && etagMatches !== about.etag)
      )
        return about;
      const text = files[key] as string;
      const bytes = new TextEncoder().encode(text);
      const range = options?.range;
      const part = range ? bytes.slice(range.offset, range.offset + range.length) : bytes;
      return {
        ...about,
        body: new Response(part).body,
        ...(range === undefined ? {} : { range }),
        json: async () => JSON.parse(text),
        text: async () => text,
      };
    },
    async head(key: string) {
      return aboutOf(files, types, key) ?? null;
    },
  }) as unknown as R2Bucket;

/** Keys in one page of the fake namespace's listing: small, so a test can reach the second. */
const KV_PAGE = 20;

/** A limiter that refuses a key after `limit` calls; it never forgets. */
export const fakeLimiter = (limit = Number.POSITIVE_INFINITY): RateLimit => {
  const seen = new Map<string, number>();
  return {
    async limit({ key }) {
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return { success: n <= limit };
    },
  };
};

/** The site's empty share page, cut down to what the Worker rewrites. */
export const SHELL =
  '<html><head><title>Photos</title><meta property="og:title" content="Site"><meta name="twitter:card" content="summary"><link rel="stylesheet" href="/_astro/a.css"></head><body><a href="../studio/">S</a><p>="../</p></body></html>';

/** The site's Worker: the same page for every address. */
export const fakeSite = (status = 200): Fetcher =>
  ({
    fetch: async () =>
      new Response(SHELL, {
        status,
        headers: { "content-type": "text/html; charset=utf-8", etag: '"site"' },
      }),
  }) as unknown as Fetcher;

export const fakeKv = (): KVNamespace & {
  data: Map<string, { value: string; metadata?: unknown; expirationTtl?: number }>;
} => {
  const data = new Map<string, { value: string; metadata?: unknown; expirationTtl?: number }>();
  return {
    data,
    async get(key: string, options?: { type?: string }) {
      const hit = data.get(key);
      if (!hit) return null;
      return options?.type === "json" ? JSON.parse(hit.value) : hit.value;
    },
    async put(
      key: string,
      value: string,
      options?: { metadata?: unknown; expirationTtl?: number },
    ) {
      data.set(key, {
        value,
        metadata: options?.metadata,
        ...(options?.expirationTtl === undefined ? {} : { expirationTtl: options.expirationTtl }),
      });
    },
    async getWithMetadata(key: string) {
      const hit = data.get(key);
      return { value: hit ? JSON.parse(hit.value) : null, metadata: hit?.metadata ?? null };
    },
    async list({ prefix = "", cursor = "0" }: { prefix?: string; cursor?: string } = {}) {
      const names = [...data.keys()].filter((k) => k.startsWith(prefix)).toSorted();
      const end = Number(cursor) + KV_PAGE;
      return {
        keys: names
          .slice(Number(cursor), end)
          .map((name) => ({ name, metadata: data.get(name)?.metadata })),
        ...(end < names.length
          ? { list_complete: false, cursor: String(end) }
          : { list_complete: true }),
      };
    },
  } as unknown as KVNamespace & { data: Map<string, { value: string; metadata?: unknown }> };
};

export const GALLERY: Gallery = {
  id: "sample",
  title: "Alex and Sam",
  place: "Lakeside",
  date: "2026-06-14",
  cover: "p1",
  parts: [
    { id: "ceremony", title: "Ceremony" },
    { id: "reception", title: "Reception" },
  ],
  deliveries: [
    { id: "1", date: "2026-06-20" },
    { id: "2", date: "2026-06-28" },
  ],
  photos: [
    {
      id: "p1",
      taken: "2026-06-14T15:00:00",
      w: 6000,
      h: 4000,
      part: "ceremony",
      delivery: "1",
      file: "DSC_0001.jpg",
      who: ["Family"],
      where: "Garden",
    },
    {
      id: "p2",
      taken: "2026-06-14T15:05:00",
      w: 6000,
      h: 4000,
      part: "ceremony",
      delivery: "1",
      file: "DSC_0002.jpg",
      hdr: true,
    },
    {
      id: "p3",
      taken: "2026-06-14T15:10:00",
      w: 4000,
      h: 6000,
      part: "ceremony",
      delivery: "2",
      file: "DSC_0003.jpg",
      print: { file: "DSC_0003.tif", bytes: 9 },
    },
    {
      id: "p4",
      taken: "2026-06-14T19:00:00",
      w: 6000,
      h: 4000,
      part: "reception",
      delivery: "1",
      file: "DSC_0004.jpg",
    },
    {
      id: "p5",
      taken: "2026-06-14T19:30:00",
      w: 6000,
      h: 4000,
      part: "reception",
      delivery: "2",
      file: "DSC_0005.jpg",
    },
    {
      id: "p6",
      taken: "2026-06-14T20:00:00",
      w: 6000,
      h: 4000,
      part: "reception",
      delivery: "2",
      file: "DSC_0006.jpg",
    },
  ],
};

export const sampleFiles = (): Record<string, string> => {
  const files: Record<string, string> = {
    [keys.gallery("sample")]: JSON.stringify(GALLERY),
    [keys.zip("sample", "screen")]: "zip",
    [keys.zip("sample", "share")]: "share zip",
  };
  for (const p of GALLERY.photos) {
    files[keys.size("sample", "thumb", p.id)] = `thumb ${p.id}`;
    files[keys.size("sample", "web", p.id)] = `web ${p.id}`;
    files[keys.size("sample", "crop", p.id)] = `crop ${p.id}`;
    files[keys.original("sample", p.id)] = `original ${p.id}`;
    if (p.hdr) {
      files[keys.hdr("sample", p.id)] = `hdr ${p.id}`;
      files[keys.hdrThumb("sample", p.id)] = `hdr thumb ${p.id}`;
    }
    // p1 is from a gallery sent before photos had downloads: it has its original only.
    if (p.id !== "p1" && !p.film) {
      files[keys.share("sample", p.id)] = `share ${p.id}`;
      files[keys.screen("sample", p.id)] = `screen ${p.id}`;
    }
    if (p.print) files[keys.print("sample", p.id)] = `print ${p.id}`;
  }
  return files;
};

export const makeEnv = (
  files: Record<string, string> = sampleFiles(),
  types: Record<string, string> = {},
): Env & { LINKS: ReturnType<typeof fakeKv> } => ({
  SITE: fakeSite(),
  LIMITER: fakeLimiter(),
  LINK_LIMITER: fakeLimiter(),
  PHOTOS: fakeBucket(files, types),
  LINKS: fakeKv(),
  SIGNING_SECRET: SECRET,
});

/**
 * Puts a link on the revoked list, as the Site manager does it: the Worker only reads the list,
 * under the key it is written with here.
 */
export const revoke = (kv: KVNamespace, id: string): Promise<void> => kv.put(`revoked:${id}`, "1");

/** A client link to the sample gallery, as the gallery tool mints it. */
export const clientLink = async (
  download: boolean,
  extra: Partial<Claims> = {},
): Promise<{ id: string; token: string }> => {
  const id = newLinkId();
  const token = await signToken(
    { id, gallery: "sample", kind: "client", download, shareOne: true, shareSets: true, ...extra },
    await importSecret(SECRET),
  );
  return { id, token };
};

/** A client link to the sample gallery as links were sent before they said what they share. */
export const sentBefore = async (download: boolean): Promise<{ id: string; token: string }> => {
  const id = newLinkId();
  const body = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ v: 1, i: id, g: "sample", k: "c", d: download ? 1 : 0 }),
    ),
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    await importSecret(SECRET),
    new TextEncoder().encode(body),
  );
  return { id, token: `${body}.${toBase64Url(new Uint8Array(sig))}` };
};

export const ORIGIN = "https://markurtz.com";

/** Calls the app the way the browser would. */
export const call = (
  env: Env,
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<Response> => {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  return Promise.resolve(app.request(`${ORIGIN}${path}`, { ...init, headers }, env));
};

/** Makes a share from a client link; gives its token. */
export const makeShare = async (
  env: Env,
  client: { id: string; token: string },
  body: { photos?: string[] | null; download?: boolean },
): Promise<{ id: string; token: string; download: boolean }> => {
  const res = await call(env, `/clients/api/t/${client.id}/shares`, {
    method: "POST",
    token: client.token,
    body: JSON.stringify(body),
  });
  if (res.status !== 201) throw new Error(`share: ${res.status}`);
  const made = (await res.json()) as { id: string; url: string; download: boolean };
  return { id: made.id, token: made.url.slice("/s/".length), download: made.download };
};

/** The one refusal every bad request gets. */
export const REFUSAL = { status: 403, body: { error: "This link no longer works." } };

/** An answer as its status and JSON body, to hold against the one refusal. */
export const refusal = async (
  res: Response | Promise<Response>,
): Promise<{ status: number; body: unknown }> => {
  const r = await res;
  return { status: r.status, body: await r.json() };
};

/** The arguments of a call for one size of a photo, with a token when one is given. */
export const photo = (id: string, p: string, size: string, token?: string) =>
  [`/clients/api/t/${id}/photo/${p}/${size}`, token === undefined ? {} : { token }] as const;
