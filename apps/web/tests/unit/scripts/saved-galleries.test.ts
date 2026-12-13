// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Your galleries on Studio: drawn from what this browser saved, newest three first with Show all,
// each with Forget, and nothing at all when none is saved.
import { afterEach, describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { initSavedGalleries } from "../../../src/scripts/saved-galleries";
import { save } from "../../../src/scripts/clients/store";
import { savedGallery } from "../../helpers/portal";

const mountStudio = async (): Promise<void> => {
  const { html } = await renderRoute("studio/index.astro");
  document.documentElement.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).documentElement.innerHTML;
  initSavedGalleries();
};

const cards = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-saved-list] [data-gallery]"),
];

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset["galleries"];
});

describe("Your galleries", { tags: ["sanity"] }, () => {
  test("with none saved, the page holds no gallery and keeps only the one line for clients", async () => {
    await mountStudio();
    expect(cards()).toEqual([]);
    expect(document.documentElement.dataset["galleries"]).toBeUndefined();
    expect(document.querySelector("[data-saved-none]")?.textContent?.trim()).toBeTruthy();
  });

  test("shows the newest three, then all with Show all, each opening its own link", async () => {
    for (const name of ["a", "b", "c", "d"]) save({ ...savedGallery(name), token: `tok-${name}` });
    await mountStudio();
    expect(cards()).toHaveLength(3);
    expect(document.documentElement.dataset["galleries"]).toBe("3");
    const all = document.querySelector<HTMLButtonElement>("[data-saved-all]") as HTMLButtonElement;
    expect(all.hidden).toBe(false);
    all.click();
    expect(cards()).toHaveLength(4);
    expect(all.hidden).toBe(true);
    for (const card of cards())
      expect(card.querySelector(".gc-title a")?.getAttribute("href")).toMatch(
        /studio\/clients\/#tok-[a-d]$/,
      );
  });

  test("Forget removes a gallery from this browser only, down to the one line", async () => {
    save(savedGallery("a"));
    await mountStudio();
    document.querySelector<HTMLElement>("[data-saved-list] [data-forget]")?.click();
    expect(cards()).toEqual([]);
    expect(localStorage.getItem("clients.galleries")).toBe("[]");
    expect(document.documentElement.dataset["galleries"]).toBeUndefined();
  });

  test("a cover that can't load goes, leaving the card; a click off Forget forgets nothing", async () => {
    save(savedGallery("a"));
    await mountStudio();
    const img = document.querySelector("[data-saved-list] img") as HTMLImageElement;
    img.dispatchEvent(new Event("error"));
    expect(document.querySelector("[data-saved-list] img")).toBeNull();
    (document.querySelector("[data-saved-list] .saved-count") as HTMLElement).click();
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.querySelector(".saved-count")?.textContent).toBe("4 photos");
  });

  test("a gallery of one photo says so", async () => {
    save({ ...savedGallery("a"), count: 1 });
    await mountStudio();
    expect(cards()[0]?.querySelector(".saved-count")?.textContent).toBe("1 photo");
  });

  test("a page without Your galleries is left alone", () => {
    document.body.innerHTML = "<p>Not Studio</p>";
    expect(() => initSavedGalleries()).not.toThrow();
  });
});
