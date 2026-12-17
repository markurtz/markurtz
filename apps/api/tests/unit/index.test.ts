// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every route of the client Worker, called directly in Node with in-memory bindings. Node has the
// same Web Crypto the Worker uses, so links are signed and checked by the real code.
import { keys } from "@markurtz/media-contract/gallery";
import { describe, expect, it, vi } from "vitest";
import app, { type Env } from "../../src/index";
import { revoke, SHARES_PER_HOUR } from "../../src/links";
import {
  call,
  clientLink,
  fakeLimiter,
  fakeSite,
  GALLERY,
  makeEnv,
  makeShare,
  sampleFiles,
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
    expect(body.link).toEqual({ id: link.id, kind: "client", download: true, whole: true });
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

describe("photos", { tags: ["sanity"] }, () => {
  it("serves sizes to any live link, by cookie or header", async () => {
    const env = makeEnv();
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p1", "web", link.token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("web p1");
    expect(res.headers.get("cache-control")).toMatch(/^private/);
    const viaCookie = await call(env, `/clients/api/t/${link.id}/photo/p2/thumb`, {
      headers: { cookie: `l_${link.id}=${link.token}` },
    });
    expect(await viaCookie.text()).toBe("thumb p2");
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
      await refusal(call(env, `/clients/api/t/${viewer.id}/zip`, { token: viewer.token })),
    ).toEqual(REFUSAL);
    const owner = await clientLink(true);
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-disposition")).toBe(
      "attachment; filename=\"DSC_0001.jpg\"; filename*=UTF-8''DSC_0001.jpg",
    );
    expect((await call(env, `/clients/api/t/${owner.id}/zip`, { token: owner.token })).status).toBe(
      200,
    );
  });

  it("says how big a download is, and answers HEAD from the file's details alone", async () => {
    const env = makeEnv();
    const get = vi.spyOn(env.PHOTOS, "get");
    const owner = await clientLink(true);
    const zip = `/clients/api/t/${owner.id}/zip`;
    const whole = await call(env, zip, { token: owner.token });
    const size = (await whole.clone().text()).length;
    expect(whole.headers.get("content-length")).toBe(String(size));
    get.mockClear();
    const head = await call(env, zip, { method: "HEAD", token: owner.token });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String(size));
    expect(head.headers.get("content-type")).toBe("application/zip");
    expect(await head.text()).toBe("");
    expect(get.mock.calls.map(([key]) => key)).not.toContain(keys.zip(GALLERY.id));
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-length")).toBe(String((await original.text()).length));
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
      await refusal(call(env, `/clients/api/t/${share.id}/zip`, { token: share.token })),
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
      await refusal(call(env, `/clients/api/t/${share.id}/zip`, { token: share.token })),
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
    expect((await call(env, `/clients/api/t/${share.id}/zip`, { token: share.token })).status).toBe(
      200,
    );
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
    await call(env, `/clients/api/t/${other.id}/shares/${share.id}`, {
      method: "DELETE",
      token: other.token,
    });
    expect((await call(env, ...photo(share.id, "p1", "web", share.token))).status).toBe(200);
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
  it("stops one client link making shares after so many an hour, deleted ones included, and leaves others alone", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const first = await makeShare(env, owner, {});
    expect(await tryShare(env, owner, first.id)).toBe(204);
    for (let n = 1; n < SHARES_PER_HOUR; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      expect(await tryShare(env, owner)).toBe(201);
    expect(await tryShare(env, owner)).toBe(429);
    expect(await tryShare(env, await clientLink(true))).toBe(201);
  });

  it("always lets a client delete a share it made, however many it made this hour", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const ids: string[] = [];
    for (let n = 0; n < SHARES_PER_HOUR; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      ids.push((await makeShare(env, owner, {})).id);
    expect(await tryShare(env, owner)).toBe(429);
    for (const id of ids.slice(0, 3))
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      expect(await tryShare(env, owner, id)).toBe(204);
  });

  it("holds back a burst of deletes on its own count, never on the one for making", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const owner = await clientLink(true);
    const made = await makeShare(env, owner, {});
    expect(await tryShare(env, owner)).toBe(429);
    expect(await tryShare(env, owner, made.id)).toBe(204);
    expect(await tryShare(env, owner, made.id)).toBe(429);
  });

  it("starts again an hour later", async () => {
    vi.useFakeTimers({ now: new Date("2026-06-30T10:00:00Z"), toFake: ["Date"] });
    const env = makeEnv();
    const owner = await clientLink(true);
    for (let n = 0; n < SHARES_PER_HOUR; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      expect(await tryShare(env, owner)).toBe(201);
    expect(await tryShare(env, owner)).toBe(429);
    vi.setSystemTime(new Date("2026-06-30T11:00:01Z"));
    expect(await tryShare(env, owner)).toBe(201);
    vi.useRealTimers();
  });

  it("holds back a page that keeps asking for the listing", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const owner = await clientLink(true);
    const list = async () =>
      (await call(env, `/clients/api/t/${owner.id}/shares`, { token: owner.token })).status;
    expect([await list(), await list()]).toEqual([200, 429]);
  });

  it("holds back a burst the listing hasn't caught up with", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const owner = await clientLink(true);
    expect(await tryShare(env, owner)).toBe(201);
    expect(await tryShare(env, owner)).toBe(429);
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
    expect(await tryShare(env, owner, share.id)).toBe(404);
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
    expect(await refusal(call(env, `/clients/api/t/${owner.id}/zip`, { token }))).toEqual({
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
    expect((await call(makeEnv(), "/clients/api/t/short/zip")).status).toBe(403);
  });
});

describe("refusals", { tags: ["sanity"] }, () => {
  it("one address is slowed after too many, with the same words", async () => {
    const env = { ...makeEnv(), LIMITER: fakeLimiter(1) };
    const ask = () => refusal(call(env, "/clients/api/session", { method: "POST" }));
    expect(await ask()).toEqual(REFUSAL);
    expect(await ask()).toEqual({ ...REFUSAL, status: 429 });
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
    expect(await (await call(env, `/s/${share.token}/preview.jpg`)).text()).toBe("crop p4");
  });

  it("sends an address with a slash after it to the share's own", async () => {
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), {});
    const page = await call(env, `/s/${share.token}/`);
    expect(page.status).toBe(301);
    expect(page.headers.get("location")).toBe(`/s/${share.token}`);
  });

  it("shows a whole-gallery share's cover", async () => {
    const env = makeEnv();
    const share = await makeShare(env, await clientLink(true), {});
    expect(await (await call(env, `/s/${share.token}/preview.jpg`)).text()).toBe("crop p1");
  });

  it("says so when the site's page can't be read", async () => {
    const env = { ...makeEnv(), SITE: fakeSite(500) };
    const share = await makeShare(env, await clientLink(true), {});
    expect((await call(env, `/s/${share.token}`)).status).toBe(503);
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
    expect(await whole.text()).toBe("0123456789");
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    const part = await call(env, path, { ...init, headers: { range: "bytes=2-5" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(part.headers.get("content-length")).toBe("4");
    expect(await part.text()).toBe("2345");
    const tail = await call(env, path, { ...init, headers: { range: "bytes=-3" } });
    expect(tail.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(await tail.text()).toBe("789");
    const all = await call(env, path, { ...init, headers: { range: "bytes=0-" } });
    expect(all.status).toBe(200);
    // Ranges that run past the end are cut at it; one that starts past it can't be met.
    const big = await call(env, path, { ...init, headers: { range: "bytes=-50" } });
    expect(big.status).toBe(200);
    expect(big.headers.get("content-length")).toBe("10");
    expect(await big.text()).toBe("0123456789");
    const over = await call(env, path, { ...init, headers: { range: "bytes=8-50" } });
    expect(over.status).toBe(206);
    expect(over.headers.get("content-range")).toBe("bytes 8-9/10");
    expect(over.headers.get("content-length")).toBe("2");
    const past = await call(env, path, { ...init, headers: { range: "bytes=20-" } });
    expect(past.status).toBe(416);
    // A failure that isn't about the range stays the server's.
    vi.spyOn(env.PHOTOS, "get").mockRejectedValueOnce(new Error("R2 is down"));
    expect((await call(env, path, { ...init, headers: { range: "bytes=2-5" } })).status).toBe(500);
    expect(
      await (await call(env, ...photo(viewer.id, "p6", "film-2160", viewer.token))).text(),
    ).toBe("big film");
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
