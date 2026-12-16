// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { afterEach, describe, expect, test, vi, type Mock } from "vitest";
import { artSubjects, initArt, tabArt } from "../../../../src/scripts/art";
import { withScript } from "../../../../src/scripts/art/art-subjects";

const page = (html: string): HTMLElement => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A runtime that has already loaded, measuring only the given subjects (none: no table). */
const loaded = (subjects?: Record<string, string>): Mock<() => void> => {
  const init = vi.fn<() => void>();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("PageArt", { init });
  if (subjects) vi.stubGlobal("SUBJ", subjects);
  return init;
};

describe("the art loader", { tags: ["sanity"] }, () => {
  test("finds each subject a page shows once, in page order", () => {
    const root = page(
      '<div data-page-art="blog"></div><div data-page-art="studio"></div><div data-page-art="blog"></div>',
    );
    expect(artSubjects(root)).toEqual(["blog", "studio"]);
  });

  test("keeps only subjects with a script, and loads nothing when none has one", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(withScript(["blog", "nowhere", "talk-mic"])).toEqual(["blog", "talk-mic"]);
    await initArt(page('<div data-page-art="nowhere"></div>'));
    expect("Field2" in window).toBe(false);
  });

  test("loads nothing for a visitor who asked for less motion: the stills stay", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await initArt(page('<div data-page-art="blog"></div>'));
    expect("PageArt" in window).toBe(false);
    expect("Field2" in window).toBe(false);
  });

  test("reads the drawings a tab band names for its other pages", () => {
    const root = page('<nav data-tab-art="research speaking"></nav><nav></nav>');
    expect(tabArt(root)).toEqual(["research", "speaking"]);
  });

  test("a page brought in later: the runtime looks again, and hosts it never measured stay still", async () => {
    const init = loaded({ blog: "<g/>" });
    const root = page('<div data-page-art="blog"></div><div data-page-art="studio"></div>');
    await initArt(root);
    expect(init).toHaveBeenCalledOnce();
    const [blog, studio] = [...root.querySelectorAll<HTMLElement>("[data-page-art]")];
    expect(blog?.dataset["pageArtReady"]).toBeUndefined();
    expect(studio?.dataset["pageArtReady"]).toBe("1");
  });

  test("a runtime with no subjects measured leaves every host still", async () => {
    const init = loaded();
    const root = page('<div data-page-art="blog"></div>');
    await initArt(root);
    expect(init).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLElement>("[data-page-art]")?.dataset["pageArtReady"]).toBe("1");
  });

  test("loads nothing on a page without art", async () => {
    await initArt(page("<p>No art here.</p>"));
    expect("PageArt" in window).toBe(false);
  });
});
