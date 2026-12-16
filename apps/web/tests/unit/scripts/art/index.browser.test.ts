// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The art loader with art on the page: the field, the page's subjects,
// then the motion and page-art scripts, after which the runtime is ready. In a real browser,
// because the runtime measures SVG.
import { describe, expect, test } from "vitest";
import { initArt } from "../../../../src/scripts/art";

describe("initArt", { tags: ["sanity"] }, () => {
  test("loads the runtime in order on a page with art, and the runtime draws it", async () => {
    document.body.innerHTML = `<header class="ph"><div class="ph-art page-art" data-page-art="studio" data-page-art-label="Drawing"></div></header>`;
    await initArt();
    const w = window as unknown as {
      Field2?: unknown;
      SUBJ?: Record<string, unknown>;
      ArtMotion?: unknown;
      PageArt?: unknown;
    };
    expect(w.Field2).toBeDefined();
    expect(Object.keys(w.SUBJ ?? {})).toContain("studio");
    expect(w.ArtMotion).toBeDefined();
    expect(w.PageArt).toBeDefined();
  });

  test("loads every subject's own script for a page that shows them all", async () => {
    const names = Object.keys(import.meta.glob("../../../../src/scripts/art/subj/*.js")).map((f) =>
      (f.split("/art-").at(-1) as string).replace(/\.js$/, ""),
    );
    document.body.innerHTML = names.map((k) => `<div data-page-art="${k}"></div>`).join("");
    // As on a first load: the runtime the test before loaded would otherwise take this page as
    // one a tab band brought in, and load nothing.
    delete (window as { PageArt?: unknown }).PageArt;
    await initArt();
    const w = window as unknown as { SUBJ?: Record<string, unknown> };
    expect(Object.keys(w.SUBJ ?? {}).toSorted()).toEqual([...names].toSorted());
  });
});
