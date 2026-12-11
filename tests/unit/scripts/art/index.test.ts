// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { afterEach, describe, expect, test, vi } from "vitest";
import { artSubjects, initArt } from "../../../../src/scripts/art";

const page = (html: string): HTMLElement => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the art loader (N-073)", { tags: ["sanity"] }, () => {
  test("finds each subject a page shows once, in page order", () => {
    const root = page(
      '<div data-page-art="blog"></div><div data-page-art="studio"></div><div data-page-art="blog"></div>',
    );
    expect(artSubjects(root)).toEqual(["blog", "studio"]);
  });

  test("skips a subject with no script", () => {
    expect(artSubjects(page('<div data-page-art="nowhere"></div>'))).toEqual([]);
  });

  test("loads nothing for a visitor who asked for less motion: the stills stay", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await initArt(page('<div data-page-art="blog"></div>'));
    expect("PageArt" in window).toBe(false);
    expect("Field2" in window).toBe(false);
  });

  test("loads nothing on a page without art", async () => {
    await initArt(page("<p>No art here.</p>"));
    expect("PageArt" in window).toBe(false);
  });
});
