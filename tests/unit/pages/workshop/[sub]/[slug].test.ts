// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A Workshop project's pages (pages map row 6): a build and a design link to each other, and
// missing facts are hidden.
import { describe, expect, test } from "vitest";
import { hasRoute, renderRoute } from "../../../../support/pages";

const FILE = "workshop/[sub]/[slug].astro";

describe("workshop/[sub]/[slug].astro", { tags: ["sanity"] }, () => {
  test("a project with a build and a design has a page in each, and they link to each other", async () => {
    const build = (await renderRoute(FILE, { sub: "builds", slug: "kitchen-table" })).body;
    const design = (await renderRoute(FILE, { sub: "designs", slug: "kitchen-table" })).body;
    expect(build).toContain('workshop/designs/kitchen-table/">See the design');
    expect(build).toContain("How I built it");
    expect(design).toContain('workshop/builds/kitchen-table/">See the build');
    expect(design).toContain("Free download, coming soon");
    expect(await hasRoute(FILE, { sub: "designs", slug: "pet-shelf" })).toBe(false);
  });

  test("missing project facts are hidden", async () => {
    const { body } = await renderRoute(FILE, { sub: "builds", slug: "couches" });
    expect(body).not.toContain(">Materials<");
    expect(body).not.toContain(">Cost<");
  });
});
