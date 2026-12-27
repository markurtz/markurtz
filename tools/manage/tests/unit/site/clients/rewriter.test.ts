// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Workers runtime's HTML rewriter as the preview gives it here: the share page's selectors,
// its element calls, and nothing it can't read.
import { afterEach, describe, expect, test } from "vitest";
import { installRewriter } from "../../../../src/site/clients/rewriter.ts";

/** One element as the runtime hands it to a handler. */
interface Handed {
  readonly attributes: Iterable<[string, string]>;
  setAttribute(name: string, value: string): void;
  remove(): void;
  append(content: string, options?: { html?: boolean }): void;
  prepend(content: string, options?: { html?: boolean }): void;
}

/** The runtime's rewriter, as the Worker calls it. */
interface Rewriter {
  on(selector: string, handler: { element(el: Handed): void }): Rewriter;
  transform(page: Response): Response;
}

const global = globalThis as { HTMLRewriter?: unknown };

/** A rewriter made as the Worker makes one: from the runtime's global. */
const rewriterOf = (): Rewriter => {
  installRewriter();
  return new (global.HTMLRewriter as new () => Rewriter)();
};

afterEach(() => {
  delete global.HTMLRewriter;
});

const rewrite = async (html: string, rewriter: Rewriter): Promise<string> =>
  rewriter.transform(new Response(html, { status: 201, headers: { "x-kept": "1" } })).text();

describe("the preview's HTML rewriter", { tags: ["sanity"] }, () => {
  test("reads the share page's selectors, and refuses any other", async () => {
    const page =
      '<html><head><meta property="og:title"><meta property="title"><script data-cf-beacon="{}"></script><script></script></head><body></body></html>';
    /** How many elements of the page a selector's handler is handed. */
    const handed = async (selector: string): Promise<number> => {
      let count = 0;
      await rewrite(page, rewriterOf().on(selector, { element: () => void (count += 1) }));
      return count;
    };
    expect(await handed("*")).toBe(7);
    expect(await handed("head")).toBe(1);
    expect(await handed("script[data-cf-beacon]")).toBe(1);
    expect(await handed('meta[property^="og:"]')).toBe(1);
    expect(await handed('meta[property="title"]')).toBe(1);
    for (const bad of ["div > p", ".card", "a[href$='x']", "p, a"])
      expect(() => rewriterOf().on(bad, { element: () => undefined })).toThrow(
        /can't read the selector/,
      );
  });

  test("hands each matching element to its handlers, in the page's order", async () => {
    const seen: string[] = [];
    const html = await rewrite(
      '<html><head><meta name="a" content="1"><meta name="b"></head><body><p id="x">Hi</p><template><i></i></template></body></html>',
      rewriterOf()
        .on("*", {
          element(el) {
            seen.push([...el.attributes].map(([n, v]) => `${n}=${v}`).join(" "));
          },
        })
        .on('meta[name="a"]', {
          element(el) {
            el.setAttribute("content", "2");
            el.setAttribute("data-new", "y");
          },
        })
        .on("p", {
          element(el) {
            el.prepend("<b>raw</b> ");
            el.append("<em>more</em>", { html: true });
          },
        }),
    );
    expect(seen).toEqual(["", "", "name=a content=1", "name=b", "", "id=x", "", ""]);
    expect(html).toContain('<meta name="a" content="2" data-new="y">');
    expect(html).toContain('<p id="x">&lt;b&gt;raw&lt;/b&gt; Hi<em>more</em></p>');
  });

  test("a removed element, and everything in it, is handed to no later handler", async () => {
    const after: string[] = [];
    const html = await rewrite(
      "<html><head><title>T</title></head><body><div><span>in</span></div><p>kept</p></body></html>",
      rewriterOf()
        .on("div", {
          element(el) {
            el.remove();
          },
        })
        .on("div", {
          element() {
            after.push("div");
          },
        })
        .on("span", {
          element() {
            after.push("span");
          },
        }),
    );
    expect(after).toEqual([]);
    expect(html).not.toContain("<div>");
    expect(html).toContain("<p>kept</p>");
  });

  test("an element taken out twice takes no other with it, and a handler that fails ends the answer", async () => {
    const html = await rewrite(
      "<html><head></head><body><div>gone</div><p>kept</p></body></html>",
      rewriterOf().on("div", {
        element(el) {
          el.remove();
          el.remove();
        },
      }),
    );
    expect(html).not.toContain("gone");
    expect(html).toContain("<p>kept</p>");
    const failing = rewriterOf()
      .on("p", {
        element() {
          throw new Error("the handler broke");
        },
      })
      .transform(new Response("<p></p>"));
    await expect(failing.text()).rejects.toThrow("the handler broke");
  });

  test("keeps the page's status and headers", () => {
    const res = rewriterOf().transform(
      new Response("<p></p>", { status: 201, headers: { "x-kept": "1", "content-length": "7" } }),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("x-kept")).toBe("1");
    // The body's length changes with it, so the old one is not passed on.
    expect(res.headers.get("content-length")).toBeNull();
  });
});

describe("where the Worker finds it", { tags: ["smoke"] }, () => {
  test("put in place when the runtime's isn't there, and never over it", () => {
    installRewriter();
    expect(global.HTMLRewriter).toBeTypeOf("function");
    const runtime = { runtime: true };
    global.HTMLRewriter = runtime;
    installRewriter();
    expect(global.HTMLRewriter).toBe(runtime);
  });
});
