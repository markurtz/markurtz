// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery on the dev site: the client Worker's own code over a read-only view of the
// client storage, its links signed for this launch alone, and nothing written anywhere.
import { createHash } from "node:crypto";
import { keys, type Gallery } from "@markurtz/media-contract/gallery";
import { importSecret, newLinkId, signToken } from "@markurtz/media-contract/token";
import { tempDir } from "@markurtz/testing/fs";
import worker, { type WorkerEnv } from "@markurtz/api";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  isWorkers,
  NotSent,
  type Preview,
  previewOf,
  readingOf,
} from "../../../../src/site/clients/preview.ts";
import { localStorage, type Storage } from "../../../../src/storage.ts";

const GALLERY: Gallery = {
  id: "alex-sam",
  title: "Alex and Sam",
  date: "2026-06-14",
  cover: "p1",
  parts: [{ id: "a", title: "Getting ready" }],
  deliveries: [{ id: "1", date: "2026-06-20" }],
  photos: [
    {
      id: "p1",
      taken: "2026-06-14T14:01:00",
      w: 3000,
      h: 2000,
      part: "a",
      delivery: "1",
      file: "p1.jpg",
    },
  ],
};

/** A client storage folder holding one sent gallery and its thumbnail. */
const sent = async () => {
  const storage = localStorage(tempDir());
  await storage.put(keys.gallery(GALLERY.id), Buffer.from(JSON.stringify(GALLERY)), "");
  await storage.put(keys.size(GALLERY.id, "thumb", "p1"), Buffer.from("thumb-bytes"), "");
  return storage;
};

/** How long the preview keeps a file it read, in ms. */
const KEPT_MS = 30_000;

// The Worker is its own real code; a test can stand in for one request, to see what it is handed.
vi.mock("@markurtz/api", async (load) => {
  const { default: real } = await load<typeof import("@markurtz/api")>();
  return {
    default: { fetch: vi.fn<typeof real.fetch>((request, env) => real.fetch(request, env)) },
  };
});

afterEach(() => {
  vi.useRealTimers();
});

/** What the preview hands its Worker with the next request. */
const handed = async (p: Preview): Promise<WorkerEnv> => {
  const envs: WorkerEnv[] = [];
  vi.mocked(worker.fetch).mockImplementationOnce(async (_, env) => {
    envs.push(env);
    return new Response("");
  });
  await p.answer(new Request("http://127.0.0.1:5180/clients/api/session"));
  return envs[0] as WorkerEnv;
};

/** A preview over a storage, with a site that answers nothing. */
const over = (storage: Storage): Preview =>
  previewOf({ storage: () => readingOf(storage), site: async () => new Response("") });

describe("the Worker's bucket", { tags: ["smoke"] }, () => {
  test("reads a file whole, in part, or not when its etag is the one asked about", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const { PHOTOS: bucket } = await handed(over(await sent()));
    const key = keys.size(GALLERY.id, "thumb", "p1");
    const whole = await bucket.get(key);
    expect(whole?.size).toBe(11);
    expect(await whole?.text?.()).toBe("thumb-bytes");
    expect(whole?.httpEtag).toBe(`"${whole?.etag}"`);
    expect(whole?.uploaded).toEqual(new Date(0));
    expect(new Uint8Array((await whole?.arrayBuffer?.()) as ArrayBuffer)).toEqual(
      new TextEncoder().encode("thumb-bytes"),
    );
    const part = await bucket.get(key, { range: { offset: 6, length: 5 } });
    expect(await new Response(part?.body).text()).toBe("bytes");
    const rest = await bucket.get(key, { range: { offset: 6 } });
    expect(await rest?.text?.()).toBe("bytes");
    const fromStart = await bucket.get(key, { range: { length: 5 } });
    expect(await fromStart?.text?.()).toBe("thumb");
    const tail = await bucket.get(key, { range: { suffix: 5 } });
    expect(await tail?.text?.()).toBe("bytes");
    const same = await bucket.get(key, { onlyIf: { etagDoesNotMatch: whole?.etag as string } });
    expect(same && "body" in same).toBe(false);
    expect((await bucket.head(key))?.size).toBe(11);
    expect(await bucket.head("galleries/none/gallery.json")).toBeNull();
    expect(await bucket.get("galleries/none/gallery.json")).toBeNull();
    const json = await bucket.get(keys.gallery(GALLERY.id));
    expect(await json?.json?.()).toEqual(GALLERY);
  });

  test("is handed the reading half of the storage only", async () => {
    const storage = await sent();
    const reading = readingOf(storage);
    expect(Object.keys(reading).toSorted()).toEqual(["bytes", "name", "save"]);
    expect(reading.name).toBe(storage.name);
  });

  test("a file is saved to disk once and read from there, never whole into memory", async () => {
    const storage = await sent();
    await storage.put("galleries/lee/films/f1.mp4", Buffer.from("0123456789"), "");
    const whole = vi.spyOn(storage, "bytes");
    const saves = vi.spyOn(storage, "save");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    const p = over(storage);
    let { PHOTOS: bucket } = await handed(p);
    const film = "galleries/lee/films/f1.mp4";
    const head = await bucket.head(film);
    expect(head).toMatchObject({ size: 10, httpMetadata: { contentType: "video/mp4" } });
    const part = await bucket.get(film, { range: { offset: 2, length: 3 } });
    expect(await new Response(part?.body).text()).toBe("234");
    // Past its end there is nothing to read, and a stream let go before it ends is closed.
    const past = await bucket.get(film, { range: { offset: 50 } });
    expect(await new Response(past?.body).text()).toBe("");
    const left = (await bucket.get(film))?.body?.getReader();
    await left?.read();
    await left?.cancel();
    await (await bucket.get(film))?.body?.cancel();
    expect(saves).toHaveBeenCalledTimes(1);
    expect(whole).not.toHaveBeenCalled();
    // The same bytes have the same etag as R2 gives a file sent in one piece: their MD5.
    expect(head?.etag).toBe(createHash("md5").update("0123456789").digest("hex"));
    // Kept a short while only: asked for again later, or once forgotten, the storage is read anew.
    // An answer made from the kept file before it is let go still reads its body after: the
    // file leaves the disk a while later, not at once.
    const unread = await bucket.get(film);
    vi.setSystemTime(Date.now() + KEPT_MS);
    await storage.put(film, Buffer.from("new"), "");
    expect((await bucket.head(film))?.size).toBe(3);
    expect(saves).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
    expect(await new Response(unread?.body).text()).toBe("0123456789");
    const late = await bucket.get(film);
    vi.advanceTimersByTime(KEPT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(await late?.text?.()).toBe("new");
    vi.setSystemTime(Date.now() - KEPT_MS);
    await storage.put(film, Buffer.from("newer"), "");
    expect((await bucket.head(film))?.size).toBe(3);
    p.forget();
    ({ PHOTOS: bucket } = await handed(p));
    expect((await bucket.head(film))?.size).toBe(5);
    // A file that isn't there is asked for again, and one whose read fails says so each time.
    expect(await bucket.head("galleries/lee/none.jpg")).toBeNull();
    await storage.put("galleries/lee/none.jpg", Buffer.from("x"), "");
    expect((await bucket.head("galleries/lee/none.jpg"))?.httpMetadata?.contentType).toBe(
      "image/jpeg",
    );
    saves.mockRejectedValueOnce(new Error("the drive went away"));
    const failing = bucket.head("galleries/lee/gone.jpg");
    // Forgotten while it is still being read, a read that fails leaves nothing to take away.
    p.forget();
    await expect(failing).rejects.toThrow("the drive went away");
    expect(await bucket.head("galleries/lee/gone.jpg")).toBeNull();
  });
});

describe("the preview's KV", { tags: ["smoke"] }, () => {
  test("keeps values with their metadata, and lists by prefix in order", async () => {
    const { LINKS: kv } = await handed(over(localStorage(tempDir())));
    await kv.put("share:b", "2", { metadata: { n: 2 } });
    await kv.put("share:a", "1");
    await kv.put("other", "3");
    expect(await kv.get("share:a")).toBe("1");
    expect(await kv.get("none")).toBeNull();
    expect((await kv.list({ prefix: "share:" })).keys).toEqual([
      { name: "share:a" },
      { name: "share:b", metadata: { n: 2 } },
    ]);
    expect((await kv.list()).keys).toHaveLength(3);
  });

  test("gives a value parsed when it is asked for as JSON, with its metadata", async () => {
    const { LINKS: kv } = await handed(over(localStorage(tempDir())));
    await kv.put("s", JSON.stringify({ photos: ["p1"] }), { metadata: { n: 1 } });
    expect(await kv.get("s")).toBe('{"photos":["p1"]}');
    expect(await kv.get("s", "json")).toEqual({ photos: ["p1"] });
    expect(await kv.get("s", { type: "json", cacheTtl: 60 })).toEqual({ photos: ["p1"] });
    expect(await kv.get("none", "json")).toBeNull();
    expect(await kv.getWithMetadata("s", "json")).toEqual({
      value: { photos: ["p1"] },
      metadata: { n: 1 },
    });
    expect(await kv.getWithMetadata("none", "json")).toEqual({ value: null, metadata: null });
  });
});

/** A site that answers nothing. */
const blank = async (): Promise<Response> => new Response("");

/** A preview over a sent gallery, with the Worker's real code and a stand-in site. */
const preview = async () => {
  const storage = await sent();
  const writes = vi.spyOn(storage, "put");
  const deletes = vi.spyOn(storage, "delete");
  const site = vi.fn<(path: string) => Promise<Response>>(async () =>
    Response.json({}, { status: 404 }),
  );
  const p = previewOf({ storage: () => readingOf(storage), site });
  return { p, writes, deletes, site, storage };
};
const session = (p: ReturnType<typeof previewOf>, token: string): Promise<Response> =>
  p.answer(
    new Request("http://127.0.0.1:5180/clients/api/session", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }),
  );

describe("a gallery shown as a client sees it", { tags: ["sanity"] }, () => {
  test("seen as one client link, the page gets only what that link allows", async () => {
    const { p } = await preview();
    const url = await p.link(GALLERY.id, { download: false, shareOne: true, shareSets: false });
    const res = await session(p, url.slice(url.indexOf("#") + 1));
    const { link } = (await res.json()) as { link: Record<string, unknown> };
    expect(link).toMatchObject({ download: false, shareOne: true, shareSets: false });
    // As Mark sees it: everything.
    const all = await p.link(GALLERY.id);
    const mine = (await (await session(p, all.slice(all.indexOf("#") + 1))).json()) as {
      link: Record<string, unknown>;
    };
    expect(mine.link).toMatchObject({ download: true, shareOne: true, shareSets: true });
  });

  test("a preview link opens the gallery and its photos, and writes nothing", async () => {
    const { p, writes, deletes, site, storage } = await preview();
    const url = await p.link(GALLERY.id);
    expect(url).toMatch(/^\/studio\/clients\/#[\w-]+\.[\w-]+$/);
    const res = await session(p, url.slice(url.indexOf("#") + 1));
    expect(res.status).toBe(200);
    // One link's requests share one read of the gallery; a link made again reads it anew.
    const reads = vi.spyOn(storage, "save");
    await session(p, url.slice(url.indexOf("#") + 1));
    expect(reads).not.toHaveBeenCalled();
    const again = await p.link(GALLERY.id);
    await session(p, again.slice(again.indexOf("#") + 1));
    expect(reads.mock.calls.map(([key]) => key)).toEqual([keys.gallery(GALLERY.id)]);
    // After a Send, the link already open reads the gallery anew too.
    p.forget();
    await session(p, again.slice(again.indexOf("#") + 1));
    expect(reads).toHaveBeenCalledTimes(2);
    reads.mockRestore();
    const body = (await res.json()) as { gallery: Gallery; base: string; link: { id: string } };
    expect(body.gallery.title).toBe("Alex and Sam");
    const cookie = res.headers.get("set-cookie") ?? "";
    // Over plain http to this machine, the link's cookie isn't Secure, so the browser keeps it.
    expect(cookie).not.toMatch(/Secure/i);
    const thumb = await p.answer(
      new Request(`http://127.0.0.1:5180${body.base}photo/p1/thumb`, {
        headers: { cookie: cookie.split(";")[0] as string },
      }),
    );
    expect(thumb.status).toBe(200);
    expect(await thumb.text()).toBe("thumb-bytes");
    // A share made from the preview stays in memory: still nothing written to the storage.
    const share = await p.answer(
      new Request(`http://127.0.0.1:5180${body.base}shares`, {
        method: "POST",
        headers: {
          cookie: cookie.split(";")[0] as string,
          "content-type": "application/json",
        },
        body: JSON.stringify({ photos: ["p1"], download: false }),
      }),
    );
    expect(share.status).toBe(201);
    // Its page asks the dev site for the share page's shell.
    const { url: shared } = (await share.json()) as { url: string };
    const page = await p.answer(new Request(`http://127.0.0.1:5180${shared}`));
    expect(site).toHaveBeenCalledWith("/s/");
    // The stand-in site has no shell to give.
    expect(page.status).toBe(503);
    expect(writes).not.toHaveBeenCalled();
    expect(deletes).not.toHaveBeenCalled();
  });

  test("a link signed with any other secret opens nothing", async () => {
    const { p } = await preview();
    const token = await signToken(
      {
        id: newLinkId(),
        gallery: GALLERY.id,
        kind: "client",
        download: true,
        shareOne: true,
        shareSets: true,
      },
      await importSecret("some-other-secret-long-enough-to-sign-with"),
    );
    expect((await session(p, token)).status).toBe(403);
  });

  test("each launch signs with its own secret, so one launch's link opens nothing in the next", async () => {
    const storage = await sent();
    const first = previewOf({ storage: () => readingOf(storage), site: blank });
    const second = previewOf({ storage: () => readingOf(storage), site: blank });
    const url = await first.link(GALLERY.id);
    const token = url.slice(url.indexOf("#") + 1);
    expect((await session(first, token)).status).toBe(200);
    expect((await session(second, token)).status).toBe(403);
  });

  test("a preview link lasts a day", async () => {
    const storage = await sent();
    const now = Date.UTC(2026, 11, 23);
    vi.useFakeTimers({ toFake: ["Date"], now });
    const p = previewOf({
      storage: () => readingOf(storage),
      site: async () => new Response(""),
    });
    const url = await p.link(GALLERY.id);
    const [body = ""] = url.slice(url.indexOf("#") + 1).split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
    expect(Object.values(claims)).toContain(Math.floor(now / 1000) + 86_400);
  });

  test("a gallery with nothing sent has no preview", async () => {
    const { p } = await preview();
    await expect(p.link("nobody")).rejects.toBeInstanceOf(NotSent);
  });

  test("a gallery not sent yet shows from its draft, which the client storage never sees", async () => {
    const storage = localStorage(tempDir());
    const draftStore = await sent();
    const writes = vi.spyOn(storage, "put");
    const draft = vi.fn<NonNullable<Parameters<typeof previewOf>[0]["draft"]>>(async () =>
      readingOf(draftStore),
    );
    const p = previewOf({ storage: () => readingOf(storage), site: blank, draft });
    const url = await p.link(GALLERY.id, undefined, { by: "test" });
    expect(draft).toHaveBeenCalledWith(GALLERY.id, { by: "test" });
    const res = await session(p, url.slice(url.indexOf("#") + 1));
    expect(((await res.json()) as { gallery: Gallery }).gallery.title).toBe("Alex and Sam");
    expect(writes).not.toHaveBeenCalled();
    // Once sent, it shows as sent: the draft is let go and not made again.
    const real = { ...GALLERY, title: "Alex and Sam, sent" };
    await storage.put(keys.gallery(GALLERY.id), Buffer.from(JSON.stringify(real)), "");
    const again = await p.link(GALLERY.id);
    const shown = await session(p, again.slice(again.indexOf("#") + 1));
    expect(((await shown.json()) as { gallery: Gallery }).gallery.title).toBe("Alex and Sam, sent");
    expect(draft).toHaveBeenCalledTimes(1);
  });

  test("a gallery with nothing to draft has no preview, and says why", async () => {
    const storage = localStorage(tempDir());
    const empty = localStorage(tempDir());
    for (const draft of [async () => undefined, async () => readingOf(empty)]) {
      const p = previewOf({ storage: () => readingOf(storage), site: blank, draft });
      // oxlint-disable-next-line no-await-in-loop -- one draft maker at a time
      await expect(p.link("lee")).rejects.toThrow(
        "lee has no photos to show yet: tick some in its folder",
      );
    }
  });

  test("a share page asks the dev site for the page's shell", async () => {
    const { p, site } = await preview();
    const res = await p.answer(new Request("http://127.0.0.1:5180/s/not-a-link"));
    // Not a live share: the Worker sends it to the link-expired page, without asking the site.
    expect(res.status).toBe(302);
    expect(site).not.toHaveBeenCalled();
  });
});

/** The site's empty share page, as the dev server answers it. */
const SHELL = `<!doctype html><html><head><title>Share</title><meta name="description" content="x"><meta property="og:title" content="x"><meta name="robots" content="index"><link rel="stylesheet" href="../_astro/s.css"></head><body><p>&lt;title&gt; stays text</p><script data-cf-beacon="{}"></script></body></html>`;

/** A gallery of two photos sent, a client link to it, and a share of one photo made from it. */
const shared = async () => {
  const storage = await sent();
  const two: Gallery = {
    ...GALLERY,
    photos: [
      ...GALLERY.photos,
      { ...(GALLERY.photos[0] as Gallery["photos"][number]), id: "p2", file: "p2.jpg" },
    ],
  };
  await storage.put(keys.gallery(GALLERY.id), Buffer.from(JSON.stringify(two)), "");
  const site = vi.fn<(path: string) => Promise<Response>>(
    async () => new Response(SHELL, { headers: { "content-type": "text/html" } }),
  );
  const p = previewOf({ storage: () => readingOf(storage), site });
  const url = await p.link(GALLERY.id);
  const client = url.slice(url.indexOf("#") + 1);
  const opened = (await (await session(p, client)).json()) as { link: { id: string } };
  const api = `http://127.0.0.1:5180/clients/api/t/${opened.link.id}/shares`;
  const auth = { authorization: `Bearer ${client}` };
  const made = await p.answer(
    new Request(api, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ photos: ["p2"] }),
    }),
  );
  expect(made.status).toBe(201);
  const share = (await made.json()) as { id: string; url: string };
  return { p, site, api, auth, share, token: share.url.slice("/s/".length) };
};

describe("shares in the preview, with the Worker's real code", { tags: ["sanity"] }, () => {
  test("a share of some photos shows only those", async () => {
    const { p, token } = await shared();
    const view = (await (await session(p, token)).json()) as {
      link: { whole: boolean };
      gallery: { photos: { id: string }[] };
    };
    expect(view.link.whole).toBe(false);
    expect(view.gallery.photos.map((ph) => ph.id)).toEqual(["p2"]);
  });

  test("its page is the site's share page with the share's own tags", async () => {
    const { p, site, token } = await shared();
    const res = await p.answer(new Request(`http://127.0.0.1:5180/s/${token}`));
    expect(res.status).toBe(200);
    expect(site).toHaveBeenCalledWith("/s/");
    const html = await res.text();
    expect(html).toContain("<title>Alex and Sam · Mark Kurtz</title>");
    expect(html).toContain('<meta property="og:description" content="1 photo from Alex and Sam">');
    expect(html).toContain('<head><meta name="referrer" content="no-referrer">');
    expect(html).toContain('href="/_astro/s.css"');
    expect(html).toContain("<p>&lt;title&gt; stays text</p>");
    for (const gone of [
      "<title>Share",
      'content="index"',
      "data-cf-beacon",
      'og:title" content="x"',
    ])
      expect(html).not.toContain(gone);
  });

  test("a deleted share opens nothing, and deleting it again is no error", async () => {
    const { p, api, auth, share, token } = await shared();
    const del = () =>
      p.answer(new Request(`${api}/${share.id}`, { method: "DELETE", headers: auth }));
    expect((await del()).status).toBe(204);
    expect((await session(p, token)).status).toBe(403);
    const page = await p.answer(new Request(`http://127.0.0.1:5180/s/${token}`));
    expect(page.status).toBe(302);
    expect((await del()).status).toBe(204);
    const listed = (await (await p.answer(new Request(api, { headers: auth }))).json()) as {
      shares: unknown[];
    };
    expect(listed.shares).toEqual([]);
  });
});

describe("the Worker's addresses", { tags: ["smoke"] }, () => {
  test("its API and share pages, not the share page's own shell or anything else", () => {
    expect(isWorkers("/clients/api/session")).toBe(true);
    expect(isWorkers("/s/abc.def")).toBe(true);
    expect(isWorkers("/s/abc.def/preview.jpg")).toBe(true);
    expect(isWorkers("/s/")).toBe(false);
    expect(isWorkers("/studio/clients/")).toBe(false);
    expect(isWorkers(undefined)).toBe(false);
  });
});
