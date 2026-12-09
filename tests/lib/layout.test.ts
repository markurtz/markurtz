// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { pageContext } from "../../src/lib/html";
import { THEME_SCRIPT, csp, renderPage } from "../../src/lib/layout";

describe("layout @smoke", () => {
  test("the CSP allows the inline theme script by its hash and nothing else inline", () => {
    const hash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
    const policy = csp();
    expect(policy).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-src https://www.youtube-nocookie.com");
  });

  test("a page's head carries the CSP, its canonical and its previews", () => {
    const { head } = renderPage(pageContext("studio/"), {
      title: "Studio",
      body: "<h1>Studio</h1>",
    });
    expect(head).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(head).toMatch(/<link rel="canonical" href="https?:\/\/[^"]+\/studio\/">/);
    expect(head).toContain('<meta property="og:title" content="Studio">');
    expect(head).toContain("banners/studio.png");
    expect(head).toContain(`<script>${THEME_SCRIPT}</script>`);
  });

  test("a noindex page has no canonical", () => {
    const { head } = renderPage(pageContext(""), {
      title: "Gone",
      body: "<h1>Gone</h1>",
      noindex: true,
    });
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(head).not.toContain('rel="canonical"');
  });

  test("a photo page previews its own photo, and a film page its poster", () => {
    const photo = renderPage(pageContext("studio/x/1/"), {
      title: "X",
      body: "<h1>X</h1>",
      image: "avatar",
    }).head;
    expect(photo).toMatch(/og:image" content="[^"]+\/media\/og\/avatar\.jpg"/);
    const film = renderPage(pageContext("studio/x/film/"), {
      title: "X",
      body: "<h1>X</h1>",
      film: { key: "antarctica-film" },
    }).head;
    expect(film).toMatch(/og:image" content="[^"]+\/media\/og\/antarctica-film-poster\.jpg"/);
    // A placeholder film has no MP4 to point og:video at.
    expect(film).not.toContain('og:video" content="');
  });

  test("pages with art load only the art they show", () => {
    const { head, body } = renderPage(pageContext("about/"), {
      title: "About",
      body: '<h1>About</h1><img class="edge-art" src="../media/art/edge/404.svg" width="960" height="440" alt="">',
    });
    expect(body).toContain('data-page-art="404"');
    expect(head).toContain('src="../assets/art/subj/404.js" defer');
    expect(head).not.toContain("subj/home.js");
    expect(
      renderPage(pageContext(""), { title: "Plain", body: "<h1>Plain</h1>" }).head,
    ).not.toContain("page-art.js");
  });

  test("the 404 page gets a base element", () => {
    expect(
      renderPage(pageContext(""), { title: "Missing", body: "<h1>Missing</h1>" }, "/markurtz/")
        .head,
    ).toContain('<base href="/markurtz/">');
  });
});
