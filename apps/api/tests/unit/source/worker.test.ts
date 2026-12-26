// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Worker as code outside the Workers runtime sees it (src/worker.d.ts) is the Worker: the
// types below fail to compile when the two drift, and the test runs it with bindings that have
// only what that file names.
import { keys } from "@markurtz/media-contract/gallery";
import { describe, expect, test } from "vitest";
import app, { type Env } from "../../../src/index";
import type worker from "../../../src/worker";
import type {
  WorkerBucket,
  WorkerEnv,
  WorkerGetOptions,
  WorkerKv,
  WorkerLimit,
  WorkerObject,
} from "../../../src/worker";
import { clientLink, fakeKv, fakeLimiter, GALLERY, sampleFiles, SECRET } from "../../helpers/fakes";

/** Fails to compile unless every `Narrow` can be used where a `Wide` is asked for. */
type Fits<Narrow extends Wide, Wide> = Narrow;

// Every binding the Workers runtime hands the Worker has the calls the outside view names, so
// that view asks for nothing the real ones lack.
export type RuntimeFits = [
  Fits<R2Object, WorkerObject>,
  Fits<R2ObjectBody, WorkerObject>,
  Fits<Env["PHOTOS"]["head"], WorkerBucket["head"]>,
  // What the Worker asks of a read is something the outside view can say.
  Fits<
    { range: { offset: number; length: number }; onlyIf: { etagMatches: string } },
    WorkerGetOptions
  >,
  Fits<{ onlyIf: { etagDoesNotMatch: string } }, WorkerGetOptions>,
  Fits<Pick<Env["LINKS"], keyof WorkerKv>, WorkerKv>,
  Fits<Env["LIMITER"], WorkerLimit>,
  Fits<Env["SITE"], WorkerEnv["SITE"]>,
  Fits<keyof Env, keyof WorkerEnv>,
  Fits<keyof WorkerEnv, keyof Env>,
];

/** What the bucket below says of every file. */
const about = (key: string, text: string): WorkerObject => ({
  key,
  size: text.length,
  etag: "e",
  httpEtag: '"e"',
  uploaded: new Date(0),
  httpMetadata: { contentType: "image/x-test" },
});

/** The Worker, called as the outside view says it is. */
const run: typeof worker.fetch = (request, bindings) =>
  app.fetch(request, bindings as unknown as Env);

/** A bucket with only what the outside view names: a read, with its conditions, and a description. */
const bucket = (files: Record<string, string>): WorkerBucket => {
  return {
    head: async (key) => (files[key] === undefined ? null : about(key, files[key])),
    get: async (key, options) => {
      const text = files[key];
      if (text === undefined) return null;
      if (options?.onlyIf?.etagDoesNotMatch === "e") return about(key, text);
      return {
        ...about(key, text),
        body: new Response(text).body as ReadableStream<Uint8Array>,
        json: async () => JSON.parse(text) as unknown,
      };
    },
  };
};

describe("the Worker as other code runs it", { tags: ["sanity"] }, () => {
  test("answers with bindings that have only what its type file names", async () => {
    const env: WorkerEnv = {
      PHOTOS: bucket(sampleFiles()),
      LINKS: fakeKv() as unknown as WorkerKv,
      SIGNING_SECRET: SECRET,
      SITE: { fetch: async () => new Response("") },
      LIMITER: fakeLimiter(),
      LINK_LIMITER: fakeLimiter(),
    };
    const link = await clientLink(true);
    const ask = (path: string, headers: Record<string, string> = {}) =>
      run(
        new Request(`https://markurtz.com/clients/api/t/${link.id}/${path}`, {
          headers: { authorization: `Bearer ${link.token}`, ...headers },
        }),
        env,
      );
    const thumb = await ask("photo/p1/thumb");
    expect([thumb.status, await thumb.text()]).toEqual([200, "thumb p1"]);
    expect((await ask("photo/p1/thumb", { "if-none-match": '"e"' })).status).toBe(304);
    // An original is sent as the content type its file was stored with.
    const original = await ask("photo/p1/original");
    expect(original.headers.get("content-type")).toBe("image/x-test");
    expect(await original.text()).toBe(`original ${GALLERY.photos[0]?.id}`);
    expect(keys.original("sample", "p1")).toBe("galleries/sample/original/p1");
  });
});
