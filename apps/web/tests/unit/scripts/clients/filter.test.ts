// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Filters: tags in one facet widen, facets narrow, and only a facet with a choice is offered; then
// the Filter menu on the page, with Share and Download following what is showing.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  facetValues,
  labelPhotos,
  matches,
  noFilters,
} from "../../../../src/scripts/clients/filter";
import { fakeWorker, GALLERY, openPortal, q, visible } from "../../../helpers/portal";

describe("matches", { tags: ["sanity"] }, () => {
  test("tags in one facet widen, different facets narrow, search matches every word", () => {
    labelPhotos(GALLERY, (d) => `Added ${d}`);
    const f = noFilters();
    const ids = (words = ""): string[] =>
      GALLERY.photos.filter((p) => matches(p, f, words)).map((p) => p.id);
    expect(ids()).toEqual(["p1", "p2", "p3", "p4"]);
    // A parent keyword holds what is under it.
    f.who.add("Alex").add("Family");
    expect(ids()).toEqual(["p1", "p3", "p4"]);
    f.what.add("Candid");
    expect(ids()).toEqual(["p1", "p3"]);
    expect(ids("vows")).toEqual(["p3"]);
    expect(ids("garden")).toEqual(["p3"]);
    expect(ids("ceremony alex")).toEqual(["p3"]);
    expect(ids("nowhere")).toEqual([]);
  });
});

describe("facetValues", { tags: ["sanity"] }, () => {
  test("a facet is offered only with two or more values, with how many photos have each", () => {
    const values = facetValues(GALLERY);
    expect([...values.keys()]).toEqual(["who", "what", "scene", "delivery"]);
    expect([...(values.get("who") ?? [])]).toEqual([
      ["Alex", 2],
      ["Sam", 2],
      ["Family", 1],
      ["Family|Alex's parents", 1],
    ]);
    expect([...(values.get("scene") ?? [])]).toEqual([
      ["Getting ready", 2],
      ["Getting ready|Rings", 1],
      ["Ceremony", 2],
      ["Ceremony|Vows", 1],
    ]);
  });
});

const chip = (f: string, v: string): HTMLElement =>
  q(`.cg-pop .chip[data-f="${f}"][data-v="${v}"]`);

describe("the Filter menu", { tags: ["regression"] }, () => {
  test("narrows the photos, and Share and Download follow what is showing", async () => {
    await openPortal(fakeWorker());
    chip("what", "Candid").click();
    expect(visible()).toEqual(["p1", "p3"]);
    chip("scene", "Ceremony").click();
    expect(visible()).toEqual(["p3"]);
    // A nested keyword shows by its own name.
    expect(chip("scene", "Ceremony|Vows").textContent).toBe("Vows 1");
    expect(q("[data-tb-count]").textContent).toContain("1 of 4 photos");
    expect(q("[data-share-view]").textContent).toBe("Share this photo");
    expect(q("[data-download-label]").textContent).toBe("Download 1 photo");
    expect(q("[data-tb-badge]").textContent).toBe("2");
    expect(chip("scene", "Ceremony").getAttribute("aria-pressed")).toBe("true");
    // The last active tag is the scene: removing it widens back to every candid photo.
    const tags = [...document.querySelectorAll<HTMLElement>("[data-tb-active] .chip")];
    expect(tags.at(-1)?.getAttribute("aria-label")).toBe("Remove filter Ceremony");
    tags.at(-1)?.click();
    expect(visible()).toEqual(["p1", "p3"]);
    q("[data-tb-filter] [data-tb-clear]").click();
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(q("[data-download-label]").textContent).toBe("Download all");
  });

  test("names a delivery by its day, and the search finds it", async () => {
    await openPortal(fakeWorker());
    expect(chip("delivery", "2").textContent).toBe("Added Jun 28, 2026 1");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // A failed check before the timers are put back must not leave them faked for the next test.
    onTestFinished(() => void vi.useRealTimers());
    const search = q<HTMLInputElement>("#cg-q");
    search.value = " June ";
    search.dispatchEvent(new Event("input"));
    // The gallery is laid out again once the typing rests, not on each key.
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    vi.advanceTimersByTime(400);
    expect(visible()).toEqual([]);
    expect(q("[data-tb-empty]").hidden).toBe(false);
    search.value = "Jun 2";
    search.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(399);
    search.value = "Jun 28";
    search.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(399);
    expect(visible()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(visible()).toEqual(["p4"]);
    vi.useRealTimers();
    const submit = new Event("submit", { cancelable: true });
    q("[data-tb-search]").dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  test("closes on a click outside it", async () => {
    await openPortal(fakeWorker());
    const menu = q<HTMLDetailsElement>("[data-tb-filter]");
    menu.open = true;
    chip("what", "Candid").click();
    expect(menu.open).toBe(true);
    q("[data-title]").click();
    expect(menu.open).toBe(false);
  });

  test.each([
    ["a client's gallery", "client", true],
    ["a share", "share", true],
  ] as const)("with nothing to choose, it is left out of %s", async (_, kind, hidden) => {
    const gallery = { ...GALLERY, photos: GALLERY.photos.slice(0, 1) };
    await openPortal(fakeWorker({ gallery, kind }), { share: kind === "share" });
    expect(q("[data-tb-filter]").hidden).toBe(hidden);
    expect(q("[data-tb-count]").textContent).toBe("1 photo");
  });
});

describe("the keyboard and the filters", { tags: ["sanity"] }, () => {
  test("goes to the next tag, then to Filter, as each is taken off", async () => {
    await openPortal(fakeWorker());
    q('.cg-pop .chip[data-v="Candid"]').click();
    const alex = q('.cg-pop .chip[data-v="Alex"]');
    alex.focus();
    alex.click();
    expect(document.activeElement).toBe(alex);
    for (const next of ["[data-tb-active] .chip", "[data-tb-filter] summary"]) {
      const tag = q("[data-tb-active] .chip");
      tag.focus();
      tag.click();
      expect(document.activeElement).toBe(q(next));
    }
  });

  test("Escape closes the menu and goes back to its button; another key doesn't", async () => {
    await openPortal(fakeWorker());
    const menu = q<HTMLDetailsElement>("[data-tb-filter]");
    const press = (key: string) =>
      menu.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    press("Escape");
    menu.open = true;
    press("a");
    expect(menu.open).toBe(true);
    press("Escape");
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(q("[data-tb-filter] summary"));
  });

  test("a search with no match offers nothing to share or download", async () => {
    await openPortal(fakeWorker());
    const search = q<HTMLInputElement>("#cg-q");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // A failed check before the timers are put back must not leave them faked for the next test.
    onTestFinished(() => void vi.useRealTimers());
    search.value = "nothing like this";
    search.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(400);
    vi.useRealTimers();
    expect(q("[data-share-view]").hidden).toBe(true);
    expect(q("[data-download-view]").hidden).toBe(true);
    q("[data-tb-empty] [data-tb-clear]").click();
    expect(q("[data-share-view]").hidden).toBe(false);
    expect(q("[data-download-view]").hidden).toBe(false);
  });
});
