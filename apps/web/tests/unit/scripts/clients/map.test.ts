// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The portal's Map tab, redrawn as the filters change: the map taken away is stopped first, and a
// drawing that was waiting on the outlines never comes back over a newer one.
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { project } from "../../../../src/lib/map-shapes";
import type { Portal } from "../../../../src/scripts/clients/page";
import { fakeResizeObserver } from "../../../helpers/stand-ins";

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

let drawMap: typeof import("../../../../src/scripts/clients/map").drawMap;

/** The site's outlines: one country, which holds the garden. */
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

/** The outlines' answer, held until the test lets it go. */
const heldOutlines = (outlines: unknown = []): (() => void) => {
  const gate: { open: () => void } = { open: () => undefined };
  const held = new Promise<void>((done) => {
    gate.open = done;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => {
      await held;
      return Response.json(outlines);
    }),
  );
  return () => gate.open();
};

const maps = (): number => document.querySelectorAll("[data-map-panel] [data-map]").length;

/** Where a pin sits, as its attributes say it. */
const pinAt = (pin: readonly [number, number]): string[] => project(pin).map((v) => v.toFixed(2));

describe("the Map tab's map", { tags: ["sanity"] }, () => {
  // A fresh copy of the script, which has asked for no outlines yet.
  beforeEach(async () => {
    vi.resetModules();
    ({ drawMap } = await import("../../../../src/scripts/clients/map"));
  });
  afterEach(() => vi.unstubAllGlobals());

  test("towns are the pinned places of the photos showing, in the order they first show", async () => {
    heldOutlines(COUNTRIES)();
    await drawMap(portal(), GALLERY, [...GARDEN, photo("p4"), photo("p5", "Nowhere")]);
    const listed = [...document.querySelectorAll<HTMLElement>("[data-towns] [data-town]")];
    expect(listed.map((b) => b.dataset["town"])).toEqual(["Garden", "Porch"]);
    expect(
      [...document.querySelectorAll<SVGElement>(".smap-pin")].map((a) => [
        a.dataset["town"],
        a.dataset["albums"],
        [a.dataset["x"], a.dataset["y"]],
      ]),
    ).toEqual([
      ["Garden", "p1 p2", pinAt([42.36, -71.06])],
      ["Porch", "p3", pinAt([41.5, -70.5])],
    ]);
    // The garden's country is tinted; the porch names none.
    expect(document.querySelectorAll(".smap-c--on")).toHaveLength(1);
    await drawMap(portal(), GALLERY, [photo("p3", "Porch")]);
    expect(document.querySelectorAll(".smap-c")).toHaveLength(1);
    expect(document.querySelectorAll(".smap-c--on")).toHaveLength(0);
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
    const { disconnect } = fakeResizeObserver();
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
