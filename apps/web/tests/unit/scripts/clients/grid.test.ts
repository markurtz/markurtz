// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A gallery on its timeline: one row per part with photos, numbered tiles with their times, the
// hero's line, selection, and the sticky line's stops. A page document's sections and blocks are in
// layout.test.ts.
import { describe, expect, test, vi } from "vitest";
import { fakeWorker, flush, GALLERY, openPortal, q, visible } from "../../../helpers/portal";

const pick = (id: string): HTMLButtonElement => q(`[data-photo="${id}"] .pick`);
const link = (id: string): HTMLAnchorElement => q(`[data-photo="${id}"] a[data-lightbox]`);

describe("a gallery", { tags: ["sanity"] }, () => {
  test("is laid out by part, leaving out an empty one, with each photo numbered and timed", async () => {
    await openPortal(fakeWorker());
    expect(q("[data-title]").textContent).toBe("Alex and Sam");
    expect(q("[data-meta]").textContent).toBe(
      "Lakeside · Jun 14, 2026 · 4 photos · last added Jun 28, 2026",
    );
    expect([...document.querySelectorAll("[data-row]")].map((s) => s.id)).toEqual([
      "row-part-a",
      "row-part-b",
    ]);
    expect(q("#row-part-a h2").textContent).toBe("Getting ready2:01 PM to 2:02 PM2 photos");
    expect(q("#row-part-b h2 small:last-child").textContent).toBe("2 photos · Garden");
    expect(q("#row-part-a li[data-photo]").className).toBe("r-30 pg-1 pg-l");
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    const tile = q('[data-photo="p3"]');
    expect(tile.querySelector(".cg-num")?.textContent).toBe("03");
    expect(tile.querySelector(".cg-time")?.textContent).toBe("4:03 PM");
    expect(tile.querySelector("img")?.alt).toBe("Photo 3 of Alex and Sam");
  });

  test("a resize keeps room for the selection's bar as it wraps", async () => {
    await openPortal(fakeWorker());
    pick("p1").click();
    const bar = q("[data-dock='pick']").firstElementChild as HTMLElement;
    Object.defineProperty(bar, "offsetHeight", { value: 120, configurable: true });
    dispatchEvent(new Event("resize"));
    expect(document.documentElement.style.getPropertyValue("--dock-room")).toBe("120px");
  });

  test("names every place in a part, and one photo's time alone", async () => {
    const places = ["Garden", "Porch", "Barn"];
    const photos = GALLERY.photos.map((p, i) =>
      i < places.length ? { ...p, part: "a", where: places[i] as string } : { ...p, part: "b" },
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    expect(q("#row-part-a h2 small:last-child").textContent).toBe("3 photos · Garden, Porch, Barn");
    expect(q("#row-part-b h2 small").textContent).toBe("4:04 PM");
    expect(q("#row-part-b h2 small:last-child").textContent).toBe("1 photo · Garden");
    q('.cg-pop .chip[data-f="what"][data-v="Candid"]').click();
    expect(q("#row-part-a h2 small:last-child").textContent).toBe("2 photos · Garden and Barn");
    expect(q("#row-part-b")).toBeNull();
    expect(q('[data-jump="row-part-b"]')).toBeNull();
  });

  test("opening another link lays the gallery out afresh", async () => {
    await openPortal(fakeWorker());
    location.hash = "#another.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(document.querySelectorAll("[data-jump]")).toHaveLength(2);
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("an HDR photo is HDR on an HDR screen in the viewer and its tile; SDR photos stay WebP", async () => {
    const photos = GALLERY.photos.map((p, i) => (i === 1 ? { ...p, hdr: true as const } : p));
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    expect(link("p2").dataset["fullHdr"]).toMatch(/\/photo\/p2\/web-hdr(\?|$)/);
    expect(link("p1").hasAttribute("data-full-hdr")).toBe(false);
    const source = q<HTMLSourceElement>('[data-photo="p2"] a > picture > source');
    expect(source.media).toBe("(dynamic-range: high)");
    expect(source.type).toBe("image/jpeg");
    expect(source.srcset).toMatch(/\/photo\/p2\/thumb-hdr(\?|$)/);
    expect(q('[data-photo="p2"] picture > img').getAttribute("src")).toMatch(/\/photo\/p2\/thumb/);
    expect(document.querySelector('[data-photo="p1"] picture')).toBeNull();
  });

  test("a view-only link offers no downloads", async () => {
    await openPortal(fakeWorker({ download: false }));
    expect(q("[data-download-view]").hidden).toBe(true);
    expect(document.querySelectorAll("[data-photo-dl]:not([hidden])")).toHaveLength(0);
    pick("p2").click();
    expect(q("[data-sel-download]").hidden).toBe(true);
  });
});

describe("selecting", { tags: ["regression"] }, () => {
  test("picks toggle, and a photo a filter hides leaves the selection", async () => {
    await openPortal(fakeWorker());
    pick("p2").click();
    pick("p1").click();
    pick("p1").click();
    expect(q("[data-sel-count]").textContent).toBe("1 selected");
    expect(pick("p2").getAttribute("aria-pressed")).toBe("true");
    const candid = q('.cg-pop .chip[data-f="what"][data-v="Candid"]');
    candid.click();
    expect(q("[data-dock='pick']").hidden).toBe(true);
    candid.click();
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(q("[data-dock='pick']").hidden).toBe(true);
    pick("p4").click();
    expect(q("[data-dock='pick']").hidden).toBe(false);
    expect(document.documentElement).toHaveClass("has-dock");
    q("[data-sel-clear]").click();
    expect(q("[data-dock='pick']").hidden).toBe(true);
    expect(document.documentElement).not.toHaveClass("has-dock");
  });

  test("a tick marks its photo and the selection's bar without laying the gallery out again", async () => {
    await openPortal(fakeWorker());
    const row = q("#row-part-a");
    const drawn = vi.fn<() => void>();
    q("[data-portal]").addEventListener("cg:drawn", drawn);
    q('[data-photo="p1"] .pick').click();
    expect(q('[data-photo="p1"]')).toHaveClass("is-sel");
    expect(q('[data-photo="p1"] .pick').getAttribute("aria-pressed")).toBe("true");
    expect(q("[data-dock='pick']").hidden).toBe(false);
    expect(q("[data-sel-count]").textContent).toBe("1 selected");
    q("[data-sel-clear]").click();
    expect(q('[data-photo="p1"]')).not.toHaveClass("is-sel");
    expect(q("[data-dock='pick']").hidden).toBe(true);
    // The rows are the ones drawn when the gallery opened.
    expect(q("#row-part-a")).toBe(row);
    expect(drawn).not.toHaveBeenCalled();
  });

  test("Select shows every photo's tick until pressed again", async () => {
    await openPortal(fakeWorker());
    const select = q("[data-select]");
    const root = q("[data-portal]");
    expect(select.hidden).toBe(false);
    select.click();
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(root).toHaveClass("is-picking");
    select.click();
    expect(select.getAttribute("aria-pressed")).toBe("false");
    expect(root).not.toHaveClass("is-picking");
  });
});

describe("the sticky line", { tags: ["regression"] }, () => {
  test("a stop scrolls to its row, and one gone since scrolls nowhere", async () => {
    await openPortal(fakeWorker());
    const stop = q('[data-jump="row-part-b"]');
    stop.click();
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
    const calls = (scrollTo as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    q('.cg-pop .chip[data-f="what"][data-v="Detail"]').click();
    stop.dataset["jump"] = "row-part-b";
    q("[data-tb-jumps]").append(stop);
    stop.click();
    expect(scrollTo).toHaveBeenCalledTimes(calls);
  });

  test("marks the part in view, and stops when another view is showing", async () => {
    await openPortal(fakeWorker());
    const head = document.createElement("header");
    head.className = "site-head";
    head.style.position = "sticky";
    document.body.prepend(head);
    // The scroll is followed in the next frame, once for all the scroll events before it.
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => frames.push(fn));
    const frame = (): void => {
      for (const fn of frames.splice(0)) fn();
    };
    q("#row-part-b").getBoundingClientRect = () => ({ top: 500 }) as DOMRect;
    dispatchEvent(new Event("resize"));
    q('[data-jump="row-part-a"]').removeAttribute("aria-current");
    dispatchEvent(new Event("scroll"));
    dispatchEvent(new Event("scroll"));
    dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(1);
    expect(q('[data-jump="row-part-a"]').hasAttribute("aria-current")).toBe(false);
    frame();
    expect(q('[data-jump="row-part-a"]').getAttribute("aria-current")).toBe("true");
    expect(q('[data-jump="row-part-b"]').hasAttribute("aria-current")).toBe(false);
    q("[data-open-links]").click();
    q("#row-part-b").getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    dispatchEvent(new Event("scroll"));
    frame();
    expect(q('[data-jump="row-part-b"]').hasAttribute("aria-current")).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("the timeline under the Map tab", { tags: ["regression"] }, () => {
  test("is not followed while hidden, and is measured again when it shows", async () => {
    await openPortal(fakeWorker());
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => frames.push(fn));
    const sized = document.querySelector<HTMLElement>('[style*="--cg-stick"]') as HTMLElement;
    const row = q("#row-part-b");
    const read = vi.fn<() => DOMRect>(() => ({ top: 0 }) as DOMRect);
    row.getBoundingClientRect = read;
    q("#timeline").hidden = true;
    await flush();
    sized.style.removeProperty("--cg-stick");
    read.mockClear();
    dispatchEvent(new Event("scroll"));
    for (const fn of frames.splice(0)) fn();
    // Nothing of the hidden timeline is read on a scroll.
    expect(read).not.toHaveBeenCalled();
    expect(sized.style.getPropertyValue("--cg-stick")).toBe("");
    q("#timeline").hidden = false;
    await flush();
    expect(sized.style.getPropertyValue("--cg-stick")).not.toBe("");
    expect(read).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("a gallery's films", { tags: ["sanity"] }, () => {
  test("show their poster with a play mark and length, and hand the viewer their copies", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p2"
        ? Object.assign({}, p, {
            file: "toast.mov",
            film: { copies: [1080, 2160], duration: "1:05" },
          })
        : p.id === "p3"
          ? Object.assign({}, p, { film: { copies: [1080], duration: "0:09" } })
          : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    const tile = q('[data-photo="p2"]');
    const a = tile.querySelector<HTMLAnchorElement>("a[data-lightbox]") as HTMLAnchorElement;
    expect(a.dataset["film"]).toMatch(/photo\/p2\/film-1080$/);
    expect(a.dataset["filmBig"]).toMatch(/photo\/p2\/film-2160$/);
    expect(q('[data-photo="p3"] a[data-lightbox]').dataset["filmBig"]).toBeUndefined();
    const play = tile.querySelector<HTMLElement>(".cg-play") as HTMLElement;
    expect(play.hidden).toBe(false);
    expect(play.textContent).toContain("1:05");
    expect(tile.querySelector("img")?.alt).toBe("Film 2 of Alex and Sam");
    expect(tile.querySelector("[data-photo-dl]")?.getAttribute("aria-label")).toBe(
      "Download this film",
    );
    expect(tile.querySelector("[data-photo-share]")?.getAttribute("aria-label")).toBe(
      "Share this film",
    );
    expect(tile.querySelector(".pick")?.getAttribute("aria-label")).toBe("Select film 2");
    expect(q('[data-photo="p1"] .cg-play').hidden).toBe(true);
    expect(q('[data-photo="p1"] [data-photo-share]').getAttribute("aria-label")).toBe(
      "Share this photo",
    );
    expect(q('[data-photo="p1"] .pick').getAttribute("aria-label")).toBe("Select photo 1");
  });
});
