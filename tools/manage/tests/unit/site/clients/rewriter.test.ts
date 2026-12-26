// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Workers runtime's HTML rewriter as the preview gives it here: the share page's selectors,
// its element calls, and nothing it can't read.
import { afterEach, describe, expect, test } from "vitest";
import {
  installRewriter,
  NodeRewriter,
  selectorOf,
} from "../../../../src/site/clients/rewriter.ts";

const rewrite = async (html: string, rewriter: NodeRewriter): Promise<string> =>
  rewriter.transform(new Response(html, { status: 201, headers: { "x-kept": "1" } })).text();

describe("the preview's HTML rewriter", { tags: ["sanity"] }, () => {
  test("reads the share page's selectors, and refuses any other", () => {
    expect(selectorOf("*")).toEqual({ tag: undefined });
    expect(selectorOf("head")).toEqual({ tag: "head" });
    expect(selectorOf("script[data-cf-beacon]")).toEqual({
      tag: "script",
      attr: { name: "data-cf-beacon" },
    });
    expect(selectorOf('meta[property^="og:"]')).toEqual({
      tag: "meta",
      attr: { name: "property", op: "^=", value: "og:" },
    });
    for (const bad of ["div > p", ".card", "a[href$='x']", "p, a"])
      expect(() => selectorOf(bad)).toThrow(/can't read the selector/);
  });

  test("hands each matching element to its handlers, in the page's order", async () => {
    const seen: string[] = [];
    const html = await rewrite(
      '<html><head><meta name="a" content="1"><meta name="b"></head><body><p id="x">Hi</p><template><i></i></template></body></html>',
      new NodeRewriter()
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
      new NodeRewriter()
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
      new NodeRewriter().on("div", {
        element(el) {
          el.remove();
          el.remove();
        },
      }),
    );
    expect(html).not.toContain("gone");
    expect(html).toContain("<p>kept</p>");
    const failing = new NodeRewriter()
      .on("p", {
        element() {
          throw new Error("the handler broke");
        },
      })
      .transform(new Response("<p></p>"));
    await expect(failing.text()).rejects.toThrow("the handler broke");
  });

  test("keeps the page's status and headers", () => {
    const res = new NodeRewriter().transform(
      new Response("<p></p>", { status: 201, headers: { "x-kept": "1", "content-length": "7" } }),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("x-kept")).toBe("1");
    // The body's length changes with it, so the old one is not passed on.
    expect(res.headers.get("content-length")).toBeNull();
  });
});

describe("where the Worker finds it", { tags: ["smoke"] }, () => {
  const global = globalThis as { HTMLRewriter?: unknown };
  afterEach(() => {
    delete global.HTMLRewriter;
  });

  test("put in place when the runtime's isn't there, and never over it", () => {
    delete global.HTMLRewriter;
    installRewriter();
    expect(global.HTMLRewriter).toBe(NodeRewriter);
    const runtime = { runtime: true };
    global.HTMLRewriter = runtime;
    installRewriter();
    expect(global.HTMLRewriter).toBe(runtime);
  });
});
