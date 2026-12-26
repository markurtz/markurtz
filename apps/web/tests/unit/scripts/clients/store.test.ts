// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// What this browser remembers: one entry per gallery, newest first, each forgettable on its own.
import { describe, expect, test, vi } from "vitest";
import { forget, loadSaved, save } from "../../../../src/scripts/clients/store";
import { savedGallery } from "../../../helpers/portal";

/** An in-memory local storage. */
const memoryStore = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string): string | null => data.get(k) ?? null,
    setItem: (k: string, v: string): void => void data.set(k, v),
  };
};

describe("galleries on this browser", { tags: ["sanity"] }, () => {
  test("one entry per gallery, newest first, each forgettable on its own", () => {
    const store = memoryStore();
    expect(save(savedGallery("a"), store)).toBe(true);
    expect(save(savedGallery("b"), store)).toBe(true);
    expect(save(savedGallery("a", "newer"), store)).toBe(false);
    expect(loadSaved(store).map((s) => [s.gallery, s.token])).toEqual([
      ["a", "newer"],
      ["b", "t-b"],
    ]);
    forget("a", store);
    expect(loadSaved(store).map((s) => s.gallery)).toEqual(["b"]);
  });

  test.each([
    ["no date", { date: undefined }],
    ["a count that is words", { count: "12" }],
    ["no cover", { cover: null }],
    ["no title", { title: 7 }],
    ["a place that is not words", { place: 3 }],
  ])("an entry with %s is left out, and the whole ones beside it stay", (_name, wrong) => {
    const store = memoryStore();
    store.data.set(
      "clients.galleries",
      JSON.stringify([savedGallery("a"), { ...savedGallery("b"), ...wrong }, savedGallery("c")]),
    );
    expect(loadSaved(store).map((s) => s.gallery)).toEqual(["a", "c"]);
  });

  test.each(["{not json", '{"a":1}', "[null]"])("%s reads as nothing saved", (text) => {
    const store = memoryStore();
    store.data.set("clients.galleries", text);
    expect(loadSaved(store)).toEqual([]);
  });

  test("storage that refuses a write changes nothing, and nothing counts as saved", () => {
    const full = {
      getItem: (): null => null,
      setItem: (): void => {
        throw new Error("full");
      },
    };
    expect(save(savedGallery("a"), full)).toBe(false);
    expect(() => forget("a", full)).not.toThrow();
  });
});

describe("a browser that blocks storage", { tags: ["regression"] }, () => {
  test("throws on reading it, and nothing here does", () => {
    vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(loadSaved()).toEqual([]);
    expect(save(savedGallery("a"))).toBe(false);
    expect(() => forget("a")).not.toThrow();
    vi.restoreAllMocks();
  });
});
