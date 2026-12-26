// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Which pages use gear from Toolkit: every album with a camera Toolkit lists, and nothing else
// unless its file names gear.
import { describe, expect, test } from "vitest";
import { content, recipes, workPath } from "../../../src/lib/content";
import { gearUse, gearUses } from "../../../src/lib/gear";

describe("gearUses", { tags: ["sanity"] }, () => {
  test("an album uses the cameras, lenses and editor its facts name, and its photos' software", () => {
    expect(gearUse("studio/albums/antarctica/")).toEqual({
      path: "studio/albums/antarctica/",
      title: content.studio.find((s) => s.slug === "antarctica")?.title,
      gear: [
        { name: "EOS R8", card: "cameras", id: "cameras-eos-r8", past: true },
        {
          name: "RF24-240mm F4-6.3 IS USM",
          card: "lenses",
          id: "lenses-rf24-240mm-f4-6-3-is-usm",
          past: false,
        },
        {
          name: "Adobe Lightroom",
          card: "editing-and-prints",
          id: "editing-and-prints-adobe-lightroom",
          past: false,
        },
        {
          name: "Adobe Photoshop",
          card: "editing-and-prints",
          id: "editing-and-prints-adobe-photoshop",
          past: false,
        },
      ],
    });
  });

  test("every use names some gear, and each comes from a project, recipe or album that names it", () => {
    const paths = new Set([
      ...content.projects.filter((w) => w.gear.length > 0).map((w) => `lab/projects/${w.slug}/`),
      ...recipes.filter((r) => r.gear.length > 0).map((r) => `lab/recipes/${r.slug}/`),
      ...content.studio.map(workPath),
    ]);
    for (const u of gearUses) {
      expect(u.gear.length).toBeGreaterThan(0);
      expect(paths.has(u.path)).toBe(true);
    }
    expect(gearUse("lab/projects/nothing/")).toBeUndefined();
  });
});
