// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A block in a page's grid: words, a note, and a place in each of its five looks.
import { describe, expect, test } from "vitest";
import type { Block } from "@markurtz/page-format/schema";
import { mountSample } from "../../helpers/components";
import { pageItems } from "../../../src/lib/page-items";
import { SAMPLE_LAYOUT, SAMPLE_PATH, SAMPLE_RECORD } from "../../helpers/page-sample";

const ITEMS = pageItems(SAMPLE_PATH, SAMPLE_RECORD);
const TWO = [
  { name: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] },
  { name: "Port Lockroy", pin: [-64.8, -63.5] },
];

const block = async (b: Block, props: Record<string, unknown> = {}): Promise<HTMLElement> =>
  (await mountSample("PageBlock.astro", { block: b, items: ITEMS, cell: `b:${b.id}`, ...props }))
    .firstElementChild as HTMLElement;

describe("PageBlock", { tags: ["sanity"] }, () => {
  test("words and a note hold their HTML, as wide as their width", async () => {
    const text = await block(
      { id: "w", type: "text", text: "x" },
      { width: 2, html: "<p>Hello <em>there</em></p>" },
    );
    expect(text.className).toBe("pg-b pg-2 pg-text");
    expect(text.querySelector(".prose em")?.textContent).toBe("there");
    expect(text.dataset["cell"]).toBe("b:w");
    const note = await block({ id: "n", type: "note", text: "x" }, { html: "<p>Careful</p>" });
    expect(note.querySelector("aside.prose")?.textContent).toBe("Careful");
  });

  test.each([
    ["line", ".pg-line", "Ushuaia, Argentina · Port Lockroy", false],
    ["route-line", ".pg-line", "Ushuaia → Port Lockroy", false],
    ["map-card", ".pg-mapcard figcaption", "Ushuaia, Argentina · Port Lockroy", true],
    ["route-map", ".pg-mapcard figcaption", "Ushuaia → Port Lockroy", true],
  ] as const)("a place as a %s", async (look, sel, words, map) => {
    const li = await block({ id: "p", type: "place", places: TWO as never, look });
    expect(li.querySelector(sel)?.textContent?.trim()).toBe(words);
    expect(li.querySelector("svg.pmap") !== null).toBe(map);
    expect(li.querySelector(".pmap-route") !== null).toBe(look === "route-map");
  });

  test("a text card lists each place", async () => {
    const li = await block({ id: "p", type: "place", places: TWO as never, look: "text-card" });
    expect(li.querySelector(".pg-card-h")?.textContent?.trim()).toBe("Places");
    expect([...li.querySelectorAll(".pg-card ul li")].map((x) => x.textContent?.trim())).toEqual([
      "Ushuaia, Argentina",
      "Port Lockroy",
    ]);
    const one = await block({
      id: "p",
      type: "place",
      places: [TWO[0]] as never,
      look: "text-card",
    });
    expect(one.querySelector(".pg-card-h")?.textContent?.trim()).toBe("Place");
  });

  test("places from the page, a section and the photos nearby; none shows nothing", async () => {
    const page = await block({ id: "p", type: "place", places: "page", look: "route-line" });
    expect(page.textContent?.trim()).toBe("Ushuaia → Port Lockroy");
    // A photo with no place, and a country with no town, are named by what they have.
    const loose = await block(
      { id: "p", type: "place", places: "nearby", look: "line" },
      {
        near: [
          { id: 9, kind: "photo", key: "x", w: 1, h: 1 },
          { id: 8, kind: "photo", key: "x", w: 1, h: 1, place: { country: "Chile" } },
        ],
      },
    );
    expect(loose.textContent?.trim()).toBe("Chile");
    const sec = await block(
      {
        id: "p",
        type: "place",
        places: { section: "kayaking" },
        look: "line",
      },
      { layout: SAMPLE_LAYOUT },
    );
    expect(sec.textContent?.trim()).toBe("Port Lockroy, Antarctica");
    const near = await block(
      { id: "p", type: "place", places: "nearby", look: "line" },
      { near: ITEMS.slice(0, 1) },
    );
    expect(near.textContent?.trim()).toBe("Ushuaia, Argentina");
    document.body.innerHTML = "";
    expect(
      await block({ id: "p", type: "place", places: "nearby", look: "line" }, { near: [] }),
    ).toBeNull();
  });
});
