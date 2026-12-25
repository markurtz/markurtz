// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every route of the client Worker, called directly in Node with in-memory bindings. Node has the
// same Web Crypto the Worker uses, so links are signed and checked by the real code.
import { keys } from "@markurtz/media-contract/gallery";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import app, { type Env } from "../../src/index";
import { DAY_S, putShare, SHARES_PER_DAY, SHARES_PER_HOUR } from "../../src/links";
import {
  call,
  clientLink,
  fakeLimiter,
  fakeSite,
  GALLERY,
  makeEnv,
  makeShare,
  ORIGIN,
  sampleFiles,
  sentBefore,
  revoke,
} from "../helpers/fakes";
import { useFakeRewriter } from "../helpers/html-rewriter";

/** The one refusal every bad request gets. */
const REFUSAL = { status: 403, body: { error: "This link no longer works." } };
const refusal = async (
  res: Response | Promise<Response>,
): Promise<{ status: number; body: unknown }> => {
  const r = await res;
  return { status: r.status, body: await r.json() };
};

const photo = (id: string, p: string, size: string, token?: string) =>
  [`/clients/api/t/${id}/photo/${p}/${size}`, token === undefined ? {} : { token }] as const;

describe("what a link may share, and when it was last opened", { tags: ["smoke"] }, () => {
  it("shares only what its link allows: a single photo, or a collection", async () => {
    const env = makeEnv();
    const one = await clientLink(false, { shareOne: true, shareSets: false });
    const res = await call(env, "/clients/api/session", { method: "POST", token: one.token });
    expect(((await res.json()) as { link: Record<string, unknown> }).link).toMatchObject({
      shareOne: true,
      shareSets: false,
    });
    expect((await makeShare(env, one, { photos: ["p1"] })).id).toBeTruthy();
    const refused = await Promise.all(
      [["p1", "p2"], null].map((photos) =>
        refusal(
          call(env, `/clients/api/t/${one.id}/shares`, {
            method: "POST",
            token: one.token,
            body: JSON.stringify({ photos }),
          }),
        ),
      ),
    );
    expect(refused).toEqual([REFUSAL, REFUSAL]);
    const sets = await clientLink(false, { shareOne: false, shareSets: true });
    expect((await makeShare(env, sets, { photos: ["p1", "p2"] })).id).toBeTruthy();
    expect((await makeShare(env, sets, { photos: null })).id).toBeTruthy();
    expect(
      await refusal(
        call(env, `/clients/api/t/${sets.id}/shares`, {
          method: "POST",
          token: sets.token,
          body: JSON.stringify({ photos: ["p1"] }),
        }),
      ),
    ).toEqual(REFUSAL);
  });

  it("a view-only link sent before keeps exactly what it could do: shares, never downloads", async () => {
    const env = makeEnv();
    const old = await sentBefore(false);
    const res = await call(env, "/clients/api/session", { method: "POST", token: old.token });
    expect(((await res.json()) as { link: Record<string, unknown> }).link).toMatchObject({
      download: false,
      shareOne: true,
      shareSets: true,
    });
    expect((await makeShare(env, old, { photos: ["p1"] })).id).toBeTruthy();
    expect((await makeShare(env, old, { photos: ["p1", "p2"] })).id).toBeTruthy();
    expect((await makeShare(env, old, { photos: null })).id).toBeTruthy();
    // Its download is refused as it always was; one sent with download still downloads.
    expect((await refusal(call(env, ...photo(old.id, "p1", "original", old.token)))).status).toBe(
      403,
    );
    const full = await sentBefore(true);
    expect((await call(env, ...photo(full.id, "p1", "original", full.token))).status).toBe(200);
  });

  it("a share link shares nothing", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const res = await call(env, "/clients/api/session", { method: "POST", token: share.token });
    expect(((await res.json()) as { link: Record<string, unknown> }).link).toMatchObject({
      shareOne: false,
      shareSets: false,
    });
  });

  it("keeps the day a client link was last opened, one write a day, and never a share's", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const put = vi.spyOn(env.LINKS, "put");
    await call(env, "/clients/api/session", { method: "POST", token: link.token });
    await call(env, "/clients/api/session", { method: "POST", token: link.token });
    const today = new Date().toISOString().slice(0, 10);
    const seen = put.mock.calls.filter(([key]) => key === `seen:${link.id}`);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.[1]).toBe(today);
    expect(seen[0]?.[2]).toEqual({ metadata: { t: today }, expirationTtl: 400 * DAY_S });
    const share = await makeShare(env, link, {});
    put.mockClear();
    await call(env, "/clients/api/session", { method: "POST", token: share.token });
    expect(put.mock.calls.filter(([key]) => String(key).startsWith("seen:"))).toEqual([]);
  });

  it("says a link still works without opening it: no gallery, no cookie, nothing kept", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const share = await makeShare(env, link, {});
    const put = vi.spyOn(env.LINKS, "put");
    const answers = await Promise.all(
      [link.token, share.token].map(async (token) => {
        const res = await call(env, "/clients/api/alive", { token });
        return [res.status, await res.text(), res.headers.get("set-cookie")];
      }),
    );
    expect(answers).toEqual([
      [204, "", null],
      [204, "", null],
    ]);
    expect(put).not.toHaveBeenCalled();
  });

  it("refuses a link that no longer works as opening it would", async () => {
    const env = makeEnv();
    const expired = await clientLink(true, { expires: 1 });
    const revoked = await clientLink(true);
    await revoke(env.LINKS, revoked.id);
    const gone = await clientLink(true, { gallery: "no-such-gallery" });
    const tokens = [undefined, "nonsense", expired.token, revoked.token, gone.token];
    const answers = await Promise.all(
      tokens.map((token) => refusal(call(env, "/clients/api/alive", token ? { token } : {}))),
    );
    expect(answers).toEqual(tokens.map(() => REFUSAL));
  });

  it("answers without waiting for the day to be kept, where the runtime lets work finish after", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    // A store slow to write: the write ends only when the test lets it.
    const slow = Promise.withResolvers<void>();
    const put = vi.spyOn(env.LINKS, "put").mockImplementationOnce(() => slow.promise);
    const left: Promise<unknown>[] = [];
    const runtime = {
      waitUntil: (work: Promise<unknown>) => void left.push(work),
      passThroughOnException: () => undefined,
      props: {},
    } as unknown as ExecutionContext;
    const res = await app.request(
      `${ORIGIN}/clients/api/session`,
      { method: "POST", headers: { authorization: `Bearer ${link.token}` } },
      env,
      runtime,
    );
    expect(res.status).toBe(200);
    // The note is under way and handed to the runtime, not waited for.
    expect(put).toHaveBeenCalledOnce();
    expect(left).toHaveLength(1);
    slow.resolve();
    await Promise.all(left);
    // A failed note handed over never surfaces as an unhandled failure.
    put.mockRejectedValueOnce(new Error("KV is down"));
    vi.useFakeTimers({ now: Date.now() + 24 * 3_600_000, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await app.request(
      `${ORIGIN}/clients/api/session`,
      { method: "POST", headers: { authorization: `Bearer ${link.token}` } },
      env,
      runtime,
    );
    await expect(Promise.all(left)).resolves.toBeDefined();
  });

  it("opens even when the day can't be kept", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    vi.spyOn(env.LINKS, "put").mockRejectedValueOnce(new Error("KV is down"));
    const res = await call(env, "/clients/api/session", { method: "POST", token: link.token });
    expect(res.status).toBe(200);
  });
});

describe("session", { tags: ["smoke"] }, () => {
  it("gives the gallery and a cookie scoped to the link", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const res = await call(env, "/clients/api/session", { method: "POST", token: link.token });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      link: { download: boolean; whole: boolean; kind: string };
      gallery: { photos: unknown[] };
    };
    expect(body.link).toEqual({
      id: link.id,
      kind: "client",
      download: true,
      shareOne: true,
      shareSets: true,
      whole: true,
    });
    expect(body.gallery.photos).toHaveLength(6);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`l_${link.id}=`);
    expect(cookie).toContain(`Path=/clients/api/t/${link.id}/`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/; Secure/);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("marks the cookie Secure everywhere but plain http to this machine, which WebKit refuses", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const cookie = async (origin: string): Promise<string> => {
      const res = await app.request(
        `${origin}/clients/api/session`,
        { method: "POST", headers: { authorization: `Bearer ${link.token}` } },
        env,
      );
      return res.headers.get("set-cookie") ?? "";
    };
    expect(await cookie("https://markurtz.com")).toMatch(/; Secure/);
    expect(await cookie("http://markurtz.com")).toMatch(/; Secure/);
    expect(await cookie("https://localhost:8787")).toMatch(/; Secure/);
    const local = await Promise.all(
      ["http://127.0.0.1:8787", "http://localhost:8787", "http://[::1]:8787"].map(cookie),
    );
    for (const set of local) {
      expect(set).toContain(`l_${link.id}=`);
      expect(set).not.toMatch(/Secure/);
    }
  });

  it("answers every bad token the same way", async () => {
    const env = makeEnv();
    const good = await clientLink(true);
    const expired = await clientLink(true, { expires: 1 });
    const revoked = await clientLink(true);
    await revoke(env.LINKS, revoked.id);
    const tokens = [undefined, "nonsense", `${good.token}x`, expired.token, revoked.token];
    const answers = await Promise.all(
      tokens.map((token) =>
        refusal(call(env, "/clients/api/session", { method: "POST", ...(token ? { token } : {}) })),
      ),
    );
    expect(answers).toEqual(tokens.map(() => REFUSAL));
  });
});

const withPage = (page: unknown): Record<string, string> => ({
  ...sampleFiles(),
  [keys.gallery("sample")]: JSON.stringify({
    ...GALLERY,
    page,
    places: { Garden: { pin: [42.36, -71.06], country: "United States" } },
  }),
});

const pageOf = async (env: Env, token: string): Promise<Record<string, unknown>> => {
  const res = await call(env, "/clients/api/session", { method: "POST", token });
  return ((await res.json()) as { gallery: Record<string, unknown> }).gallery;
};

describe("the gallery's page", { tags: ["sanity"] }, () => {
  const PAGE = {
    top: { layout: "side", covers: ["p4", "p1"] },
    intro: "Welcome!",
    sections: [{ id: "toasts", title: "Toasts", rule: { items: ["p5", "p6"] } }],
    blocks: [
      { id: "hello", type: "note", text: "First look", at: { before: "p1" } },
      { id: "cheers", type: "text", text: "Cheers", at: { start: "toasts" } },
    ],
  };

  it("comes whole with a client link, with the town pins", async () => {
    const env = makeEnv(withPage(PAGE));
    const g = await pageOf(env, (await clientLink(true)).token);
    expect(g["page"]).toMatchObject({ intro: "Welcome!", top: PAGE.top, flow: "time" });
    expect(g["places"]).toEqual({ Garden: { pin: [42.36, -71.06], country: "United States" } });
  });

  it("says nothing about the photos a share leaves out, and has no welcome note", async () => {
    const env = makeEnv(withPage(PAGE));
    const share = await makeShare(env, await clientLink(true), { photos: ["p1", "p4"] });
    const g = await pageOf(env, share.token);
    expect(g["page"]).toEqual({
      top: { layout: "side", covers: ["p4", "p1"] },
      flow: "time",
      sections: [],
      blocks: [{ id: "hello", type: "note", text: "First look", at: { before: "p1" } }],
    });
    expect(g["places"]).toEqual({ Garden: { pin: [42.36, -71.06], country: "United States" } });
    const later = await makeShare(env, await clientLink(true), { photos: ["p4"] });
    expect(await pageOf(env, later.token)).toMatchObject({ places: {} });
  });

  it("is left out when it fails its checks, and the problem is logged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    const env = makeEnv(withPage({ ...PAGE, intro: "[More](https://markurtz.com/studio/)" }));
    const g = await pageOf(env, (await clientLink(true)).token);
    expect(g).not.toHaveProperty("page");
    expect(warn).toHaveBeenCalledWith("galleries/sample/gallery.json: its page is left out:", [
      "intro: a client gallery links nowhere in the public or dev site (https://markurtz.com/studio/)",
    ]);
  });
});

describe("photos", { tags: ["sanity"] }, () => {
  it("serves sizes to any live link, by cookie or header", async () => {
    const env = makeEnv();
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p1", "web", link.token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("web p1");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    const viaCookie = await call(env, `/clients/api/t/${link.id}/photo/p2/thumb`, {
      headers: { cookie: `l_${link.id}=${link.token}` },
    });
    expect(await viaCookie.text()).toBe("thumb p2");
  });

  it.each([
    ["web-hdr", "hdr p2"],
    ["thumb-hdr", "hdr thumb p2"],
  ])("serves an HDR photo's %s copy, and refuses it for an SDR photo", async (size, body) => {
    const env = makeEnv();
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p2", size, link.token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(body);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(await refusal(call(env, ...photo(link.id, "p1", size, link.token)))).toEqual(REFUSAL);
  });

  it("answers an HDR grid copy not made yet with the plain grid copy, so the tile still shows", async () => {
    const files = sampleFiles();
    delete files[keys.hdrThumb("sample", "p2")];
    delete files[keys.hdr("sample", "p2")];
    const env = makeEnv(files);
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p2", "thumb-hdr", link.token));
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([
      200,
      "image/webp",
      "thumb p2",
    ]);
    // With neither copy there, it is refused like any missing file.
    const bare = sampleFiles();
    delete bare[keys.hdrThumb("sample", "p2")];
    delete bare[keys.size("sample", "thumb", "p2")];
    expect(
      await refusal(call(makeEnv(bare), ...photo(link.id, "p2", "thumb-hdr", link.token))),
    ).toEqual(REFUSAL);
    // The viewer's copy has no stand-in: every HDR photo has had one since it was sent.
    expect(await refusal(call(env, ...photo(link.id, "p2", "web-hdr", link.token)))).toEqual(
      REFUSAL,
    );
  });

  it("refuses a token for another link id, and photos that don't exist", async () => {
    const env = makeEnv();
    const a = await clientLink(true);
    const b = await clientLink(true);
    expect(await refusal(call(env, ...photo(b.id, "p1", "web", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "nope", "web", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "p1", "huge", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "p1", "web")))).toEqual(REFUSAL);
  });

  it("gives originals and the zip only to a link with Download", async () => {
    const env = makeEnv();
    const viewer = await clientLink(false);
    expect(await refusal(call(env, ...photo(viewer.id, "p1", "original", viewer.token)))).toEqual(
      REFUSAL,
    );
    expect(
      await refusal(call(env, `/clients/api/t/${viewer.id}/zip/screen`, { token: viewer.token })),
    ).toEqual(REFUSAL);
    const owner = await clientLink(true);
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-disposition")).toBe(
      "attachment; filename=\"DSC_0001.jpg\"; filename*=UTF-8''DSC_0001.jpg",
    );
    // An original is sent as what it was stored as; one stored as nothing in particular, as bytes.
    expect(original.headers.get("content-type")).toBe("application/octet-stream");
    const typed = makeEnv(sampleFiles(), { [keys.original("sample", "p1")]: "image/x-canon-cr3" });
    for (const size of ["original", "screen"]) {
      // p1 has its original only, so its full-size download is that file too.
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      const sent = await call(typed, ...photo(owner.id, "p1", size, owner.token));
      expect(sent.headers.get("content-type")).toBe("image/x-canon-cr3");
    }
    expect(
      (await call(env, `/clients/api/t/${owner.id}/zip/screen`, { token: owner.token })).status,
    ).toBe(200);
  });

  it("gives a whole gallery's Share zip and Screen zip by name, and nothing else as a zip", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const zip = async (kind: string) => {
      const res = await call(env, `/clients/api/t/${owner.id}/zip/${kind}`, { token: owner.token });
      return [
        res.status,
        res.headers.get("content-disposition")?.split(";")[1]?.trim(),
        await res.text(),
      ];
    };
    expect(await zip("share")).toEqual([200, 'filename="sample-2048.zip"', "share zip"]);
    expect(await zip("screen")).toEqual([200, 'filename="sample.zip"', "zip"]);
    // Print files never go in a zip, and the old address without a kind is gone.
    expect((await zip("print"))[0]).toBe(403);
    expect((await call(env, `/clients/api/t/${owner.id}/zip`, { token: owner.token })).status).toBe(
      404,
    );
  });

  it("gives a photo's downloads to a link with Download: small, full size, print file", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const get = async (id: string, size: string) => {
      const res = await call(env, ...photo(owner.id, id, size, owner.token));
      return [
        res.status,
        res.headers.get("content-type"),
        res.headers.get("content-disposition")?.split(";")[1]?.trim(),
        await res.text(),
      ];
    };
    expect(await get("p3", "share")).toEqual([
      200,
      "image/jpeg",
      'filename="DSC_0003-2048.jpg"',
      "share p3",
    ]);
    expect(await get("p3", "screen")).toEqual([
      200,
      "image/jpeg",
      'filename="DSC_0003.jpg"',
      "screen p3",
    ]);
    expect(await get("p3", "print")).toEqual([
      200,
      "image/tiff",
      'filename="DSC_0003.tif"',
      "print p3",
    ]);
    // No print file, no print download; a gallery sent before downloads gives its original.
    expect(await refusal(call(env, ...photo(owner.id, "p2", "print", owner.token)))).toEqual(
      REFUSAL,
    );
    expect((await get("p1", "screen"))[3]).toBe("original p1");
    expect(await refusal(call(env, ...photo(owner.id, "p1", "share", owner.token)))).toEqual(
      REFUSAL,
    );
    const viewer = await clientLink(false);
    expect(await refusal(call(env, ...photo(viewer.id, "p3", "screen", viewer.token)))).toEqual(
      REFUSAL,
    );
  });

  it("says how big a download is, and answers HEAD from the file's details alone", async () => {
    const env = makeEnv();
    const get = vi.spyOn(env.PHOTOS, "get");
    const owner = await clientLink(true);
    const zip = `/clients/api/t/${owner.id}/zip/screen`;
    const whole = await call(env, zip, { token: owner.token });
    const size = (await whole.clone().text()).length;
    expect(whole.headers.get("content-length")).toBe(String(size));
    get.mockClear();
    const head = await call(env, zip, { method: "HEAD", token: owner.token });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String(size));
    expect(head.headers.get("content-type")).toBe("application/zip");
    expect(await head.text()).toBe("");
    expect(get.mock.calls.map(([key]) => key)).not.toContain(keys.zip(GALLERY.id, "screen"));
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-length")).toBe(String((await original.text()).length));
  });
});

describe("what browsers may keep", { tags: ["sanity"] }, () => {
  it("a thumbnail or web copy is kept but checked each time, and an unchanged one costs a 304", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const first = await call(env, ...photo(link.id, "p1", "thumb", link.token));
    const etag = first.headers.get("etag") ?? "";
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const [path, init] = photo(link.id, "p1", "thumb", link.token);
    const again = await call(env, path, { ...init, headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await again.text()).toBe("");
    const head = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { "if-none-match": etag },
    });
    expect([head.status, head.headers.get("etag")]).toEqual([304, etag]);
    // A copy that changed since is sent again.
    const stale = await call(env, path, { ...init, headers: { "if-none-match": '"old"' } });
    expect(stale.status).toBe(200);
    // A weak etag names the same copy; a list of etags or `*` names no one copy, so the file is sent.
    const asked = async (value: string, method = "GET") =>
      (await call(env, path, { ...init, method, headers: { "if-none-match": value } })).status;
    expect(await asked(`W/${etag}`)).toBe(304);
    expect(await asked(`W/${etag}`, "HEAD")).toBe(304);
    expect(await asked(` ${etag} `)).toBe(304);
    expect(await asked(`${etag}, "other"`)).toBe(200);
    expect(await asked("*")).toBe(200);
    expect(await asked("*", "HEAD")).toBe(200);
    // Revoked, the same question is refused: nothing kept outlives the link.
    await revoke(env.LINKS, link.id);
    expect((await call(env, path, { ...init, headers: { "if-none-match": etag } })).status).toBe(
      403,
    );
  });

  it("an original, the zip, a share's preview and a new share's link are never kept", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const made = await call(env, `/clients/api/t/${owner.id}/shares`, {
      method: "POST",
      token: owner.token,
      body: "{}",
    });
    for (const res of [
      await call(env, ...photo(owner.id, "p1", "original", owner.token)),
      await call(env, `/clients/api/t/${owner.id}/zip/screen`, { token: owner.token }),
      await call(env, `/s/${share.token}/preview.jpg`),
      made,
      await call(env, "/clients/api/session", { method: "POST", token: owner.token }),
      await call(env, "/clients/api/nope"),
    ])
      expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("every answer is kept out of search and frames, and over https says to stay on https", async () => {
    const env = makeEnv();
    const res = await call(env, "/clients/api/nope");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive, noimageindex");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(res.headers.get("strict-transport-security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    const plain = await app.request("http://localhost:8787/clients/api/nope", {}, env);
    expect(plain.headers.get("strict-transport-security")).toBeNull();
  });
});

describe("shares", { tags: ["sanity"] }, () => {
  it("are view-only unless asked, and never more than their client link", async () => {
    const env = makeEnv();
    const viewer = await clientLink(false);
    expect((await makeShare(env, viewer, { download: true })).download).toBe(false);
    const owner = await clientLink(true);
    expect((await makeShare(env, owner, {})).download).toBe(false);
    expect((await makeShare(env, owner, { download: true })).download).toBe(true);
  });

  it("a view-only share gets no original, no zip and no new link", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, { photos: ["p1", "p2"] });
    expect((await call(env, ...photo(share.id, "p1", "web", share.token))).status).toBe(200);
    expect(await refusal(call(env, ...photo(share.id, "p1", "original", share.token)))).toEqual(
      REFUSAL,
    );
    expect(
      await refusal(call(env, `/clients/api/t/${share.id}/zip/screen`, { token: share.token })),
    ).toEqual(REFUSAL);
    expect(
      await refusal(
        call(env, `/clients/api/t/${share.id}/shares`, {
          method: "POST",
          token: share.token,
          body: "{}",
        }),
      ),
    ).toEqual(REFUSAL);
    expect(
      await refusal(call(env, `/clients/api/t/${share.id}/shares`, { token: share.token })),
    ).toEqual(REFUSAL);
  });

  it("a set that can download gets its originals, but not the zip or photos outside it", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, { photos: ["p2", "p1"], download: true });
    expect((await call(env, ...photo(share.id, "p1", "original", share.token))).status).toBe(200);
    expect(
      await refusal(call(env, `/clients/api/t/${share.id}/zip/screen`, { token: share.token })),
    ).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(share.id, "p3", "web", share.token)))).toEqual(REFUSAL);
    const session = await call(env, "/clients/api/session", { method: "POST", token: share.token });
    const body = (await session.json()) as {
      link: { whole: boolean };
      gallery: { photos: { id: string }[]; parts: unknown[] };
    };
    expect(body.link.whole).toBe(false);
    expect(body.gallery.photos.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(body.gallery.parts).toHaveLength(1);
  });

  it("a whole-gallery share that can download gets the zip", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, { download: true });
    expect(
      (await call(env, `/clients/api/t/${share.id}/zip/screen`, { token: share.token })).status,
    ).toBe(200);
  });

  it("are listed newest first and deleted for good, leaving the others working", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const a = await makeShare(env, owner, { photos: ["p1"] });
    const b = await makeShare(env, owner, {});
    const list = (await (
      await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token })
    ).json()) as {
      shares: { id: string; count: number | null; url: string }[];
    };
    expect(list.shares.map((s) => s.id).toSorted()).toEqual([a.id, b.id].toSorted());
    expect(list.shares.find((s) => s.id === a.id)?.count).toBe(1);
    expect(list.shares.find((s) => s.id === b.id)?.url).toBe(`/s/${b.token}`);
    const del = await call(env, `/clients/api/t/${owner.id}/shares/${a.id}`, {
      method: "DELETE",
      token: owner.token,
    });
    expect(del.status).toBe(204);
    // A second tap on Delete finds it gone, which is what was asked.
    const again = await call(env, `/clients/api/t/${owner.id}/shares/${a.id}`, {
      method: "DELETE",
      token: owner.token,
    });
    expect(again.status).toBe(204);
    expect(await refusal(call(env, ...photo(a.id, "p1", "web", a.token)))).toEqual(REFUSAL);
    expect((await call(env, ...photo(b.id, "p1", "web", b.token))).status).toBe(200);
  });

  it("are answered as the list shows them, so a page can show one before KV lists it", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const res = await call(env, `/clients/api/t/${owner.id}/shares`, {
      method: "POST",
      token: owner.token,
      body: JSON.stringify({ photos: ["p4", "p1"], download: true }),
    });
    const made = (await res.json()) as Record<string, unknown>;
    const list = (await (
      await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token })
    ).json()) as { shares: Record<string, unknown>[] };
    expect(list.shares).toEqual([made]);
    expect(made).toMatchObject({ count: 2, download: true, photos: ["p1", "p4"] });
  });

  it("a listing leaves out photos that have since left the gallery", async () => {
    const files = sampleFiles();
    files[keys.gallery("trimmed")] = JSON.stringify({ ...GALLERY, id: "trimmed" });
    const env = makeEnv(files);
    const owner = await clientLink(true, { gallery: "trimmed" });
    await makeShare(env, owner, { photos: ["p1", "p2", "p3"] });
    files[keys.gallery("trimmed")] = JSON.stringify({
      ...GALLERY,
      id: "trimmed",
      photos: GALLERY.photos.filter((p) => p.id !== "p2"),
    });
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const list = (await (
      await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token })
    ).json()) as { shares: { photos: string[] }[] };
    expect(list.shares[0]?.photos).toEqual(["p1", "p3"]);
  });

  it("stop when their client link is revoked", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const a = await makeShare(env, owner, {});
    const b = await makeShare(env, owner, { photos: ["p4"] });
    await revoke(env.LINKS, owner.id);
    expect(await refusal(call(env, ...photo(owner.id, "p1", "web", owner.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "p1", "web", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(b.id, "p4", "web", b.token)))).toEqual(REFUSAL);
  });

  it("a client link can't delete another link's share", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const other = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const res = await call(env, `/clients/api/t/${other.id}/shares/${share.id}`, {
      method: "DELETE",
      token: other.token,
    });
    expect([res.status, await res.json()]).toEqual([404, { error: "Not found." }]);
    expect((await call(env, ...photo(share.id, "p1", "web", share.token))).status).toBe(200);
  });

  it("a deleted share stops at once and leaves the list, though KV still reads it as live", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const live = env.LINKS.data.get(`share:${owner.id}:${share.id}`);
    expect(await tryShare(env, owner, share.id)).toBe(204);
    // Another location's read still sees the share as it was.
    if (live) env.LINKS.data.set(`share:${owner.id}:${share.id}`, live);
    expect(await refusal(call(env, ...photo(share.id, "p1", "web", share.token)))).toEqual(REFUSAL);
    const list = await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token });
    expect(await list.json()).toEqual({ shares: [] });
  });

  it("a link that may share nothing lists nothing, and costs no listing", async () => {
    const env = makeEnv();
    const owner = await clientLink(true, { shareOne: false, shareSets: false });
    const listed = vi.spyOn(env.LINKS, "list");
    const counted = vi.spyOn(env.LINK_LIMITER, "limit");
    const res = await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token });
    expect([res.status, await res.json()]).toEqual([200, { shares: [] }]);
    expect(listed).not.toHaveBeenCalled();
    expect(counted).not.toHaveBeenCalled();
  });

  it("a listing leaves out a share whose every photo has left the gallery", async () => {
    const files = sampleFiles();
    files[keys.gallery("thinned")] = JSON.stringify({ ...GALLERY, id: "thinned" });
    const env = makeEnv(files);
    const owner = await clientLink(true, { gallery: "thinned" });
    const gone = await makeShare(env, owner, { photos: ["p2"] });
    const half = await makeShare(env, owner, { photos: ["p1", "p2"] });
    // More photos than a listing carries: it may still hold some, so it stays.
    const many = await makeShare(env, owner, { photos: ["p2", "p3", "p4", "p5"] });
    const whole = await makeShare(env, owner, {});
    files[keys.gallery("thinned")] = JSON.stringify({
      ...GALLERY,
      id: "thinned",
      photos: GALLERY.photos.filter((p) => !["p2", "p3", "p4"].includes(p.id)),
    });
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const list = (await (
      await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token })
    ).json()) as { shares: { id: string; photos: string[] }[] };
    const photosOf = Object.fromEntries(list.shares.map((s) => [s.id, s.photos]));
    expect(photosOf).toEqual({ [half.id]: ["p1"], [many.id]: [], [whole.id]: ["p1"] });
    expect(photosOf[gone.id]).toBeUndefined();
  });
});

/** Makes or deletes a share, giving only the answer's status. */
const tryShare = async (env: Env, owner: { id: string; token: string }, share?: string) =>
  (
    await call(env, `/clients/api/t/${owner.id}/shares${share ? `/${share}` : ""}`, {
      method: share ? "DELETE" : "POST",
      token: owner.token,
      ...(share ? {} : { body: "{}" }),
    })
  ).status;

describe("the limit on shares", { tags: ["sanity"] }, () => {
  it("stops one client link after so many an hour, deleted ones included; deleting, other links and the next hour go on", async () => {
    vi.useFakeTimers({ now: new Date("2026-06-30T10:00:00Z"), toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const env = makeEnv();
    const owner = await clientLink(true);
    const ids: string[] = [];
    for (let n = 0; n < SHARES_PER_HOUR; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      ids.push((await makeShare(env, owner, {})).id);
    // A deleted share still counts for its hour, and one more is refused, saying for how long.
    expect(await tryShare(env, owner, ids[0])).toBe(204);
    const res = await call(env, `/clients/api/t/${owner.id}/shares`, {
      method: "POST",
      token: owner.token,
      body: "{}",
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("3600");
    expect(await res.json()).toEqual({
      error: "That's a lot of links at once. Try again in an hour.",
    });
    // A share that exists can always be deleted, and another client link has its own count.
    for (const id of ids.slice(1, 4))
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      expect(await tryShare(env, owner, id)).toBe(204);
    expect(await tryShare(env, await clientLink(true))).toBe(201);
    vi.setSystemTime(new Date("2026-06-30T11:00:01Z"));
    expect(await tryShare(env, owner)).toBe(201);
  });

  it("holds back a burst of deletes on its own count, never on the one for making", async () => {
    const env = { ...makeEnv(), LINK_LIMITER: fakeLimiter(1) };
    const owner = await clientLink(true);
    const made = await makeShare(env, owner, {});
    expect(await tryShare(env, owner)).toBe(429);
    expect(await tryShare(env, owner, made.id)).toBe(204);
    expect(await tryShare(env, owner, made.id)).toBe(429);
  });

  it("stops after so many a day, saying when to try again", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const day = Date.now();
    for (let n = 0; n < SHARES_PER_DAY; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as the day went
      await putShare(
        env.LINKS,
        owner.id,
        `old-${String(n).padStart(12, "0")}`,
        // Spread over the last day, all more than an hour ago.
        {
          photos: null,
          download: false,
          made: new Date(day - (2 + n / 10) * 3_600_000).toISOString(),
        },
        ["p1"],
      );
    const res = await call(env, `/clients/api/t/${owner.id}/shares`, {
      method: "POST",
      token: owner.token,
      body: "{}",
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(DAY_S));
    expect(DAY_S).toBe(86_400);
    expect(await res.json()).toEqual({
      error: "That's a lot of links for one day. Try again tomorrow.",
    });
  });

  it("holds back a page that keeps asking for the listing, for a minute", async () => {
    const env = { ...makeEnv(), LINK_LIMITER: fakeLimiter(1) };
    const owner = await clientLink(true);
    const list = () => call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token });
    expect((await list()).status).toBe(200);
    const held = await list();
    expect(held.status).toBe(429);
    expect(held.headers.get("retry-after")).toBe("60");
    expect(await held.json()).toEqual({ error: "That's a lot at once. Try again in a minute." });
  });
});

const post = (env: Env, owner: { id: string; token: string }, body: string) =>
  refusal(
    call(env, `/clients/api/t/${owner.id}/shares`, { method: "POST", token: owner.token, body }),
  );

describe("making and deleting shares", { tags: ["regression"] }, () => {
  it.each([
    ["not JSON", "Send the photos to share."],
    ["null", "Send the photos to share."],
    ["3", "Send the photos to share."],
    ['{"photos":[]}', "Pick at least one photo."],
    ['{"photos":"p1"}', "Pick at least one photo."],
    ['{"photos":["nope"]}', "Pick at least one photo."],
    ["[]", "Send the photos to share."],
    ['["p1"]', "Send the photos to share."],
  ])("refuses %s", async (body, error) => {
    expect(await post(makeEnv(), await clientLink(true), body)).toEqual({
      status: 400,
      body: { error },
    });
  });

  it("says when there is no such share, and refuses a share id that can't be one", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    expect(await tryShare(env, owner, "A".repeat(16))).toBe(404);
    expect(await tryShare(env, owner, "short")).toBe(403);
    expect(await tryShare(env, owner, share.id)).toBe(204);
    expect(await tryShare(env, owner, share.id)).toBe(204);
  });

  it("a share stops when its client link does, and its link is never stored", async () => {
    const env = makeEnv();
    const expires = Math.floor(Date.now() / 1000) + 60;
    const owner = await clientLink(true, { expires });
    const share = await makeShare(env, owner, {});
    const session = await call(env, "/clients/api/session", { method: "POST", token: share.token });
    expect(session.headers.get("set-cookie")).toMatch(/Max-Age=(59|60);/);
    expect(JSON.stringify([...env.LINKS.data])).not.toContain(share.token);
  });
});

describe("reading a gallery", { tags: ["sanity"] }, () => {
  it.each([
    ["cut off part way", JSON.stringify(GALLERY).slice(0, 200)],
    ["not a gallery", JSON.stringify({ id: "broken", title: "No photos" })],
    ["another gallery's", JSON.stringify(GALLERY)],
    ["not an object", "null"],
  ])(
    "a gallery.json that is %s is refused like a missing one, and said in the log",
    async (_, text) => {
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      onTestFinished(() => warned.mockRestore());
      const files = sampleFiles();
      files[keys.gallery("broken")] = text;
      const env = makeEnv(files);
      const link = await clientLink(true, { gallery: "broken" });
      const session = call(env, "/clients/api/session", { method: "POST", token: link.token });
      expect(await refusal(session)).toEqual(REFUSAL);
      expect(await refusal(call(env, ...photo(link.id, "p1", "web", link.token)))).toEqual(REFUSAL);
      expect(warned).toHaveBeenCalledWith(
        "galleries/broken/gallery.json: not a gallery, so its links are refused",
      );
      // It isn't kept: the link works as soon as a whole file lands.
      files[keys.gallery("broken")] = JSON.stringify({ ...GALLERY, id: "broken" });
      const opened = await call(env, "/clients/api/session", { method: "POST", token: link.token });
      expect(opened.status).toBe(200);
    },
  );

  it("requests that arrive together share one read, and a read that failed is tried again", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const get = vi.spyOn(env.PHOTOS, "get");
    const reads = (): number =>
      get.mock.calls.filter(([key]) => key === keys.gallery("sample")).length;
    const all = await Promise.all(
      GALLERY.photos.map((p) => call(env, ...photo(link.id, p.id, "thumb", link.token))),
    );
    expect(all.map((r) => r.status)).toEqual(GALLERY.photos.map(() => 200));
    expect(reads()).toBe(1);
    // Kept for a minute, then read again, once for all who ask.
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    // The read fails a moment after it is asked, as a store that is down does.
    get.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error("R2 is down")), 30);
        }),
    );
    const down = await Promise.all(
      ["p1", "p2"].map((p) => call(env, ...photo(link.id, p, "thumb", link.token))),
    );
    expect(down.map((r) => r.status)).toEqual([500, 500]);
    expect(reads()).toBe(2);
    expect((await call(env, ...photo(link.id, "p1", "thumb", link.token))).status).toBe(200);
    expect(reads()).toBe(3);
  });
});

describe("what isn't there", { tags: ["regression"] }, () => {
  it("a gallery works as soon as its upload lands", async () => {
    const files = sampleFiles();
    const late = keys.gallery("late");
    const env = makeEnv(files);
    const link = await clientLink(true, { gallery: "late" });
    const open = () => call(env, "/clients/api/session", { method: "POST", token: link.token });
    expect((await open()).status).toBe(403);
    files[late] = JSON.stringify({ ...GALLERY, id: "late" });
    expect((await open()).status).toBe(200);
  });

  it("a missing photo, original or preview is refused like a bad link, and a missing zip says so", async () => {
    const files = sampleFiles();
    for (const file of Object.keys(files)) if (file !== keys.gallery("sample")) delete files[file];
    const env = makeEnv(files);
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const { token } = owner;
    expect(await refusal(call(env, ...photo(owner.id, "p1", "web", token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(owner.id, "p1", "original", token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, `/clients/api/t/${owner.id}/zip/screen`, { token }))).toEqual({
      status: 404,
      body: { error: "This gallery has no zip." },
    });
    expect(await refusal(call(env, `/s/${share.token}/preview.jpg`))).toEqual(REFUSAL);
  });

  it("an unknown address is a plain 404", async () => {
    expect((await call(makeEnv(), "/clients/api/nope")).status).toBe(404);
  });

  it("a share address with no token goes to the link-expired page", async () => {
    const res = await call(makeEnv(), "/s/");
    expect([res.status, res.headers.get("location")]).toEqual([302, "/link-expired/"]);
  });

  it("a link id that can't be one is refused", async () => {
    expect((await call(makeEnv(), "/clients/api/t/short/zip/screen")).status).toBe(403);
  });
});

describe("refusals", { tags: ["sanity"] }, () => {
  it("one address is slowed after too many, with the same words", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const ask = () => refusal(call(env, "/clients/api/session", { method: "POST" }));
    expect(await ask()).toEqual(REFUSAL);
    const held = await call(env, "/clients/api/session", { method: "POST" });
    expect(await refusal(held)).toEqual({ ...REFUSAL, status: 429 });
    expect(held.headers.get("retry-after")).toBe("60");
  });
});

describe("the signing key", { tags: ["regression"] }, () => {
  it("is tried again after an import that failed", async () => {
    const link = await clientLink(true);
    const env = { ...makeEnv(), SIGNING_SECRET: "another-secret-another-secret-0123" };
    const importKey = vi.spyOn(crypto.subtle, "importKey").mockRejectedValueOnce(new Error("busy"));
    const open = () => call(env, "/clients/api/session", { method: "POST", token: link.token });
    expect((await open()).status).toBe(500);
    importKey.mockRestore();
    // Signed with the other secret, so refused, but refused by a key that imported this time.
    expect((await open()).status).toBe(403);
  });
});

describe("download names", { tags: ["regression"] }, () => {
  it("keep their accents, with a plain name beside them", async () => {
    const files = sampleFiles();
    const photos = GALLERY.photos.map((p) =>
      p.id === "p1" ? { ...p, file: "Zo\u00eb (1).jpg" } : p,
    );
    files[keys.gallery("accents")] = JSON.stringify({ ...GALLERY, id: "accents", photos });
    files[keys.original("accents", "p1")] = "original";
    const env = makeEnv(files);
    const owner = await clientLink(true, { gallery: "accents" });
    const res = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename=\"Zo___1_.jpg\"; filename*=UTF-8''Zo%C3%AB%20%281%29.jpg",
    );
  });
});

describe("share page", { tags: ["sanity"] }, () => {
  it("carries the gallery's title, a line about the photos and its own preview", async () => {
    useFakeRewriter();
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), { photos: ["p5", "p4"] });
    const page = await call(env, `/s/${share.token}`);
    expect(page.status).toBe(200);
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await page.text();
    expect(html).toContain('<meta property="og:title" content="Alex and Sam">');
    expect(html).toContain('content="2 photos from Alex and Sam"');
    expect(html).toContain(`/s/${share.token}/preview.jpg`);
    expect(html).toContain('<meta property="og:image:alt" content="A photo from Alex and Sam">');
    expect(await (await call(env, `/s/${share.token}/preview.jpg`)).text()).toBe("crop p4");
  });

  it("sends an address with a slash after it to the share's own, and nothing keeps that", async () => {
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), {});
    const page = await call(env, `/s/${share.token}/`);
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe(`/s/${share.token}`);
    expect(page.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each(["foo%0d%0abar", "..%2Fstudio", "not-a-token", `${"a".repeat(600)}.sig`])(
    "sends %s with a slash after it to the link-expired page",
    async (token) => {
      const page = await call(makeEnv(), `/s/${token}/`);
      expect([page.status, page.headers.get("location")]).toEqual([302, "/link-expired/"]);
    },
  );

  it("shows the share's own cover when it holds the gallery's, as its page opens on", async () => {
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), { photos: ["p2", "p1"] });
    expect(await (await call(env, `/s/${share.token}/preview.jpg`)).text()).toBe("crop p1");
  });

  it("shows the picture the gallery's page opens on: its page's first cover, when the share holds it", async () => {
    const files = withPage({ top: { layout: "side", covers: ["p4", "p1"] } });
    const env = makeEnv(files);
    const owner = await clientLink(true);
    const preview = async (photos?: string[]) => {
      const share = await makeShare(env, owner, photos ? { photos } : {});
      return (await call(env, `/s/${share.token}/preview.jpg`)).text();
    };
    expect(await preview()).toBe("crop p4");
    expect(await preview(["p1", "p4"])).toBe("crop p4");
    // A share without the page's first cover opens on the next one it holds, else its own first.
    expect(await preview(["p1", "p2"])).toBe("crop p1");
    expect(await preview(["p5", "p6"])).toBe("crop p5");
  });

  it("a share whose photos have all left the gallery is dead", async () => {
    const files = sampleFiles();
    const env = makeEnv(files);
    const owner = await clientLink(true, { gallery: "shrinks" });
    files[keys.gallery("shrinks")] = JSON.stringify({ ...GALLERY, id: "shrinks" });
    const share = await makeShare(env, owner, { photos: ["p5"] });
    files[keys.gallery("shrinks")] = JSON.stringify({
      ...GALLERY,
      id: "shrinks",
      photos: GALLERY.photos.filter((p) => p.id !== "p5"),
    });
    // The isolate's copy of the gallery is kept a minute.
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const page = await call(env, `/s/${share.token}`);
    expect([page.status, page.headers.get("location")]).toEqual([302, "/link-expired/"]);
    expect(
      (await call(env, "/clients/api/session", { method: "POST", token: share.token })).status,
    ).toBe(403);
  });

  it("shows a whole-gallery share's cover", async () => {
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), {});
    expect(await (await call(env, `/s/${share.token}/preview.jpg`)).text()).toBe("crop p1");
  });

  it("says so when the site's page can't be read, and lets go of its body", async () => {
    const env = { ...makeEnv(), SITE: fakeSite(500) };
    const share = await makeShare(env, await clientLink(true), {});
    const cancel = vi.spyOn(ReadableStream.prototype, "cancel");
    expect((await call(env, `/s/${share.token}`)).status).toBe(503);
    expect(cancel).toHaveBeenCalled();
    cancel.mockRestore();
  });

  it("counts a dead share's visits like any refusal, and slows an address that keeps trying", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const first = await call(env, "/s/abc.def");
    expect([first.status, first.headers.get("location")]).toEqual([302, "/link-expired/"]);
    const held = await call(env, "/s/abc.def");
    expect(held.status).toBe(429);
    expect(held.headers.get("retry-after")).toBe("60");
  });

  it("sends a dead share to the link-expired page, and gives it no preview", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    await call(env, `/clients/api/t/${owner.id}/shares/${share.id}`, {
      method: "DELETE",
      token: owner.token,
    });
    const page = await call(env, `/s/${share.token}`);
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe("/link-expired/");
    expect(await refusal(call(env, `/s/${share.token}/preview.jpg`))).toEqual(REFUSAL);
    expect((await call(env, `/s/${owner.token}`)).status).toBe(302);
  });
});

/** The sample gallery with its last photo a film, in a gallery of its own. */
const filmEnv = () => {
  const files = sampleFiles();
  const photos = GALLERY.photos.map((p) =>
    p.id === "p6"
      ? Object.assign({}, p, {
          file: "clip.mov",
          film: { copies: [1080, 2160], duration: "0:05" },
        })
      : p,
  );
  files[keys.gallery("films")] = JSON.stringify({ ...GALLERY, id: "films", photos });
  files[keys.film("films", "p6", 1080)] = "0123456789";
  files[keys.film("films", "p6", 2160)] = "big film";
  return makeEnv(files);
};

describe("films", { tags: ["sanity"] }, () => {
  it("plays a film's copies, whole or by the byte ranges a player asks for", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const whole = await call(env, ...photo(viewer.id, "p6", "film-1080", viewer.token));
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("cache-control")).toBe("private, no-cache");
    expect(await whole.text()).toBe("0123456789");
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    const ask = (range: string, method = "GET") =>
      call(env, path, { ...init, method, headers: { range } });
    const part = await ask("bytes=2-5");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(part.headers.get("content-length")).toBe("4");
    expect(await part.text()).toBe("2345");
    const tail = await ask("bytes=-3");
    expect(tail.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(await tail.text()).toBe("789");
    // A range for the whole file is still a range: players that ask for one expect a 206.
    const all = await ask("bytes=0-");
    expect([all.status, all.headers.get("content-range")]).toEqual([206, "bytes 0-9/10"]);
    // Ranges that run past the end are cut at it.
    const big = await ask("bytes=-50");
    expect([big.status, big.headers.get("content-range")]).toEqual([206, "bytes 0-9/10"]);
    expect(await big.text()).toBe("0123456789");
    const over = await ask("bytes=8-50");
    expect([over.status, over.headers.get("content-range")]).toEqual([206, "bytes 8-9/10"]);
    expect(over.headers.get("content-length")).toBe("2");
    // One that can't be met says the size; one that can't be read is no range at all.
    for (const range of ["bytes=20-", "bytes=-0"]) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      const past = await ask(range);
      expect([past.status, past.headers.get("content-range")]).toEqual([416, "bytes */10"]);
    }
    for (const range of ["bytes=5-2", "bytes=0-1, 4-5"]) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      const odd = await ask(range).then(async (r) => [r.status, await r.text()]);
      expect(odd).toEqual([200, "0123456789"]);
    }
    // HEAD with a range says what a GET would send, and reads no body.
    const get = vi.spyOn(env.PHOTOS, "get");
    const head = await ask("bytes=2-5", "HEAD");
    expect([head.status, head.headers.get("content-range")]).toEqual([206, "bytes 2-5/10"]);
    expect(get).not.toHaveBeenCalled();
    // A range held for another copy of the film gets the whole of this one; for this copy, the range.
    const etag = whole.headers.get("etag") ?? "";
    const resume = (ifRange: string) =>
      call(env, path, { ...init, headers: { range: "bytes=2-5", "if-range": ifRange } });
    expect((await resume('"another"')).status).toBe(200);
    expect((await resume(etag)).status).toBe(206);
    get.mockClear();
    // A failure that isn't about the range stays the server's, says nothing more, and is logged.
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    get.mockRejectedValueOnce(new Error("R2 is down"));
    const down = await ask("bytes=2-5");
    expect(logged).toHaveBeenCalledWith(new Error("R2 is down"));
    expect(down.status).toBe(500);
    expect(down.headers.get("cache-control")).toBe("private, no-store");
    expect(await down.json()).toEqual({ error: "Something went wrong." });
    // A film deleted between the two reads is refused like any missing one.
    get.mockResolvedValueOnce(null);
    expect((await ask("bytes=2-5")).status).toBe(403);
    get.mockRestore();
    expect(
      await (await call(env, ...photo(viewer.id, "p6", "film-2160", viewer.token))).text(),
    ).toBe("big film");
  });

  it("a whole film is one read, and an unchanged one costs a 304", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    // The gallery is read first, so only the film's own reads are counted after.
    const first = await call(env, path, init);
    const etag = first.headers.get("etag") ?? "";
    const head = vi.spyOn(env.PHOTOS, "head");
    const get = vi.spyOn(env.PHOTOS, "get");
    expect(await (await call(env, path, init)).text()).toBe("0123456789");
    expect([head.mock.calls.length, get.mock.calls.length]).toEqual([0, 1]);
    const again = await call(env, path, { ...init, headers: { "if-none-match": etag } });
    expect([again.status, again.headers.get("etag"), await again.text()]).toEqual([304, etag, ""]);
    expect(again.headers.get("cache-control")).toBe("private, no-cache");
    const asked = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { "if-none-match": etag },
    });
    expect(asked.status).toBe(304);
    const plain = await call(env, path, { ...init, method: "HEAD" });
    expect([plain.status, plain.headers.get("accept-ranges")]).toEqual([200, "bytes"]);
    expect(plain.headers.get("content-length")).toBe("10");
    // A copy that changed since is sent whole.
    const stale = await call(env, path, { ...init, headers: { "if-none-match": '"old"' } });
    expect([stale.status, await stale.text()]).toEqual([200, "0123456789"]);
  });

  it("reads an If-Range with spaces around it, and never sends a piece of a film replaced meanwhile", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    const etag = (await call(env, path, init)).headers.get("etag") ?? "";
    const resume = await call(env, path, {
      ...init,
      headers: { range: "bytes=2-5", "if-range": ` ${etag} ` },
    });
    expect([resume.status, await resume.text()]).toEqual([206, "2345"]);
    // The film is described, then replaced before its piece is read: the piece asked of the old
    // copy isn't cut from the new one, which is sent whole.
    const head = vi.spyOn(env.PHOTOS, "head");
    head.mockResolvedValueOnce({ size: 4, etag: "old", httpEtag: '"old"' } as R2Object);
    const get = vi.spyOn(env.PHOTOS, "get");
    const swapped = await call(env, path, { ...init, headers: { range: "bytes=1-2" } });
    expect([swapped.status, swapped.headers.get("content-range")]).toEqual([200, null]);
    expect(swapped.headers.get("content-length")).toBe("10");
    expect(await swapped.text()).toBe("0123456789");
    expect(get.mock.calls[0]?.[1]).toEqual({
      range: { offset: 1, length: 2 },
      onlyIf: { etagMatches: "old" },
    });
    // One deleted before that second read is refused like any missing film.
    head.mockResolvedValueOnce({ size: 4, etag: "old", httpEtag: '"old"' } as R2Object);
    get.mockResolvedValueOnce({ size: 4, etag: "new", httpEtag: '"new"' } as R2ObjectBody);
    get.mockResolvedValueOnce(null);
    expect((await call(env, path, { ...init, headers: { range: "bytes=1-2" } })).status).toBe(403);
  });

  it("describes the whole film for a HEAD whose range is no range, and refuses a piece of a film that is gone", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    expect((await call(env, path, init)).status).toBe(200);
    const get = vi.spyOn(env.PHOTOS, "get");
    const head = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { range: "bytes=5-2" },
    });
    expect([head.status, head.headers.get("content-range"), await head.text()]).toEqual([
      200,
      null,
      "",
    ]);
    expect(head.headers.get("accept-ranges")).toBe("bytes");
    expect(get).not.toHaveBeenCalled();
    // The gallery lists the film, but its file has left the bucket.
    vi.spyOn(env.PHOTOS, "head").mockResolvedValueOnce(null);
    const gone = await call(env, path, { ...init, headers: { range: "bytes=2-5" } });
    expect(gone.status).toBe(403);
    expect(get).not.toHaveBeenCalled();
  });

  it("refuses a copy the film doesn't have, and a film address for a photo", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    expect((await call(env, ...photo(viewer.id, "p6", "film-720", viewer.token))).status).toBe(403);
    expect((await call(env, ...photo(viewer.id, "p1", "film-1080", viewer.token))).status).toBe(
      403,
    );
    const files = sampleFiles();
    const photos = GALLERY.photos.map((p) =>
      p.id === "p6" ? Object.assign({}, p, { film: { copies: [1080], duration: "0:05" } }) : p,
    );
    files[keys.gallery("gone")] = JSON.stringify({ ...GALLERY, id: "gone", photos });
    const missing = await clientLink(false, { gallery: "gone" });
    expect(
      (await call(makeEnv(files), ...photo(missing.id, "p6", "film-1080", missing.token))).status,
    ).toBe(403);
  });
});
