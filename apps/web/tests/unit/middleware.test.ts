// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The middleware: every page's footer license line names what the page holds; anything that
// isn't a page goes through untouched.
import { describe, expect, test, vi } from "vitest";

vi.mock("astro:middleware", () => ({ defineMiddleware: <T>(fn: T): T => fn }));

const { onRequest } = await import("../../src/middleware");
type Handler = (ctx: unknown, next: () => Promise<Response>) => Promise<Response>;
const run = (res: Response): Promise<Response> =>
  (onRequest as unknown as Handler)({}, async () => res);

const PAGE =
  '<html><head></head><body><main><img src="https://i.ytimg.com/vi/a/hqdefault.jpg"></main>' +
  '<footer class="site-foot"><p><a href="colophon/" data-licenses>Code</a></p></footer></body></html>';

describe("middleware", { tags: ["sanity"] }, () => {
  test("a page's footer line names what it holds, and keeps its status and headers", async () => {
    const res = await run(
      new Response(PAGE, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } }),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toContain("Video thumbnails © their owners");
  });

  test("anything that isn't a page is passed on as it is", async () => {
    const feed = new Response(PAGE, { headers: { "content-type": "application/xml" } });
    expect(await run(feed)).toBe(feed);
    const bare = new Response("x");
    bare.headers.delete("content-type");
    expect(await run(bare)).toBe(bare);
  });
});
