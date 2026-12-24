// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live domains, nightly only: markurtz.com and dev.markurtz.com answer over https with HSTS,
// plain http is sent on to https, the client Worker answers its paths, and www, the old /dev/
// folder and the two redirect domains send every path on for good, as infra/zones.tf says.
import { expect, test } from "@playwright/test";

const LIVE = { tag: ["@sanity", "@on_nightly", "@live"] };
/** The status of a redirect browsers may remember. */
const MOVED = 301;

test("markurtz.com answers over https", LIVE, async ({ request }) => {
  const res = await request.get("https://markurtz.com/");
  expect(res.status()).toBe(200);
  expect(new URL(res.url()).protocol).toBe("https:");
});

for (const host of [
  "markjkurtz.com",
  "www.markjkurtz.com",
  "markkurtzjr.com",
  "www.markkurtzjr.com",
])
  test(`${host} sends a path to the same path on markurtz.com`, LIVE, async ({ request }) => {
    const res = await request.get(`https://${host}/studio/?from=test`, { maxRedirects: 0 });
    expect(res.status()).toBe(MOVED);
    expect(res.headers()["location"]).toBe("https://markurtz.com/studio/?from=test");
  });

test(
  "www.markurtz.com sends a path to the same path on markurtz.com",
  LIVE,
  async ({ request }) => {
    const res = await request.get("https://www.markurtz.com/studio/?from=test", {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(MOVED);
    expect(res.headers()["location"]).toBe("https://markurtz.com/studio/?from=test");
  },
);

for (const path of ["/dev", "/dev/studio/?from=test"])
  test(
    `markurtz.com${path} goes to the same path on dev.markurtz.com`,
    LIVE,
    async ({ request }) => {
      const res = await request.get(`https://markurtz.com${path}`, { maxRedirects: 0 });
      expect(res.status()).toBe(MOVED);
      expect(res.headers()["location"]).toBe(
        `https://dev.markurtz.com${path.slice("/dev".length) || "/"}`,
      );
    },
  );

test("plain http is sent on to https, which says to stay there", LIVE, async ({ request }) => {
  const res = await request.get("http://markurtz.com/", { maxRedirects: 0 });
  expect([301, 308]).toContain(res.status());
  expect(res.headers()["location"]).toBe("https://markurtz.com/");
  const secure = await request.get("https://markurtz.com/");
  expect(secure.headers()["strict-transport-security"]).toContain("max-age=31536000");
});

test("dev.markurtz.com answers, and asks not to be indexed", LIVE, async ({ request }) => {
  const res = await request.get("https://dev.markurtz.com/");
  expect(res.status()).toBe(200);
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
});

test("the client Worker answers its paths on markurtz.com", LIVE, async ({ request }) => {
  const session = await request.post("https://markurtz.com/clients/api/session");
  expect(session.status()).toBe(403);
  const share = await request.get("https://markurtz.com/s/", { maxRedirects: 0 });
  expect(share.status()).toBe(302);
  expect(share.headers()["location"]).toBe("/link-expired/");
});
