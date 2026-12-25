// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live domains, nightly only: markurtz.com and dev.markurtz.com answer over https with HSTS,
// plain http is sent on to https on every domain, the client Worker answers its paths on both
// hosts, the media host saves only a project's download that is there as a file, and www, the old
// /dev/ folder and the two redirect domains send every path on for good, as infra/ says.
import { expect, test, type APIResponse } from "@playwright/test";

const LIVE = { tag: ["@sanity", "@on_nightly", "@live"] };
/** The status of a redirect browsers may remember. */
const MOVED = 301;
/** What every answer over https says: stay on https for a year, subdomains too (security.tf). */
const HSTS = "max-age=31536000; includeSubDomains";
/** The site's two hosts, each with its own Workers. */
const SITES = ["markurtz.com", "dev.markurtz.com"];
/** The domains that only send visitors on to markurtz.com. */
const REDIRECTS = [
  "markjkurtz.com",
  "www.markjkurtz.com",
  "markkurtzjr.com",
  "www.markkurtzjr.com",
];

/** An answer says to stay on https for a year, subdomains too, and not to guess a file's type. */
const expectSecure = (res: APIResponse): void => {
  expect(res.headers()["strict-transport-security"]).toBe(HSTS);
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
};

for (const host of SITES)
  test(`${host} answers over https, itself and nowhere else`, LIVE, async ({ request }) => {
    // No redirect is followed: one to another address that answers 200 would pass otherwise.
    const res = await request.get(`https://${host}/`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.url()).toBe(`https://${host}/`);
    expectSecure(res);
  });

for (const host of REDIRECTS) {
  test(`${host} sends a path to the same path on markurtz.com`, LIVE, async ({ request }) => {
    const res = await request.get(`https://${host}/studio/?from=test`, { maxRedirects: 0 });
    expect(res.status()).toBe(MOVED);
    expect(res.headers()["location"]).toBe("https://markurtz.com/studio/?from=test");
    expectSecure(res);
  });

  test(`${host} over plain http goes straight to https`, LIVE, async ({ request }) => {
    const res = await request.get(`http://${host}/studio/?from=test`, { maxRedirects: 0 });
    expect([301, 308]).toContain(res.status());
    expect(res.headers()["location"]).toMatch(
      new RegExp(
        String.raw`^https://(markurtz\.com|${host.replaceAll(".", String.raw`\.`)})/studio/\?from=test$`,
      ),
    );
  });
}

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

for (const host of SITES) {
  test(`${host} over plain http is sent on to https`, LIVE, async ({ request }) => {
    const res = await request.get(`http://${host}/`, { maxRedirects: 0 });
    expect([301, 308]).toContain(res.status());
    expect(res.headers()["location"]).toBe(`https://${host}/`);
  });

  test(`the client Worker answers its paths on ${host}`, LIVE, async ({ request }) => {
    const session = await request.post(`https://${host}/clients/api/session`);
    expect(session.status()).toBe(403);
    expectSecure(session);
    const share = await request.get(`https://${host}/s/`, { maxRedirects: 0 });
    expect(share.status()).toBe(302);
    expect(share.headers()["location"]).toBe("/link-expired/");
    expectSecure(share);
  });
}

test("dev.markurtz.com asks not to be indexed", LIVE, async ({ request }) => {
  const res = await request.get("https://dev.markurtz.com/", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
});

// The rule that saves a project's downloads as files (infra/storage.tf) names their folder, and
// only a file that is there: a missing one's error shows in the tab. No project has a download
// yet, so the saved file itself has no live address to check; the rule's own test covers it.
for (const [what, path] of [
  ["a project download that isn't there", "/lab/projects/none/01/00000000/plans.pdf"],
  ["a picture's address", "/lab/projects/none/01/1200-00000000.webp"],
  ["a paper's PDF", "/professional/research/none/01/00000000/paper.pdf"],
] as const)
  test(`the media host doesn't save ${what} as a file`, LIVE, async ({ request }) => {
    const res = await request.get(`https://media.markurtz.com${path}`, { maxRedirects: 0 });
    expect(res.status()).toBe(404);
    expect(res.headers()["content-disposition"]).toBeUndefined();
    expectSecure(res);
  });
