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

/** A page's first host's mark: "1" once its still shows. */
const still = (root: HTMLElement): string | undefined =>
  root.querySelector<HTMLElement>("[data-page-art]")?.dataset["pageArtReady"];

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

  test("a host whose subject has no drawing shows its still rather than a blank", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const root = page('<div data-page-art="nowhere"></div>');
    await initArt(root);
    expect(root.querySelector<HTMLElement>("[data-page-art]")?.dataset["pageArtReady"]).toBe("1");
  });

  test("a load that fails shows every host's still, and a page brought in meanwhile waits", async () => {
    vi.resetModules();
    const loads: ((error: Error) => void)[] = [];
    vi.doMock("../../../../src/scripts/art/art-subjects", () => ({
      withScript: (subjects: string[]) => subjects,
      loadSubjects: async () =>
        new Promise<void>((_, reject) => {
          loads.push(reject);
        }),
    }));
    try {
      const fresh = await import("../../../../src/scripts/art");
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      const first = page('<div data-page-art="blog"></div>');
      const next = page('<div data-page-art="studio"></div>');
      const last = page('<div data-page-art="lab"></div>');
      const loadingFirst = fresh.initArt(first);
      const loadingNext = fresh.initArt(next);
      const loadingLast = fresh.initArt(last);
      await vi.waitFor(() => expect(loads).toHaveLength(1));
      // The page swaps while the runtime loads: its new host is not this load's to give up on.
      const swapped = first.querySelector("[data-page-art]") as HTMLElement;
      first.innerHTML = '<div data-page-art="studio"></div>';
      loads[0]?.(new Error("offline"));
      await expect(loadingFirst).rejects.toThrow("offline");
      expect(swapped.dataset["pageArtReady"]).toBe("1");
      expect(still(first)).toBeUndefined();
      // The pages that came in during the load try again one at a time, after it.
      await vi.waitFor(() => expect(loads).toHaveLength(2));
      await new Promise((r) => setTimeout(r, 10));
      expect(loads).toHaveLength(2);
      loads[1]?.(new Error("still offline"));
      await expect(loadingNext).rejects.toThrow("still offline");
      expect(still(next)).toBe("1");
      await vi.waitFor(() => expect(loads).toHaveLength(3));
      loads[2]?.(new Error("offline again"));
      await expect(loadingLast).rejects.toThrow("offline again");
      expect(still(last)).toBe("1");
    } finally {
      vi.doUnmock("../../../../src/scripts/art/art-subjects");
      vi.resetModules();
    }
  });

  test("loads nothing on a page without art", async () => {
    await initArt(page("<p>No art here.</p>"));
    expect("PageArt" in window).toBe(false);
  });
});
