// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { revoke } from "../src/links.ts";
import { call, clientLink, makeEnv, makeShare } from "./fakes.ts";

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

describe("session", () => {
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
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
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

describe("photos", () => {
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
    expect(original.headers.get("content-disposition")).toBe('attachment; filename="DSC_0001.jpg"');
    expect((await call(env, `/clients/api/t/${owner.id}/zip`, { token: owner.token })).status).toBe(
      200,
    );
  });
});

describe("shares", () => {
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

describe("share page", () => {
  it("carries the gallery's title and its own preview", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, { photos: ["p5", "p4"] });
    const page = await call(env, `/s/${share.token}`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('<meta property="og:title" content="Alex and Sam">');
    expect(html).toContain(`/s/${share.token}/preview.jpg`);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    const preview = await call(env, `/s/${share.token}/preview.jpg`);
    expect(await preview.text()).toBe("crop p4");
  });

  it("serves the site's share shell with its relative links made absolute", async () => {
    const shell =
      '<html><head><link rel="stylesheet" href="/_astro/a.css"></head><body><a href="../studio/">S</a></body></html>';
    const env = {
      ...makeEnv(),
      SITE: {
        fetch: async () => new Response(shell, { headers: { "content-type": "text/html" } }),
      },
    } as unknown as Parameters<typeof call>[0];
    const share = await makeShare(env, await clientLink(true), {});
    const html = await (await call(env, `/s/${share.token}`)).text();
    expect(html).toContain('href="/studio/"');
    expect(html).toContain('href="/_astro/a.css"');
    expect(html).not.toContain('="../');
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
