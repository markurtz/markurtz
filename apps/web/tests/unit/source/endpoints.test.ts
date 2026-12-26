// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The files the build writes for machines, one route each: every one answers with its own content
// type and the file it is named for.
//
// @vitest-environment node

import type { APIRoute } from "astro";
import { describe, expect, test } from "vitest";

const TEXT = "text/plain; charset=utf-8";

/** One address: its route, its content type and how its file starts. */
interface Endpoint {
  readonly path: string;
  readonly route: () => Promise<{ GET: APIRoute }>;
  readonly type: string;
  readonly starts: RegExp;
  readonly params?: Record<string, string>;
}

const ENDPOINTS: readonly Endpoint[] = [
  {
    path: "robots.txt",
    route: () => import("../../../src/pages/robots.txt"),
    type: TEXT,
    starts: /^User-agent: /,
  },
  {
    path: "llms.txt",
    route: () => import("../../../src/pages/llms.txt"),
    type: TEXT,
    starts: /^# \S/,
  },
  {
    path: "sitemap.xml",
    route: () => import("../../../src/pages/sitemap.xml"),
    type: "application/xml; charset=utf-8",
    starts: /^<\?xml[^>]*>\s*<urlset /,
  },
  {
    path: ".well-known/security.txt",
    route: () => import("../../../src/pages/.well-known/security.txt"),
    type: TEXT,
    starts: /^Contact: /,
  },
  {
    path: "blog/feed.xml",
    route: () => import("../../../src/pages/blog/feed.xml"),
    type: "application/rss+xml; charset=utf-8",
    starts: /^<\?xml[^>]*>\s*<rss /,
  },
  {
    path: "embed/style.css",
    route: () => import("../../../src/pages/embed/style.css"),
    type: "text/css; charset=utf-8",
    starts: /^html,body\{/,
  },
  {
    path: "site.webmanifest",
    route: () => import("../../../src/pages/site.webmanifest"),
    type: "application/manifest+json; charset=utf-8",
    starts: /^\{\s*"name": /,
  },
  {
    path: "_headers",
    route: () => import("../../../src/pages/[file]"),
    type: TEXT,
    starts: /^\/\*\n/,
    params: { file: "_headers" },
  },
  {
    path: "_redirects",
    route: () => import("../../../src/pages/[file]"),
    type: TEXT,
    starts: /^(\/|#|$)/,
    params: { file: "_redirects" },
  },
];

describe("the text endpoints", { tags: ["smoke"] }, () => {
  test.each(ENDPOINTS)(
    "$path is served with its type",
    async ({ route, type, starts, params = {} }) => {
      const { GET } = await route();
      const res = await GET({ params } as unknown as Parameters<APIRoute>[0]);
      expect(res.headers.get("content-type")).toBe(type);
      expect(await res.text()).toMatch(starts);
    },
  );

  test("the build writes _headers and _redirects, whose names Astro would skip", async () => {
    const { getStaticPaths } = await import("../../../src/pages/[file]");
    expect(getStaticPaths()).toEqual([
      { params: { file: "_headers" } },
      { params: { file: "_redirects" } },
    ]);
  });
});
