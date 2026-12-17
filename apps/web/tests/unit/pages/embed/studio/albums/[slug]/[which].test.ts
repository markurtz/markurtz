// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Embed pages: every one is noindex and links back to its item.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../../../helpers/pages";
import { MEDIA_BASE } from "../../../../../../../src/lib/config";
import { EMBED_STYLE } from "../../../../../../../src/lib/layout";

const FILE = "embed/studio/albums/[slug]/[which].astro";

describe("embed/studio/albums/[slug]/[which].astro", { tags: ["sanity"] }, () => {
  test("every embed shows its photo or film, is noindex and links back to its item's page", async () => {
    const routes = await routesOf(FILE);
    expect(routes.length).toBeGreaterThan(0);
    const pages = await Promise.all(
      routes.map((r) => renderRoute(FILE, r.params as Record<string, string>)),
    );
    for (const [i, r] of routes.entries()) {
      const { body, head } = pages[i] ?? { body: "", head: "" };
      expect(body).toMatch(/<(img|video)\b/);
      expect(head).toContain('<meta name="robots" content="noindex">');
      expect(body).toContain(`/studio/albums/${r.params["slug"]}/${r.params["which"]}/"`);
    }
  });

  test("its CSP lets images and films come only from this site, the media host and YouTube's thumbnails", async () => {
    const [first] = await routesOf(FILE);
    const { head } = await renderRoute(FILE, first?.params as Record<string, string>);
    const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(head)?.[1] ?? "";
    const media = new URL(MEDIA_BASE).origin;
    const sources = (name: string): string[] =>
      (csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "").split(" ").slice(1);
    expect(sources("img-src")).toEqual(["'self'", "data:", "https://i.ytimg.com", media]);
    expect(sources("media-src")).toEqual(["'self'", media]);
    expect(csp).not.toMatch(/\shttps:(;|\s|$)/);
  });

  test("its linked stylesheet clips the blurred preview to the frame and shows keyboard focus on the credit", async () => {
    const [first] = await routesOf(FILE);
    const { head } = await renderRoute(FILE, first?.params as Record<string, string>);
    expect(head).toMatch(/<link rel="stylesheet" href="[^"]*\/embed\/style\.css"/);
    expect(head).not.toContain("<style");
    expect(EMBED_STYLE).toMatch(/main\{[^}]*overflow:hidden/);
    expect(EMBED_STYLE).toMatch(/main \.pic-blur\{[^}]*object-fit:cover/);
    expect(EMBED_STYLE).toMatch(/\.cr:focus-visible\{[^}]*outline:/);
  });
});
