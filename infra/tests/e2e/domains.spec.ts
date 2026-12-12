// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The live domains, nightly only: markurtz.com answers, and the two redirect domains send every
// path to the same path on markurtz.com for good, as infra/zones.tf says.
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
