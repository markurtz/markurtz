// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client Worker in the real Workers runtime beside the built site, with Cloudflare's own
// bucket, KV namespace, rate limiter and HTMLRewriter running on this machine. What the unit
// tests check with stand-ins, checked here where a stand-in could be wrong.
import { http, passthrough } from "msw";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { BUILD_ROOT } from "../../apps/web/tests/helpers/site";
import { server } from "@markurtz/testing/setup-node";
import { sampleFiles } from "../../apps/api/tests/helpers/fakes";
import { startPortal, type Portal } from "../helpers/portal";

let portal: Portal;

beforeAll(async () => {
  portal = await startPortal(`${BUILD_ROOT}/launch`);
  for (const [key, body] of Object.entries(sampleFiles()))
    // oxlint-disable-next-line no-await-in-loop -- one small file at a time
    await portal.env.PHOTOS.put(key, body);
});
afterAll(() => portal.harness.close());
// The Workers answer on this machine only.
beforeEach(() =>
  server.use(http.all(/^http:\/\/(localhost|127\.0\.0\.1)[:/]/, () => passthrough())),
);

/** A request to the portal, with a link's token. */
const ask = (path: string, token?: string, init: { method?: string; body?: string } = {}) =>
  portal.harness.fetch(new URL(path, portal.url).href, {
    ...init,
    redirect: "manual",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });

/** A share made from a client link. */
const share = async (owner: { id: string; token: string }, photos: string[] | null = null) =>
  (await (
    await ask(`/clients/api/t/${owner.id}/shares`, owner.token, {
      method: "POST",
      body: JSON.stringify({ photos, download: false }),
    })
  ).json()) as { id: string; url: string };

describe("the client Worker in the Workers runtime", { tags: ["sanity"] }, () => {
  test("a link opens its gallery, and its photos come from the bucket in full or in part", async () => {
    const owner = await portal.link("sample", true);
    const session = await ask("/clients/api/session", owner.token, { method: "POST" });
    expect(session.status).toBe(200);
    expect(await session.json()).toMatchObject({ gallery: { title: "Alex and Sam" } });
    const photo = await ask(`/clients/api/t/${owner.id}/photo/p1/web`, owner.token);
    expect(photo.headers.get("content-type")).toBe("image/webp");
    expect((await photo.text()).length).toBeGreaterThan(0);
    expect((await ask(`/clients/api/t/${owner.id}/zip`, owner.token)).status).toBe(200);
  });

  test("the built share page carries the share's preview, and every link in it still works", async () => {
    const owner = await portal.link("sample", true);
    const { url } = await share(owner, ["p4", "p5"]);
    const page = await ask(url);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
    expect(html).toContain('<meta property="og:title" content="Alex and Sam">');
    expect(html).toContain('content="2 photos from Alex and Sam"');
    expect(html).toContain(`${url}/preview.jpg`);
    expect(html).toContain('name="robots" content="noindex"');
    // The token in its address never leaves: one no-referrer tag, first in the head, and no counter.
    expect(html).toMatch(/<head>\s*<meta name="referrer" content="no-referrer">/);
    expect(html.match(/name="referrer"/g)).toHaveLength(1);
    expect(html).not.toContain("data-cf-beacon");
    const local = [...html.matchAll(/\s(?:href|src)="(?!https?:|#|data:|mailto:)([^"#]+)/g)].map(
      ([, to]) => new URL(to as string, new URL(url, portal.url)),
    );
    expect(local.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const to of new Set(local.map(String)))
      // oxlint-disable-next-line no-await-in-loop -- a few files from this machine
      if ((await ask(to)).status === 404) missing.push(to);
    expect(missing).toEqual([]);
  });

  test("a deleted share stops opening and leaves the list", async () => {
    const owner = await portal.link("sample", true);
    const made = await share(owner);
    const listed = async () =>
      (
        (await (await ask(`/clients/api/t/${owner.id}/shares`, owner.token)).json()) as {
          shares: { id: string; url: string }[];
        }
      ).shares;
    expect((await listed()).map((s) => s.url)).toEqual([made.url]);
    const gone = await ask(`/clients/api/t/${owner.id}/shares/${made.id}`, owner.token, {
      method: "DELETE",
    });
    expect(gone.status).toBe(204);
    expect(await listed()).toEqual([]);
    expect((await ask(made.url)).status).toBe(302);
  });

  test("the site's own pages still answer beside it", async () => {
    expect((await ask("/studio/clients/")).status).toBe(200);
    expect((await ask("/nope/")).status).toBe(404);
  });
});

const make = async (who: { id: string; token: string }) =>
  (await ask(`/clients/api/t/${who.id}/shares`, who.token, { method: "POST", body: "{}" })).status;

describe("the limits in the Workers runtime", { tags: ["regression"] }, () => {
  test("one client link can't make more than 30 shares, and another still can", async () => {
    const owner = await portal.link("sample", true);
    const answers: number[] = [];
    for (let n = 0; n < 31; n++)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as a person would
      answers.push(await make(owner));
    expect(answers.filter((s) => s === 201)).toHaveLength(30);
    expect(answers.at(-1)).toBe(429);
    expect(await make(await portal.link("sample", true))).toBe(201);
  });
});
