// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { afterEach, describe, expect, test, vi, type Mock } from "vitest";
import { initArt } from "../../../../src/scripts/art";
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

/** A runtime that has already loaded, with only the given subjects' scripts (none: no table). */
const loaded = (subjects?: Record<string, string>): Mock<(root?: ParentNode) => void> => {
  const init = vi.fn<(root?: ParentNode) => void>();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("PageArt", { init });
  if (subjects) vi.stubGlobal("ART_DRAWINGS", subjects);
  return init;
};

describe("the art loader", { tags: ["sanity"] }, () => {
  test("asks for each subject a page shows once, in page order", async () => {
    vi.resetModules();
    const asked: string[][] = [];
    vi.doMock("../../../../src/scripts/art/art-subjects", () => ({
      withScript: (subjects: string[]) => subjects,
      loadSubjects: async (subjects: string[]) => void asked.push(subjects),
    }));
    try {
      const fresh = await import("../../../../src/scripts/art");
      loaded({});
      await fresh.initArt(
        page(
          '<div data-page-art="blog"></div><div data-page-art="studio"></div><div data-page-art="blog"></div>',
        ),
      );
      expect(asked).toEqual([["blog", "studio"]]);
    } finally {
      vi.doUnmock("../../../../src/scripts/art/art-subjects");
      vi.resetModules();
    }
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

  test("a page brought in later loads the drawings no earlier page showed, and the runtime looks at it", async () => {
    vi.resetModules();
    const asked: string[][] = [];
    vi.doMock("../../../../src/scripts/art/art-subjects", () => ({
      withScript: (subjects: string[]) => subjects.filter((k) => k !== "nowhere"),
      loadSubjects: async (subjects: string[]) => {
        asked.push(subjects);
        for (const k of subjects)
          (window as unknown as { ART_DRAWINGS: Record<string, string> }).ART_DRAWINGS[k] = "<g/>";
      },
    }));
    try {
      const fresh = await import("../../../../src/scripts/art");
      const init = loaded({ blog: "<g/>" });
      const root = page(
        '<div data-page-art="blog"></div><div data-page-art="studio"></div><div data-page-art="nowhere"></div>',
      );
      await fresh.initArt(root);
      // Only the drawing that hadn't loaded is asked for; the one with no script keeps its still.
      expect(asked).toEqual([["studio"]]);
      expect(init).toHaveBeenCalledExactlyOnceWith(root);
      expect(
        [...root.querySelectorAll<HTMLElement>("[data-page-art]")].map(
          (el) => el.dataset["pageArtReady"],
        ),
      ).toEqual([undefined, undefined, "1"]);
      // A page with nothing new loads nothing.
      await fresh.initArt(page('<div data-page-art="studio"></div>'));
      expect(asked).toHaveLength(1);
      expect(init).toHaveBeenCalledTimes(2);
    } finally {
      vi.doUnmock("../../../../src/scripts/art/art-subjects");
      vi.resetModules();
    }
  });

  test("a later page's drawing that fails to load keeps its still, and the others still draw", async () => {
    vi.resetModules();
    vi.doMock("../../../../src/scripts/art/art-subjects", () => ({
      withScript: (subjects: string[]) => subjects,
      loadSubjects: async () => {
        throw new Error("offline");
      },
    }));
    try {
      const fresh = await import("../../../../src/scripts/art");
      const init = loaded({ blog: "<g/>" });
      const root = page('<div data-page-art="blog"></div><div data-page-art="studio"></div>');
      await expect(fresh.initArt(root)).rejects.toThrow("offline");
      expect(init).toHaveBeenCalledExactlyOnceWith(root);
      expect(
        [...root.querySelectorAll<HTMLElement>("[data-page-art]")].map(
          (el) => el.dataset["pageArtReady"],
        ),
      ).toEqual([undefined, "1"]);
    } finally {
      vi.doUnmock("../../../../src/scripts/art/art-subjects");
      vi.resetModules();
    }
  });

  test("a runtime with no table of drawings leaves a host with no script its still", async () => {
    const init = loaded();
    const root = page('<div data-page-art="nowhere"></div>');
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
