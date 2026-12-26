// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The built site's Content Security Policies, with no browser: public pages may run the search's
// WebAssembly; the client portal and the shared-link page may not, in their meta element and in
// the one policy the built _headers sends them, worked out as Cloudflare does; and every page,
// the photo embeds among them, says who may frame it.
// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { headersFor } from "../helpers/headers";
import { builtSite, type BuiltPage } from "../helpers/site";

const site = builtSite();
const HEADERS = site.text("_headers");

/** A page's policy from its meta element. */
const metaPolicy = (page: BuiltPage): string =>
  page.doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ??
  "";

/** The one policy the built _headers sends for an address, and who may frame it. */
const sentPolicy = (path: string): string =>
  headersFor(HEADERS, path).get("content-security-policy") ?? "";

/** The same, less who may frame it, which no meta element can say. */
const headerPolicy = (path: string): string =>
  sentPolicy(path).replace(/; frame-ancestors [^;]*$/, "");

/** A built page, which must exist. */
const page = (path: string): BuiltPage => {
  const found = site.pages.get(path);
  if (!found) throw new Error(`no built page at ${path}`);
  return found;
};

const WASM = "'wasm-unsafe-eval'";

/** A policy's sources, by directive. */
type Sources = Map<string, string[]>;
const sources = (policy: string): Sources =>
  new Map(
    policy.split("; ").map((d) => {
      const [name = "", ...from] = d.split(" ");
      return [name, from];
    }),
  );

/** The sources one policy has that another lacks, by directive. */
const only = (a: Sources, b: Sources): Record<string, string[]> =>
  Object.fromEntries(
    [...a]
      .map(([name, from]) => [name, from.filter((x) => !b.get(name)?.includes(x))] as const)
      .filter(([, from]) => from.length > 0),
  );

describe("the private pages' CSP", { tags: ["sanity"] }, () => {
  // The shared-link page is the site's s/ page, which the client Worker serves at /s/<token>
  // with the headers the site sent it.
  test.each([
    ["studio/clients/", "/studio/clients/"],
    ["s/", "/s/"],
    ["s/", "/s/a-token"],
  ])("%s, served at %s, allows no WebAssembly", (path, address) => {
    const meta = metaPolicy(page(path));
    expect(meta).toMatch(/default-src 'self'/);
    expect(meta).not.toContain(WASM);
    expect(headerPolicy(address)).toBe(meta);
  });
});

describe("the public pages' CSP", { tags: ["sanity"] }, () => {
  test.each(["", "studio/", "about/"])("/%s allows the search's WebAssembly", (path) => {
    const meta = metaPolicy(page(path));
    expect(meta).toMatch(new RegExp(`script-src 'self' ${WASM} `));
    expect(headerPolicy(`/${path}`)).toBe(meta);
  });

  test("a private page leaves out the search's WebAssembly and YouTube, and nothing else", () => {
    const open = sources(metaPolicy(page("studio/")));
    const closed = sources(metaPolicy(page("studio/clients/")));
    expect([...open.keys()]).toEqual([...closed.keys()]);
    expect(only(open, closed)).toEqual({
      "script-src": [WASM],
      "img-src": ["https://i.ytimg.com"],
      "frame-src": ["https://www.youtube-nocookie.com"],
    });
    expect(only(closed, open)).toEqual({ "frame-src": ["'none'"] });
  });
});

describe("every page's CSP", { tags: ["regression"] }, () => {
  const PAGES = [...site.pages.values()];
  const EMBEDS = PAGES.filter((p) => p.path.startsWith("embed/"));

  test.each(PAGES.filter((p) => !EMBEDS.includes(p)).map((p) => [p.path || "/", p] as const))(
    "%s is sent the same single policy its meta element carries",
    (_, p) => {
      const sent = headerPolicy(`/${p.path}`);
      expect(sent).toBe(metaPolicy(p));
      expect(sent).not.toContain(", ");
    },
  );

  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s may be framed only if it is an embed",
    (_, p) => {
      expect(sentPolicy(`/${p.path}`)).toMatch(
        p.path.startsWith("embed/") ? /; frame-ancestors \*$/ : /; frame-ancestors 'none'$/,
      );
    },
  );

  // A browser enforces the header's policy and the meta element's both, so an embed's stylesheet
  // must pass the two: it is a file of the site's own, never an inline style.
  test.each(EMBEDS.map((p) => [p.path, p] as const))(
    "%s is sent the public policy, and its own narrower one keeps its stylesheet",
    (_, p) => {
      expect(headerPolicy(`/${p.path}`)).toBe(metaPolicy(page("studio/")));
      expect(metaPolicy(p)).toMatch(/style-src 'self'/);
      expect(p.doc.querySelector("style")).toBeNull();
      expect(p.doc.querySelector('link[rel="stylesheet"]')?.getAttribute("href")).toMatch(
        /embed\/style\.css$/,
      );
    },
  );

  test("the embeds are among them, with their stylesheet", () => {
    expect(EMBEDS.length).toBeGreaterThan(0);
    expect(site.text("embed/style.css")).toContain(".cr{");
  });
});
