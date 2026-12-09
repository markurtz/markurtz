// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { describe, expect, test } from "vitest";
import { pageContext } from "../../src/lib/html";

describe("pageContext @smoke", () => {
  test.each([
    ["", "", "./", "professional/"],
    ["professional/", "../", "../", "../professional/"],
    ["studio/antarctica-2024/2/", "../../../", "../../../", "../../../professional/"],
    [
      "embed/studio/antarctica-2024/film/",
      "../../../../",
      "../../../../",
      "../../../../professional/",
    ],
  ])("links from %j are relative", (path, root, home, professional) => {
    const ctx = pageContext(path);
    expect(ctx.root).toBe(root);
    expect(ctx.href("")).toBe(home);
    expect(ctx.href("professional/")).toBe(professional);
  });

  test("keeps external links, fragments and queries working", () => {
    const ctx = pageContext("");
    expect(ctx.href("https://github.com/markurtz")).toBe("https://github.com/markurtz");
    expect(ctx.href("#report")).toBe("#report");
    expect(ctx.href("?kind=talk")).toBe("./?kind=talk");
  });

  test("never writes a root-relative link", () => {
    const ctx = pageContext("workshop/builds/");
    for (const to of ["", "studio/", "blog/feed.xml", "media/art/mark/mark.svg"]) {
      expect(ctx.href(to).startsWith("/")).toBe(false);
      expect(ctx.asset(to).startsWith("/")).toBe(false);
    }
  });

  test("images reserve their space and load lazily unless they are the page's main image", () => {
    const ctx = pageContext("studio/");
    const lazy = ctx.img("avatar", { alt: "Mark" });
    expect(lazy).toMatch(/width="\d+" height="\d+"/);
    expect(lazy).toContain('loading="lazy"');
    expect(lazy).toContain('alt="Mark"');
    expect(lazy).toContain('src="../media/avatar-400.webp"');
    expect(ctx.img("avatar", { priority: true })).toContain('fetchpriority="high"');
  });

  test("throws on an image or film that media.yaml does not list", () => {
    const ctx = pageContext("");
    expect(() => ctx.img("no-such-photo")).toThrow(/no-such-photo/);
    expect(() => ctx.film("no-such-film")).toThrow(/media\.yaml/);
  });
});
