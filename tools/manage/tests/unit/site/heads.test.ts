// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The toolbar's head, kept from each page the site draws and put into a failing page that has none.
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, test } from "vitest";
import { headsOf } from "../../../src/site/heads.ts";
import { PROBLEM_MARK } from "../../../src/site/keys.ts";

/** The head a page the site draws has. */
const TOOLBAR =
  '<script type="module" src="/@vite/client"></script>' +
  '<script type="module" src="/@id/astro/runtime/client/dev-toolbar/entrypoint.js"></script>' +
  '<script>window.__astro_dev_toolbar__ = {"root":"/site/"}</script>' +
  '<script type="module" src="/@id/astro:scripts/page.js"></script>';
const GOOD = `<!DOCTYPE html><html><head><title>Desk</title>${TOOLBAR}</head><body>Desk</body></html>`;
const PROBLEM =
  '<!doctype html><html lang="en"><title>Content problem</title><pre>No such saw</pre></html>';

/** What marks a page as failing. */
const MARK = `<meta name="${PROBLEM_MARK}">`;

/** An answer as the dev server's would take it: headers, a status, and what is written. */
class Answer {
  statusCode = 200;
  headersSent = false;
  readonly headers = new Map<string, string>();
  readonly out: Buffer[] = [];
  head: [number, Record<string, string>] | undefined;
  setHeader(name: string, value: string | number): this {
    this.headers.set(name.toLowerCase(), String(value));
    return this;
  }
  getHeader(name: string): string | undefined {
    return this.headers.get(name.toLowerCase());
  }
  removeHeader(name: string): void {
    this.headers.delete(name.toLowerCase());
  }
  writeHead(status: number, ...rest: unknown[]): this {
    this.statusCode = status;
    const headers = rest.find((r) => typeof r === "object") as Record<string, string> | undefined;
    for (const [k, v] of Object.entries(headers ?? {})) this.setHeader(k, [v].flat().join(", "));
    this.headSent();
    return this;
  }
  private headSent(): void {
    this.headersSent = true;
  }
  write(chunk: unknown, ...rest: unknown[]): boolean {
    this.headSent();
    this.out.push(Buffer.from(chunk as string));
    const done = rest.find((r) => typeof r === "function") as (() => void) | undefined;
    done?.();
    return true;
  }
  end(chunk?: unknown, ...rest: unknown[]): this {
    // As Node's own end does: what it is given goes out as is, not through write.
    this.headSent();
    if (chunk !== undefined && typeof chunk !== "function")
      this.out.push(Buffer.from(chunk as string));
    const done = [chunk, ...rest].find((r) => typeof r === "function") as (() => void) | undefined;
    done?.();
    return this;
  }
  get text(): string {
    return Buffer.concat(this.out).toString("utf8");
  }
}

/** The middleware in front of a site that answers each address its own way. */
const serve = (
  answers: Record<string, (res: ServerResponse) => void>,
  inline = "held()",
): ((path: string, method?: string) => [number, string, string | undefined]) => {
  const heads = headsOf(inline);
  return (path, method = "GET") => {
    const res = new Answer();
    const req = { url: path, method } as IncomingMessage;
    heads(req, res as unknown as ServerResponse, () =>
      answers[path]?.(res as unknown as ServerResponse),
    );
    const length = res.getHeader("content-length");
    if (length !== undefined) expect(length).toBe(String(Buffer.byteLength(res.text)));
    return [res.statusCode, res.text, res.getHeader("content-type")];
  };
};

/** Answers with a page of HTML. */
const html =
  (page: string, status = 200) =>
  (res: ServerResponse): void => {
    res.setHeader("content-type", "text/html");
    res.statusCode = status;
    res.end(page);
  };

describe("the toolbar on a page the site can't draw", { tags: ["sanity"] }, () => {
  test("takes the toolbar's head whole from a page, or none", () => {
    const answers = {
      "/part/": html(GOOD.replace('<script type="module" src="/@vite/client"></script>', "")),
      "/good/": html(GOOD),
      "/bad/": html("Internal error", 500),
    };
    const ask = serve(answers);
    // One with a part of it missing gives none.
    ask("/part/");
    expect(ask("/bad/")[1]).toBe("Internal error");
    ask("/good/");
    const head = `<script>held()</script>${TOOLBAR}`;
    expect(ask("/bad/")[1]).toBe(`${MARK}${head}Internal error`);
    // With no script of the integration's own, the toolbar's alone.
    const plain = serve(answers, "");
    plain("/good/");
    expect(plain("/bad/")[1]).toBe(`${MARK}${TOOLBAR}Internal error`);
  });

  test("puts it into a failing page's head, its html, or its start, marked; never twice", () => {
    const pages = {
      "/head/": "<html><head><title>x</title></head></html>",
      "/html/": PROBLEM,
      "/has/": GOOD,
    };
    const ask = serve({
      "/good/": (res) => {
        res.setHeader("content-type", "text/html");
        res.end(GOOD);
      },
      ...Object.fromEntries(
        Object.entries(pages).map(([path, page]) => [
          path,
          (res: ServerResponse) => {
            res.setHeader("content-type", "text/html");
            res.statusCode = 500;
            res.end(page);
          },
        ]),
      ),
    });
    ask("/good/");
    const head = `${MARK}<script>held()</script>${TOOLBAR}`;
    expect(ask("/head/")[1]).toBe(`<html><head><title>x</title>${head}</head></html>`);
    expect(ask("/html/")[1]).toBe(
      PROBLEM.replace('<html lang="en">', `<html lang="en"><head>${head}</head>`),
    );
    expect(ask("/has/")[1]).toBe(GOOD);
  });

  test("keeps the head of each page drawn and gives it to a failing page after", async () => {
    const ask = serve({
      // A failing page before any page was drawn is left as it is.
      "/early/": (res) => {
        res.statusCode = 500;
        res.setHeader("content-type", "text/html");
        res.end(PROBLEM);
      },
      // Drawn in pieces, with its status and headers written first.
      "/good/": (res) => {
        res.writeHead(200, { "Content-Type": "text/html", "Content-Length": "1" });
        res.write(Buffer.from(GOOD.slice(0, 40)));
        res.write(GOOD.slice(40, 80), "utf8", () => undefined);
        res.write(GOOD.slice(80), () => undefined);
        res.end();
      },
      "/bad/": (res) => {
        res.writeHead(500, "Problem", { "content-type": "text/html; charset=utf-8" });
        res.end(PROBLEM, () => undefined);
      },
      // A page drawn with no toolbar of its own leaves the head kept.
      "/bare/": (res) => {
        res.setHeader("content-type", "text/html");
        res.end("<html><body>Bare</body></html>");
      },
      "/worse/": (res) => {
        res.setHeader("content-type", "text/html");
        res.writeHead(502);
        res.end(PROBLEM);
      },
      "/data/": (res) => {
        res.writeHead(500, { "content-type": "application/json" });
        res.write("{");
        res.end("}");
      },
      "/plain/": (res) => {
        res.writeHead(404);
        res.end("gone");
      },
    });
    expect(ask("/early/")).toEqual([500, PROBLEM, "text/html"]);
    expect(ask("/good/")).toEqual([200, GOOD, "text/html"]);
    const [status, page] = ask("/bad/");
    expect(status).toBe(500);
    expect(page).toContain(`<meta name="${PROBLEM_MARK}"><script>held()</script>${TOOLBAR}`);
    expect(page).toContain("<pre>No such saw</pre>");
    expect(ask("/bare/")[1]).toBe("<html><body>Bare</body></html>");
    expect(ask("/worse/")[1]).toContain(TOOLBAR);
    // Nothing else is touched: other answers, and asks that aren't GETs.
    expect(ask("/data/")).toEqual([500, "{}", "application/json"]);
    expect(ask("/plain/")[1]).toBe("gone");
    expect(ask("/bad/", "POST")[1]).toBe(PROBLEM);
  });

  test("a page that isn't there gets the toolbar with no mark, and gives no head; nor does a redirect", () => {
    const ask = serve({
      "/good/": (res) => {
        res.setHeader("content-type", "text/html");
        res.end(GOOD);
      },
      "/moved/": (res) => {
        res.writeHead(302, { "content-type": "text/html", location: "/good/" });
        res.end(GOOD.replace("held()", "moved()").replace('"/site/"', '"/moved/"'));
      },
      "/gone/": (res) => {
        res.writeHead(404, { "content-type": "text/html" });
        res.end("<html><head></head><body>Not found</body></html>");
      },
    });
    ask("/good/");
    ask("/moved/");
    const [status, page] = ask("/gone/");
    expect(status).toBe(404);
    expect(page).toContain(TOOLBAR);
    expect(page).not.toContain("/moved/");
    expect(page).not.toContain(PROBLEM_MARK);
  });

  test("the final length replaces one set before, with headers given as lists, and the caller's are left as given", () => {
    const given = { "Content-Type": "text/html", "Content-Length": "1" };
    const ask = serve({
      "/good/": (res) => {
        res.setHeader("content-type", "text/html");
        res.end(GOOD);
      },
      // A length set first, for the text before the toolbar went in.
      "/set/": (res) => {
        res.setHeader("content-type", "text/html");
        res.setHeader("content-length", Buffer.byteLength(PROBLEM));
        res.writeHead(500);
        res.end(PROBLEM);
      },
      "/object/": (res) => {
        res.writeHead(500, given);
        res.end(PROBLEM);
      },
      // Node's own lists: names and values in turn, and pairs.
      "/turns/": (res) => {
        res.writeHead(500, [
          "Content-Type",
          "text/html",
          "Content-Length",
          "1",
          "X-A",
          "1",
          "X-A",
          "2",
        ] as never);
        res.end(PROBLEM);
      },
      "/pairs/": (res) => {
        res.writeHead(500, [
          ["content-type", "text/html"],
          ["content-length", "1"],
        ] as never);
        res.end(PROBLEM);
      },
      // A compressed page isn't text: it passes as it is.
      "/packed/": (res) => {
        res.writeHead(500, { "content-type": "text/html", "content-encoding": "gzip" });
        res.end(PROBLEM);
      },
      "/packed-set/": (res) => {
        res.setHeader("content-type", "text/html");
        res.setHeader("content-encoding", "br");
        res.statusCode = 500;
        res.end(PROBLEM);
      },
    });
    ask("/good/");
    // serve() itself checks each answer's length against its text.
    for (const path of ["/set/", "/object/", "/turns/", "/pairs/"])
      expect(ask(path)[1]).toContain(TOOLBAR);
    expect(given).toEqual({ "Content-Type": "text/html", "Content-Length": "1" });
    expect(ask("/packed/")[1]).toBe(PROBLEM);
    expect(ask("/packed-set/")[1]).toBe(PROBLEM);
  });
});
