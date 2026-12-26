// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The portal's Map tab, redrawn as the filters change: the map taken away is stopped first, and a
// drawing that was waiting on the outlines never comes back over a newer one.
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { drawMap, resetOutlines, townsOf } from "../../../../src/scripts/clients/map";
import type { Portal } from "../../../../src/scripts/clients/page";

const GALLERY = {
  places: {
    Garden: { pin: [42.36, -71.06], country: "United States" },
    Porch: { pin: [41.5, -70.5] },
  },
} as unknown as Gallery;

const photo = (id: string, where?: string): Photo => ({ id, where }) as unknown as Photo;

const GARDEN = [photo("p1", "Garden"), photo("p2", "Garden"), photo("p3", "Porch")];

/** A portal with only what the map asks of it: its panel, its town list and the map's template. */
const portal = (): Portal => {
  document.body.innerHTML = `<div data-countries="/countries.json">
    <div data-map-panel><ul data-towns></ul></div>
  </div>`;
  const root = document.body.firstElementChild as HTMLElement;
  return {
    root,
    el: (sel: string) => root.querySelector(sel) as HTMLElement,
    tpl: () => {
      const fig = document.createElement("figure");
      fig.dataset["map"] = "";
      fig.innerHTML = `<svg></svg><button data-map-out hidden></button>`;
      return fig;
    },
    t: (key: string) => key,
  } as unknown as Portal;
};

/** The outlines' answer, held until the test lets it go. */
const heldOutlines = (): (() => void) => {
  const gate: { open: () => void } = { open: () => undefined };
  const held = new Promise<void>((done) => {
    gate.open = done;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => {
      await held;
      return Response.json([]);
    }),
  );
  return () => gate.open();
};

const maps = (): number => document.querySelectorAll("[data-map-panel] [data-map]").length;

describe("the Map tab's map", { tags: ["sanity"] }, () => {
  beforeEach(resetOutlines);
  afterEach(() => vi.unstubAllGlobals());

  test("towns are the pinned places of the photos showing, in the order they first show", () => {
    expect(townsOf(GALLERY, [...GARDEN, photo("p4"), photo("p5", "Nowhere")])).toEqual([
      { name: "Garden", pin: [42.36, -71.06], country: "United States", photos: ["p1", "p2"] },
      { name: "Porch", pin: [41.5, -70.5], country: undefined, photos: ["p3"] },
    ]);
  });

  test("a drawing still waiting on the outlines stays away once a newer one found no towns", async () => {
    const go = heldOutlines();
    const p = portal();
    const first = drawMap(p, GALLERY, GARDEN);
    // The filters now leave no pinned town: the list empties at once, with no map to wait for.
    await drawMap(p, GALLERY, [photo("p4")]);
    go();
    await first;
    expect(maps()).toBe(0);
    expect(document.querySelector("[data-towns]")?.children).toHaveLength(0);
  });

  test("of two drawings waiting on the outlines, only the newer one's map is put up", async () => {
    const go = heldOutlines();
    const p = portal();
    const first = drawMap(p, GALLERY, GARDEN);
    const second = drawMap(p, GALLERY, [photo("p3", "Porch")]);
    go();
    await Promise.all([first, second]);
    expect(maps()).toBe(1);
    expect(
      [...document.querySelectorAll<SVGElement>(".smap-pin[data-town]")].map(
        (pin) => pin.dataset["town"],
      ),
    ).toEqual(["Porch"]);
  });

  test("a map a new drawing takes away stops watching its size and the page", async () => {
    heldOutlines()();
    const disconnect = vi.fn<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect = disconnect;
      },
    );
    const listened = vi.spyOn(document, "addEventListener");
    const p = portal();
    await drawMap(p, GALLERY, GARDEN);
    const signal = listened.mock.calls.find(([type]) => type === "astro:after-swap")?.[2] as {
      signal: AbortSignal;
    };
    expect(signal.signal.aborted).toBe(false);
    await drawMap(p, GALLERY, [photo("p3", "Porch")]);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(signal.signal.aborted).toBe(true);
    expect(maps()).toBe(1);
    listened.mockRestore();
  });
});
