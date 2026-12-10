// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Embed pages (pages map row 9, 0.1.0 N-157): every one is noindex and links back to its item.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../../support/pages";

const FILE = "embed/studio/[slug]/[which].astro";

describe("embed/studio/[slug]/[which].astro", { tags: ["sanity"] }, () => {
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
      expect(body).toContain(`/studio/${r.params["slug"]}/${r.params["which"]}/"`);
    }
  });
});
