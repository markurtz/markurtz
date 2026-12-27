// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A gallery on its timeline: one row per part with photos, numbered tiles with their times, the
// hero's line, selection, and the sticky line's stops; then its page document: sections and blocks
// at their widths, the sorts, filters thinning what is tied to photos, the top's layouts and
// covers, the welcome note, place blocks, and the Map tab.
import type { Gallery } from "@markurtz/media-contract/gallery";
import { galleryPageSchema } from "@markurtz/content/schema";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { initDetailTabs } from "../../../../src/scripts/detail-tabs";
import type { Portal } from "../../../../src/scripts/clients/page";
import { loadSaved } from "../../../../src/scripts/clients/store";
import { fakeWorker, flush, GALLERY, openPortal, q, visible } from "../../../helpers/portal";

// The page's grid sizing, watched: the portal sizes its blocks again once their small maps draw.
vi.mock("../../../../src/scripts/page-grid", async (real) => {
  const mod = await real<typeof import("../../../../src/scripts/page-grid")>();
  return { ...mod, sizeBlocks: vi.fn<typeof mod.sizeBlocks>(mod.sizeBlocks) };
});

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

/** The gallery with a page document, as the Worker sends it: checked, its defaults filled in. */
const withPage = (page: unknown, extra: Partial<Gallery> = {}): Gallery => ({
  ...GALLERY,
  ...(page !== undefined && { page: galleryPageSchema.parse(page) }),
  ...extra,
});

/** The timeline's rows, each as its id and its cells: photos by id, blocks in brackets. */
const rows = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-row]")].map(
    (row) =>
      `${row.id}: ${[...row.querySelectorAll<HTMLElement>("li")]
        .map((li) => li.dataset["photo"] ?? `[${li.dataset["block"]}]`)
        .join(" ")}`,
  );

const SECTIONED = {
  sections: [{ id: "vows", rule: { scene: ["Ceremony|Vows"] } }],
  blocks: [
    { id: "first-look", type: "note", text: "The **first** look", at: { before: "p1" } },
    { id: "after-vows", type: "text", text: "Then cake.", width: 2, at: { end: "vows" } },
  ],
};

/** Says whether motion is turned down. */
const motion = (reduce: boolean): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduced-motion"),
  }));
};

describe("a gallery's page on the timeline", { tags: ["sanity"] }, () => {
  test("an untitled section that runs into a part with no name is named by the part that has one", async () => {
    const photos = GALLERY.photos.map((x) => (x.id === "p4" ? { ...x, part: "unlisted" } : x));
    await openPortal(
      fakeWorker({
        gallery: withPage(
          { sections: [{ id: "vows", rule: { scene: ["Ceremony"] } }] },
          { photos },
        ),
      }),
    );
    expect(rows()).toContain("row-vows: p3 p4");
    expect(q("#row-vows h2").firstChild?.textContent).toBe("Ceremony");
  });

  test("sections take their photos out of their parts, and blocks sit by theirs at their widths", async () => {
    await openPortal(fakeWorker({ gallery: withPage(SECTIONED) }));
    expect(rows()).toEqual([
      "row-part-a: [first-look] p1 p2",
      "row-vows: p3 [after-vows]",
      "row-part-b: p4",
    ]);
    // An untitled section is named by the part it holds.
    expect(q("#row-vows h2").firstChild?.textContent).toBe("Ceremony");
    expect(q('[data-block="after-vows"]').className).toBe("cg-blk cg-blk--text pg-2");
    expect(q('[data-block="first-look"]').className).toBe("cg-blk cg-blk--note pg-3");
    expect(q('[data-block="first-look"] strong').textContent).toBe("first");
    expect([...document.querySelectorAll("[data-jump]")].map((a) => a.textContent)).toEqual([
      "Getting ready 2:01 PM",
      "Ceremony 4:03 PM",
      "Ceremony 4:04 PM",
    ]);
    expect(q("[data-tb-jumps]").hidden).toBe(false);
  });

  test("a block takes as many of its grid's rows as its words need", async () => {
    const real = getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el) =>
      el instanceof HTMLUListElement
        ? ({ gridTemplateColumns: "636px 636px 636px", rowGap: "8px" } as CSSStyleDeclaration)
        : real(el),
    );
    // Three 636px columns make photo rows 424px tall, so quarter rows of 100px.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1924);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(250);
    await openPortal(fakeWorker({ gallery: withPage(SECTIONED) }));
    expect(q('[data-block="first-look"]').style.gridRowEnd).toBe("span 3");
  });

  test("a titled section shows its title, words and look; a block a filter leaves without its photo goes", async () => {
    const page = {
      ...SECTIONED,
      sections: [
        {
          id: "vows",
          title: "The vows",
          text: "Under the oak.",
          look: "wide",
          rule: SECTIONED.sections[0]?.rule,
        },
      ],
    };
    await openPortal(fakeWorker({ gallery: withPage(page) }));
    expect(q("#row-vows h2").firstChild?.textContent).toBe("The vows");
    expect(q("#row-vows").dataset["look"]).toBe("wide");
    expect(q("#row-part-b").dataset["look"]).toBeUndefined();
    expect(q("#row-vows .cg-words").textContent).toBe("Under the oak.");
    q('.cg-pop .chip[data-f="delivery"][data-v="2"]').click();
    expect(rows()).toEqual(["row-part-b: p4"]);
    expect(q("[data-tb-jumps]").hidden).toBe(true);
  });

  test("newest first turns the rows and their photos around; A to Z is one grid of photos", async () => {
    await openPortal(fakeWorker({ gallery: withPage(SECTIONED) }));
    const sort = q<HTMLSelectElement>("[data-tb-sort]");
    sort.value = "newest";
    sort.dispatchEvent(new Event("change"));
    expect(rows()).toEqual([
      "row-part-b: p4",
      "row-vows: p3 [after-vows]",
      "row-part-a: p2 p1 [first-look]",
    ]);
    sort.value = "az";
    sort.dispatchEvent(new Event("change"));
    expect(rows()).toEqual(["row-rest: p1 p2 p3 p4"]);
    expect(q("#row-rest h2")).toBeNull();
    expect(q("[data-ptl]")).toHaveClass("is-flat");
    expect(q("[data-tb-jumps]").hidden).toBe(true);
  });

  test("opening a link starts oldest first", async () => {
    await openPortal(fakeWorker());
    const sort = q<HTMLSelectElement>("[data-tb-sort]");
    sort.value = "az";
    sort.dispatchEvent(new Event("change"));
    location.hash = "#another.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(sort.value).toBe("oldest");
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("photos of a part the gallery doesn't list follow the parts as More photos", async () => {
    const photos = GALLERY.photos.map((x) => (x.id === "p4" ? { ...x, part: "gone" } : x));
    await openPortal(fakeWorker({ gallery: withPage(undefined, { photos }) }));
    expect(rows().at(-1)).toBe("row-part-gone: p4");
    expect(q("#row-part-gone h2").firstChild?.textContent).toBe("More photos");
  });

  test("a written page lays its blocks out in order, with its sections' words", async () => {
    const page = {
      flow: "written",
      sections: [{ id: "day", title: "The day", text: "It rained." }],
      blocks: [
        { id: "hello", type: "text", text: "Hello" },
        { id: "run", type: "media", items: ["p2", "p1"], at: { start: "day" } },
      ],
    };
    await openPortal(fakeWorker({ gallery: withPage(page) }));
    expect(rows()).toEqual(["row-lead: [hello]", "row-day: p2 p1", "row-rest: p3 p4"]);
    expect(q("#row-lead h2")).toBeNull();
    expect(q("#row-day h2").firstChild?.textContent).toBe("The day");
  });
});

/**
 * The photos whose links the viewer would open, as clicks arrive: the viewer opens on a link only
 * where it shows (the timeline, not behind the map), so one out of sight is marked.
 */
const viewerOpens = (): string[] => {
  const opened: string[] = [];
  document.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("a[data-lightbox]");
    if (!a) return;
    e.preventDefault();
    const shows = a.closest("[hidden]") === null;
    opened.push(
      `${a.closest<HTMLElement>("[data-photo]")?.dataset["photo"] ?? ""}${shows ? "" : " hidden"}`,
    );
  });
  return opened;
};

describe("a gallery's top", { tags: ["sanity"] }, () => {
  test("opens behind its one cover, with no welcome note, when the page says nothing", async () => {
    await openPortal(fakeWorker());
    const hero = q(".media-hero");
    expect(hero.dataset["layout"]).toBe("behind");
    expect([...hero.querySelectorAll(".cg-hero")].map((i) => i.getAttribute("src"))).toEqual([
      expect.stringMatching(/photo\/p1\/web/),
    ]);
    expect(q("[data-intro]").hidden).toBe(true);
  });

  test("several covers take turns over the first once, then stop, and the welcome note shows under the top", async () => {
    motion(false);
    const timers: (() => void)[] = [];
    vi.spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void) => {
      timers.push(fn);
      return 1;
    }) as unknown as typeof setInterval);
    const page = { top: { layout: "side", covers: ["p3", "p1"] }, intro: "Hi both!\n\nEnjoy." };
    await openPortal(fakeWorker({ gallery: withPage(page) }));
    const hero = q(".media-hero");
    expect(hero.dataset["layout"]).toBe("side");
    const covers = [...hero.querySelectorAll(".cg-hero")];
    expect(covers.map((i) => i.getAttribute("src"))).toEqual([
      expect.stringMatching(/photo\/p3\/web/),
      expect.stringMatching(/photo\/p1\/web/),
    ]);
    // The first cover is the picture the saved galleries show.
    expect(loadSaved()[0]?.cover).toBe("p3");
    // The first stays on underneath; the next shows over it for its turn, then leaves it showing.
    expect(covers.map((i) => i.classList.contains("is-on"))).toEqual([true, false]);
    timers.at(-1)?.();
    expect(covers.map((i) => i.classList.contains("is-on"))).toEqual([true, true]);
    // It waits while the gallery is put away for Links you've made.
    q("[data-view='gallery']").hidden = true;
    timers.at(-1)?.();
    expect(covers.map((i) => i.classList.contains("is-on"))).toEqual([true, true]);
    q("[data-view='gallery']").hidden = false;
    const cleared = vi.spyOn(globalThis, "clearInterval");
    timers.at(-1)?.();
    expect(covers.map((i) => i.classList.contains("is-on"))).toEqual([true, false]);
    expect(cleared).toHaveBeenCalled();
    expect(q("[data-intro]").hidden).toBe(false);
    expect([...q("[data-intro-words]").querySelectorAll("p")].map((x) => x.textContent)).toEqual([
      "Hi both!",
      "Enjoy.",
    ]);
  });

  test("covers stay still for anyone who asks for less motion", async () => {
    motion(true);
    const spy = vi.spyOn(globalThis, "setInterval");
    await openPortal(fakeWorker({ gallery: withPage({ top: { covers: ["p3", "p1"] } }) }));
    expect(spy).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".media-hero .cg-hero")).toHaveLength(2);
  });

  test("a plain top has no cover", async () => {
    await openPortal(fakeWorker({ gallery: withPage({ top: { layout: "plain" } }) }));
    expect(q(".media-hero").dataset["layout"]).toBe("plain");
    expect(q(".media-hero .cg-hero")).toBeNull();
  });

  test("opening another gallery leaves one Play button, and Play works from the Map tab", async () => {
    const photos = GALLERY.photos.map((x) =>
      x.id === "p3"
        ? { ...x, where: "Garden", film: { copies: [1080] as const, duration: "0:42" } }
        : x,
    );
    await openPortal(
      fakeWorker({
        gallery: withPage({ top: { layout: "film", covers: ["p3"] } }, { photos, places: PLACES }),
        countries: COUNTRIES,
      }),
    );
    location.hash = "#other.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(document.querySelectorAll("[data-hero-play]")).toHaveLength(1);
    const opened = viewerOpens();
    // The page's own tabs, as the site wires them.
    initDetailTabs();
    q("#map-tab").click();
    await flush();
    expect(q("[data-map-panel]").hidden).toBe(false);
    q("[data-hero-play]").click();
    expect(opened).toEqual(["p3"]);
    expect(q("[data-map-panel]").hidden).toBe(true);
  });

  test("a film's top plays its film in the viewer, bringing it back when a filter hid it", async () => {
    const photos = GALLERY.photos.map((x) =>
      x.id === "p3" ? { ...x, film: { copies: [1080] as const, duration: "0:42" } } : x,
    );
    await openPortal(
      fakeWorker({ gallery: withPage({ top: { layout: "film", covers: ["p3"] } }, { photos }) }),
    );
    const play = q("[data-hero-play]");
    expect(play.textContent).toBe("Play the film · 0:42");
    const opened = viewerOpens();
    play.click();
    q('.cg-pop .chip[data-f="who"][data-v="Family"]').click();
    expect(visible()).not.toContain("p3");
    play.click();
    expect(opened).toEqual(["p3", "p3"]);
    expect(visible()).toContain("p3");
  });
});

const COUNTRIES = [
  {
    n: "United States of America",
    p: [
      [
        [-80, 30],
        [-60, 30],
        [-60, 50],
        [-80, 50],
        [-80, 30],
      ],
    ],
  },
];
const PLACES = {
  Garden: { pin: [42.36, -71.06] as const, country: "United States" },
  Porch: { pin: [41.5, -70.5] as const },
};

describe("places", { tags: ["sanity"] }, () => {
  // A fresh copy of the portal's scripts, which has asked for no outlines yet.
  beforeEach(() => void vi.resetModules());

  test("a place block names its towns as a line, a route, or on a small map", async () => {
    // The gallery lists its photos last taken first: a route still runs in the order taken.
    const photos = GALLERY.photos
      .map((x) => (x.id === "p1" ? Object.assign({}, x, { where: "Porch" }) : x))
      .toReversed();
    const page = {
      blocks: [
        { id: "all", type: "place", places: "page", at: { before: "p1" } },
        { id: "trip", type: "place", places: "page", look: "route-line", at: { before: "p1" } },
        { id: "near", type: "place", places: "nearby", look: "route-line", at: { after: "p1" } },
        {
          id: "drive",
          type: "place",
          places: [
            { name: "Porch", pin: [41.5, -70.5] },
            { name: "Garden", pin: [42.36, -71.06] },
          ],
          look: "route-map",
          at: { after: "p1" },
        },
        { id: "none", type: "place", places: "nearby", at: { after: "p2" } },
        { id: "card", type: "place", places: "page", look: "text-card", at: { after: "p2" } },
        { id: "one", type: "place", places: "nearby", look: "text-card", at: { before: "p1" } },
      ],
    };
    await openPortal(
      fakeWorker({
        gallery: withPage(page, { photos, places: PLACES }),
        countries: COUNTRIES,
      }),
    );
    expect(q('[data-block="all"] .cg-place').textContent).toBe("Porch and Garden");
    expect(q('[data-block="trip"] .cg-place').textContent).toBe("Porch → Garden");
    expect(q('[data-block="near"] .cg-place').textContent).toBe("Porch");
    expect(q('[data-block="none"]').hidden).toBe(false);
    // A card lists its towns under a heading.
    expect(q('[data-block="card"] .cg-place-h').textContent).toBe("Places");
    expect(
      [...document.querySelectorAll('[data-block="card"] li')].map((x) => x.textContent),
    ).toEqual(["Porch", "Garden"]);
    expect(q('[data-block="one"] .cg-place-h').textContent).toBe("Place");
    const map = q('[data-block="drive"] svg.cg-blk-map');
    expect(map.querySelector(".cg-route")?.getAttribute("points")).toMatch(
      /^[\d.]+,[\d.]+ [\d.]+,[\d.]+$/,
    );
    expect(map.querySelectorAll(".cg-dot")).toHaveLength(2);
    expect(map.querySelector(".smap-c--on")).not.toBeNull();
  });

  test("a map look whose outlines don't come keeps its towns as words", async () => {
    const page = {
      blocks: [
        { id: "card", type: "place", places: "page", look: "map-card", at: { after: "p3" } },
      ],
    };
    await openPortal(fakeWorker({ gallery: withPage(page, { places: PLACES }) }));
    expect(q('[data-block="card"] .cg-place').textContent).toBe("Garden");
    expect(q('[data-block="card"] svg')).toBeNull();
  });

  test("a map look draws towns added by hand at their own pins, and none with no pin", async () => {
    const page = {
      blocks: [
        {
          id: "hand",
          type: "place",
          places: [{ name: "Cape", pin: [41.7, -70.2] }],
          look: "map-card",
          at: { after: "p1" },
        },
        { id: "card", type: "place", places: "page", look: "map-card", at: { after: "p3" } },
      ],
    };
    await openPortal(fakeWorker({ gallery: withPage(page), countries: COUNTRIES }));
    expect(q('[data-block="hand"] .cg-dot')).not.toBeNull();
    expect(q('[data-block="card"] .cg-place').textContent).toBe("Garden");
    expect(q('[data-block="card"] svg')).toBeNull();
  });

  test("a town added by hand brings its country to the small map, and the blocks size again", async () => {
    const page = {
      blocks: [
        {
          id: "hand",
          type: "place",
          places: [{ name: "Cape", country: "United States", pin: [41.7, -70.2] }],
          look: "map-card",
          at: { after: "p1" },
        },
      ],
    };
    const { sizeBlocks } = await import("../../../../src/scripts/page-grid");
    // Whether each sizing of the portal's blocks came with the small map drawn.
    const withMap: boolean[] = [];
    vi.mocked(sizeBlocks).mockImplementation((_, blocks) => {
      if (blocks === ".cg-blk")
        withMap.push(document.querySelector('[data-block="hand"] svg.cg-blk-map') !== null);
    });
    try {
      await openPortal(fakeWorker({ gallery: withPage(page), countries: COUNTRIES }));
      await flush();
      expect(q('[data-block="hand"] .smap-c--on')).not.toBeNull();
      expect(withMap).toContain(true);
    } finally {
      vi.mocked(sizeBlocks).mockReset();
    }
  });

  test("two draws at once give each small map one picture", async () => {
    const root = document.createElement("div");
    root.innerHTML = `<div data-map-towns='[{"name":"Cape","pin":[41.7,-70.2]}]'></div>`;
    document.body.append(root);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => COUNTRIES })),
    );
    const { drawBlockMaps } = await import("../../../../src/scripts/clients/map");
    try {
      const p = { root: document.createElement("div") } as unknown as Portal;
      p.root.dataset["countries"] = "/countries.json";
      const g = { ...GALLERY, places: {} } as Gallery;
      await Promise.all([drawBlockMaps(p, g, root), drawBlockMaps(p, g, root)]);
      expect(root.querySelectorAll("svg")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      root.remove();
    }
  });

  test("a place block for a section names that section's towns, and one with none hides", async () => {
    const page = {
      sections: [{ id: "vows", rule: { scene: ["Ceremony|Vows"] } }],
      blocks: [
        { id: "where", type: "place", places: { section: "vows" }, at: { start: "vows" } },
        { id: "here", type: "place", places: "nearby", at: { after: "p1" } },
      ],
    };
    await openPortal(fakeWorker({ gallery: withPage(page) }));
    expect(q('[data-block="where"] .cg-place').textContent).toBe("Garden");
    expect(q('[data-block="here"]').hidden).toBe(true);
  });

  test("Timeline and Map are tabs only when a photo's town has a pin", async () => {
    await openPortal(fakeWorker());
    expect(q("[data-cg-tabs]").hidden).toBe(true);
    expect(q("#timeline").hidden).toBe(false);
    expect(q("[data-map-panel]").hidden).toBe(true);
  });

  test("a gallery with no map puts the tabs back on Timeline, so they agree when one with a map opens next", async () => {
    await openPortal(fakeWorker(), { hash: "" });
    initDetailTabs();
    // The Map tab was the one picked for the gallery before.
    q("#map-tab").setAttribute("aria-selected", "true");
    q("#timeline-tab").setAttribute("aria-selected", "false");
    q("#timeline-tab").tabIndex = -1;
    location.hash = "#client.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(q("[data-cg-tabs]").hidden).toBe(true);
    expect(q("#timeline-tab").getAttribute("aria-selected")).toBe("true");
    expect(q("#timeline-tab").tabIndex).toBe(0);
    expect(q("#map-tab").getAttribute("aria-selected")).toBe("false");
    expect(q("#map-tab").tabIndex).toBe(-1);
  });

  test("a page loaded with the map showing has no Sort, as after a switch to the map", async () => {
    const worker = fakeWorker({
      gallery: withPage(undefined, { places: PLACES }),
      countries: COUNTRIES,
    });
    await openPortal(worker, { hash: "" });
    // The address named the map, so the page's tabs showed it before the gallery came.
    q("#timeline").hidden = true;
    q("[data-map-panel]").hidden = false;
    await flush();
    location.hash = "#client.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(q("[data-tb-sort-box]").hidden).toBe(true);
  });

  test("a gallery with a pinned town shows the tabs", async () => {
    await openPortal(fakeWorker({ gallery: withPage(undefined, { places: PLACES }) }));
    expect(q("[data-cg-tabs]").hidden).toBe(false);
  });

  test("the map pins each town with its photos, and a town shows them on the timeline", async () => {
    await openPortal(
      fakeWorker({ gallery: withPage(undefined, { places: PLACES }), countries: COUNTRIES }),
    );
    q("#timeline").hidden = true;
    q("[data-map-panel]").hidden = false;
    await flush();
    const pin = q(".smap-pin[data-town='Garden']");
    expect(pin.getAttribute("aria-label")).toBe("Garden, 2 photos");
    expect(pin.dataset["albums"]).toBe("p3 p4");
    expect(q("[data-map-panel] svg").getAttribute("aria-label")).toBe(
      "Where the photos were taken",
    );
    expect(q("[data-towns]").textContent).toBe("2 photos · Garden");
    const timelineTab = q("#timeline-tab");
    // The tabs' own script (detail-tabs.ts) answers the click and keeps the address.
    const chose = vi.fn<(e: Event) => void>((e) => e.preventDefault());
    timelineTab.addEventListener("click", chose);
    q("button[data-town='Garden']").click();
    expect(chose).toHaveBeenCalled();
    expect(visible()).toEqual(["p3", "p4"]);
    expect(q("[data-tb-active]").textContent).toContain("Garden");
    // The filters thin the map too.
    q('.cg-pop .chip[data-f="delivery"][data-v="2"]').click();
    await flush();
    expect(q(".smap-pin[data-town='Garden']").getAttribute("aria-label")).toBe("Garden, 1 photo");
  });

  test("a map with no pinned town among the photos showing draws only its empty list", async () => {
    await openPortal(
      fakeWorker({ gallery: withPage(undefined, { places: PLACES }), countries: COUNTRIES }),
    );
    q("#timeline").hidden = true;
    q("[data-map-panel]").hidden = false;
    await flush();
    q('.cg-pop .chip[data-f="what"][data-v="Detail"]').click();
    await flush();
    expect(q("[data-map-panel] [data-map]")).toBeNull();
    expect(q("[data-towns]").children).toHaveLength(0);
  });

  test("a map whose outlines don't come shows its towns only, and asks again next time", async () => {
    const worker = fakeWorker({ gallery: withPage(undefined, { places: PLACES }) });
    await openPortal(worker);
    q("#timeline").hidden = true;
    q("[data-map-panel]").hidden = false;
    await flush();
    expect(q("[data-map-panel] [data-map]")).toBeNull();
    expect(q("[data-towns]").textContent).toBe("2 photos · Garden");
    q('.cg-pop .chip[data-f="delivery"][data-v="2"]').click();
    await flush();
    expect(worker.seen.filter((s) => s.endsWith("countries.json"))).toHaveLength(2);
  });
});
