// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The middleware: every page's footer license line names what the page holds; anything that
// isn't a page goes through untouched.
import { describe, expect, onTestFinished, test, vi } from "vitest";

vi.mock("astro:middleware", () => ({ defineMiddleware: <T>(fn: T): T => fn }));

const { onRequest } = await import("../../src/middleware");
const { setIssues } = await import("../../src/lib/content/dev-issues");
const { ContentError } = await import("../../src/lib/content/problems");
type Handler = (ctx: unknown, next: (to?: string) => Promise<Response>) => Promise<Response>;
/** Where the page was drawn from, when the middleware drew it from another route. */
let drawnFrom: string | undefined;
let locals: App.Locals;
/** Runs a page through a copy of the middleware. */
const runWith =
  (handler: unknown) =>
  (res: Response, path = "/"): Promise<Response> => {
    drawnFrom = undefined;
    locals = {} as App.Locals;
    return (handler as Handler)({ url: new URL(path, "http://localhost/"), locals }, async (to) => {
      drawnFrom = to;
      return res;
    });
  };
const run = runWith(onRequest);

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

  test("a page's stated length goes with its old footer line", async () => {
    const headers = { "content-type": "text/html", "content-length": String(PAGE.length) };
    const res = await run(new Response(PAGE, { headers }));
    expect((await res.text()).length).toBeGreaterThan(PAGE.length);
    expect(res.headers.has("content-length")).toBe(false);
  });

  test("anything that isn't a page is passed on as it is", async () => {
    const feed = new Response(PAGE, { headers: { "content-type": "application/xml" } });
    expect(await run(feed)).toBe(feed);
    const bare = new Response("x");
    bare.headers.delete("content-type");
    expect(await run(bare)).toBe(bare);
  });

  test("a build draws every page as it is, whatever problem is held for it", async () => {
    setIssues("a test", new Map([["/lab/projects/a", new ContentError("src/content/", ["a"])]]));
    try {
      await run(new Response(PAGE, { status: 200 }), "/lab/projects/a/");
      expect(drawnFrom).toBeUndefined();
      expect(locals.contentProblem).toBeUndefined();
    } finally {
      setIssues("a test", new Map());
    }
  });

  test("on the dev server, a page whose content has a problem is drawn as its problem page", async () => {
    vi.stubEnv("MODE", "development");
    vi.resetModules();
    onTestFinished(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });
    const dev = await import("../../src/middleware");
    const { setIssues: hold } = await import("../../src/lib/content/dev-issues");
    const runDev = runWith(dev.onRequest);
    const problem = new ContentError("src/content/lab/projects/", ["a: gear: <x>"]);
    hold("a test", new Map([["/lab/projects/a", problem]]));
    try {
      const drawn = new Response(PAGE, {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      const res = await runDev(drawn, "/lab/projects/a/");
      // At its own address, through the dev server like any page, holding its problem.
      expect(drawnFrom).toBe("/content-problem/");
      expect(locals.contentProblem).toBe(problem);
      expect(res.status).toBe(500);
      await runDev(new Response(PAGE, { status: 200 }), "/lab/projects/b/");
      expect(drawnFrom).toBeUndefined();
      expect(locals.contentProblem).toBeUndefined();
    } finally {
      hold("a test", new Map());
    }
  });
});
