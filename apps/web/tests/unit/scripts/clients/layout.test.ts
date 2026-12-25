// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A gallery's page document in the portal: sections and blocks on the timeline at their widths, the
// sorts, filters thinning what is tied to photos, the top's layouts and covers, the welcome note,
// place blocks, and the Map tab.
import type { Gallery } from "@markurtz/media-contract/gallery";
import { galleryPageSchema } from "@markurtz/content/schema";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { drawBlockMaps, resetOutlines } from "../../../../src/scripts/clients/map";
import { initDetailTabs } from "../../../../src/scripts/detail-tabs";
import { sizeBlocks } from "../../../../src/scripts/page-grid";
import type { Portal } from "../../../../src/scripts/clients/page";
import { loadSaved } from "../../../../src/scripts/clients/store";
import { fakeWorker, flush, GALLERY, openPortal, q, visible } from "../../../helpers/portal";

// The page's grid sizing, watched: the portal sizes its blocks again once their small maps draw.
vi.mock("../../../../src/scripts/page-grid", async (real) => {
  const mod = await real<typeof import("../../../../src/scripts/page-grid")>();
  return { ...mod, sizeBlocks: vi.fn<typeof mod.sizeBlocks>(mod.sizeBlocks) };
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
    const opened: string[] = [];
    document.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("a[data-lightbox]");
      if (a) {
        e.preventDefault();
        // The viewer opens on the link only where it shows: the timeline, not behind the map.
        const shows = a.closest("[hidden]") === null;
        opened.push(
          `${a.closest<HTMLElement>("[data-photo]")?.dataset["photo"] ?? ""}${shows ? "" : " hidden"}`,
        );
      }
    });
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
    const opened: string[] = [];
    document.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("a[data-lightbox]");
      if (a) {
        e.preventDefault();
        // The viewer opens on the link only where it shows: the timeline, not behind the map.
        const shows = a.closest("[hidden]") === null;
        opened.push(
          `${a.closest<HTMLElement>("[data-photo]")?.dataset["photo"] ?? ""}${shows ? "" : " hidden"}`,
        );
      }
    });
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
  beforeEach(resetOutlines);

  test("a place block names its towns as a line, a route, or on a small map", async () => {
    const photos = GALLERY.photos.map((x) =>
      x.id === "p1" ? Object.assign({}, x, { where: "Porch" }) : x,
    );
    const page = {
      blocks: [
        { id: "all", type: "place", places: "page", at: { before: "p1" } },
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
