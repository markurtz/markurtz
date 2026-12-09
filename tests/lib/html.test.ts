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
    for (const to of ["", "studio/", "blog/feed.xml", "favicon.svg"]) {
      expect(ctx.href(to).startsWith("/")).toBe(false);
      expect(ctx.asset(to).startsWith("/")).toBe(false);
    }
  });

  test("a placeholder photo shows the placeholder, and a local photo its imported file", () => {
    const ctx = pageContext("studio/");
    expect(ctx.src("amalfi-1")).toMatch(/placeholder(\.[\w-]+)?\.svg/);
    expect(ctx.src("avatar")).toMatch(/avatar(\.[\w-]+)?\.webp/);
  });

  test("throws on an image or film that media.yaml does not list", () => {
    const ctx = pageContext("");
    expect(() => ctx.src("no-such-photo")).toThrow(/no-such-photo/);
    expect(() => ctx.film("no-such-film")).toThrow(/media\.yaml/);
  });
});
