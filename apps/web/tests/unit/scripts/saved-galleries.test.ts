// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Your client galleries on Studio: drawn from what this browser saved, newest three first with
// Show all, each marked as a client gallery and each with Forget, one Forget for them all, a
// gallery whose link no longer opens dropped, and nothing at all when none is saved.
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { initSavedGalleries } from "../../../src/scripts/saved-galleries";
import { save, type Saved } from "../../../src/scripts/clients/store";
import { savedGallery } from "../../helpers/portal";

/** Every saved link still opens. */
const allOpen = async (): Promise<boolean> => true;

/** Studio, with its block drawn; `opens` stands in for the client server's answer on each link. */
const mountStudio = async (
  opens: ((s: Saved) => Promise<boolean>) | "server" = allOpen,
): Promise<void> => {
  const { html } = await renderRoute("studio/index.astro");
  document.documentElement.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).documentElement.innerHTML;
  await (opens === "server" ? initSavedGalleries() : initSavedGalleries(opens));
};

const cards = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-saved-list] [data-saved-gallery]"),
];

/** The cards' titles, in order. */
const titles = (): (string | null | undefined)[] =>
  cards().map((card) => card.querySelector(".gc-title a")?.textContent);

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
  delete document.documentElement.dataset["galleries"];
});

describe("Your client galleries", { tags: ["sanity"] }, () => {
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

  test("the block comes first on Studio, under its heading, and each card is marked a client gallery", async () => {
    save(savedGallery("a"));
    await mountStudio();
    const block = document.querySelector("[data-saved-gals]") as HTMLElement;
    expect(block.querySelector("h2")?.textContent?.trim()).toBe("Your client galleries");
    expect(block.querySelector(".saved-note")?.textContent).toContain(
      "Private · Shown only on this device",
    );
    // Above the pinned albums and the timeline.
    const list = document.querySelector("[data-list]") as HTMLElement;
    expect(block.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const mark = cards()[0]?.querySelector(".saved-lock") as HTMLElement;
    expect(mark.textContent?.trim()).toBe("Client gallery");
    expect(mark.querySelector("svg")).not.toBeNull();
  });

  test("the built page names no gallery: the cards come from this browser alone", async () => {
    const { html } = await renderRoute("studio/index.astro");
    save({ ...savedGallery("a"), title: "Alex and Sam" });
    expect(html).not.toContain("Alex and Sam");
    await mountStudio();
    expect(cards()[0]?.querySelector(".gc-title a")?.textContent).toBe("Alex and Sam");
  });

  test("the line's Forget clears them all, and the keyboard goes to the line for clients", async () => {
    for (const name of ["a", "b"]) save(savedGallery(name));
    await mountStudio();
    const all = document.querySelector("[data-forget-all]") as HTMLButtonElement;
    expect(all.getAttribute("aria-label")).toBe("Forget these galleries on this device");
    all.focus();
    all.click();
    expect(cards()).toEqual([]);
    expect(localStorage.getItem("clients.galleries")).toBe("[]");
    expect(document.documentElement.dataset["galleries"]).toBeUndefined();
    expect(document.activeElement).toBe(document.querySelector("[data-saved-none]"));
  });

  test("after a card's Forget the keyboard goes to the card that took its place", async () => {
    for (const name of ["a", "b", "c"]) save(savedGallery(name));
    await mountStudio();
    expect(titles()).toEqual(["c", "b", "a"]);
    const forgets = [...document.querySelectorAll<HTMLElement>("[data-saved-list] [data-forget]")];
    forgets[1]?.focus();
    forgets[1]?.click();
    expect(titles()).toEqual(["c", "a"]);
    expect(document.activeElement?.textContent).toBe("a");
    // The last card gone, the one before it takes the keyboard.
    const last = [...document.querySelectorAll<HTMLElement>("[data-saved-list] [data-forget]")][1];
    last?.click();
    expect(document.activeElement?.textContent).toBe("c");
  });

  test("a gallery whose link has expired or was revoked drops out when the page loads", async () => {
    for (const name of ["a", "b"]) save(savedGallery(name));
    const asked: string[] = [];
    await mountStudio(async (s) => {
      asked.push(s.gallery);
      return s.gallery !== "a";
    });
    expect(asked.toSorted()).toEqual(["a", "b"]);
    expect(cards().map((card) => card.dataset["savedGallery"])).toEqual(["b"]);
    expect(document.documentElement.dataset["galleries"]).toBe("1");
    expect(JSON.parse(localStorage.getItem("clients.galleries") ?? "[]")).toHaveLength(1);
  });

  test("each load asks about each link again, so a link revoked since the last load drops out", async () => {
    save(savedGallery("a"));
    const opens = vi.fn<(s: Saved) => Promise<boolean>>(allOpen);
    await mountStudio(opens);
    await mountStudio(opens);
    expect(opens).toHaveBeenCalledTimes(2);
    expect(cards()).toHaveLength(1);
    opens.mockResolvedValue(false);
    await mountStudio(opens);
    expect(cards()).toEqual([]);
  });

  test("asking opens nothing: one GET to the light route, with no cookie sent", async () => {
    save(savedGallery("a"));
    const fetched = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetched);
    await mountStudio("server");
    vi.unstubAllGlobals();
    expect(fetched).toHaveBeenCalledOnce();
    const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/clients\/api\/alive$/);
    expect(init.method).toBeUndefined();
    expect(init.credentials).toBe("omit");
    expect(new Headers(init.headers).get("authorization")).toMatch(/^Bearer /);
    expect(cards()).toHaveLength(1);
  });

  test.each([
    ["no answer at all", () => Promise.reject(new Error("offline"))],
    ["too many tries", async () => new Response(null, { status: 429 })],
    ["a server that has no such route yet", async () => new Response(null, { status: 404 })],
    ["a server in trouble", async () => new Response(null, { status: 500 })],
  ])("a link stays when the client server gives %s", async (_, answer) => {
    save(savedGallery("a"));
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(answer));
    await mountStudio("server");
    vi.unstubAllGlobals();
    expect(cards()).toHaveLength(1);
  });

  test("a link the client server refuses is forgotten", async () => {
    save(savedGallery("a"));
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => new Response("no", { status: 403 })),
    );
    await mountStudio("server");
    vi.unstubAllGlobals();
    expect(cards()).toEqual([]);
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

  test("one stored entry with no date doesn't stop the others from showing", async () => {
    save(savedGallery("a"));
    const stored = JSON.parse(localStorage.getItem("clients.galleries") ?? "[]") as object[];
    localStorage.setItem(
      "clients.galleries",
      JSON.stringify([{ token: "t", gallery: "broken" }, ...stored]),
    );
    await mountStudio();
    expect(cards().map((card) => card.dataset["savedGallery"])).toEqual(["a"]);
  });

  test("a card is not a set of photos to the photo viewer", async () => {
    save(savedGallery("a"));
    await mountStudio();
    expect(document.querySelector("[data-saved-list] [data-gallery]")).toBeNull();
  });

  test("a gallery of one photo says so", async () => {
    save({ ...savedGallery("a"), count: 1 });
    await mountStudio();
    expect(cards()[0]?.querySelector(".saved-count")?.textContent).toBe("1 photo");
  });

  test("a page without Your client galleries is left alone", async () => {
    document.body.innerHTML = "<p>Not Studio</p>";
    await expect(initSavedGalleries()).resolves.toBeUndefined();
  });
});
