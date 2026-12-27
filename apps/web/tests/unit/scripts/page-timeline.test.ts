// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's timeline with its toolbar: each change lays the page out again with compose(), moving
// the build's own cells into their rows; filters thin the rows, the count and the map's places,
// A to Z is one flat grid, and Sort leaves while the map shows.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { componentOf, SAMPLES } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";
import { buildRecord } from "../../helpers/builders";
import {
  SAMPLE_FILES,
  SAMPLE_LAYOUT,
  SAMPLE_PATH,
  SAMPLE_RECORD,
  withSampleMedia,
} from "../../helpers/page-sample";
import { initPageTimelines } from "../../../src/scripts/page-timeline";
import { MAP_REDRAW } from "../../../src/scripts/map";

const PLACES = { "Ushuaia, Argentina": [1, 2], "Port Lockroy, Antarctica": [3, 4, 5] };

const mountPanel = async (
  map = true,
  record = SAMPLE_RECORD,
  layout = SAMPLE_LAYOUT,
): Promise<HTMLElement> => {
  withSampleMedia();
  const toolbar = await renderComponent(await componentOf("PageToolbar.astro"), {
    ...SAMPLES["PageToolbar.astro"]?.props,
    facets: [
      {
        id: "place",
        label: "Place",
        values: [
          { value: "Ushuaia", label: "Ushuaia", n: 2 },
          { value: "Port Lockroy", label: "Port Lockroy", n: 3 },
        ],
      },
    ],
  });
  const timeline = await renderComponent(await componentOf("PageTimeline.astro"), {
    path: SAMPLE_PATH,
    record,
    layout,
    caption: "Sample trip",
    toolbar: { places: PLACES },
  });
  const mapPanel = map
    ? `<section data-panel="map" hidden><figure data-map><svg><g class="smap-pin" data-label="Ushuaia, Argentina"></g><g class="smap-pin" data-label="Port Lockroy, Antarctica"></g></svg></figure><ul><li data-label="Ushuaia, Argentina">Ushuaia</li><li data-label="Port Lockroy, Antarctica">Port Lockroy</li></ul></section>`
    : "";
  document.body.innerHTML = `<div data-page-panels>${toolbar}<section>${timeline}</section>${mapPanel}</div>`;
  return document.body;
};

const q = <T extends Element = HTMLElement>(sel: string): T =>
  document.querySelector(sel) as unknown as T;
const rows = (): string[][] =>
  [...document.querySelectorAll<HTMLElement>(".ptl section[data-moment]")].map((r) =>
    [r.id].concat(
      [...r.querySelectorAll<HTMLElement>("[data-cell]")].map((c) => c.dataset["cell"] as string),
    ),
  );
/** Picks a sort in the toolbar. */
const sortBy = (value: string): void => {
  const select = q<HTMLSelectElement>("[data-tb-sort-box] select");
  select.value = value;
  expect(select.value).toBe(value);
  select.dispatchEvent(new Event("change"));
};
/** Presses a place in the toolbar's Filter menu: on, or off again. */
const pressPlace = (name: string): void =>
  q<HTMLButtonElement>(`.cg-pop .chip[data-v="${name}"]`).click();

beforeEach(async () => {
  await mountPanel();
  initPageTimelines();
});

describe("page timeline", { tags: ["sanity"] }, () => {
  test("the build carries the layout and photos; the first layout is the build's own", () => {
    expect(q("[data-toolbar]").hidden).toBe(false);
    expect(rows()).toEqual([
      ["day-1", "b:arrival", "i:1", "i:2", "b:cold"],
      ["kayaking", "b:start", "i:3", "i:4", "i:5", "b:route"],
    ]);
    expect(q("[data-tb-count]").textContent).toBe("5 photos");
    // The map is hidden: the timeline shows, and Sort with it.
    expect(q("[data-tb-sort-box]").hidden).toBe(false);
  });

  test("newest first turns the rows and the photos in them around", () => {
    sortBy("newest");
    expect(rows().map((r) => r[0])).toEqual(["kayaking", "day-1"]);
    expect(rows()[1]).toContain("i:2");
    expect(rows()[1]?.indexOf("i:2")).toBeLessThan(rows()[1]?.indexOf("i:1") as number);
  });

  test("A to Z is one grid with no rail labels and no jump line", () => {
    sortBy("az");
    const ptl = q(".ptl");
    expect(ptl.classList.contains("ptl--flat")).toBe(true);
    const all = [...ptl.querySelectorAll<HTMLElement>("section[data-moment]")];
    expect(all).toHaveLength(1);
    expect(all[0]?.querySelector("h2")?.hidden).toBe(true);
    // Words tied to the story leave; the photos stay.
    expect(
      rows()[0]
        ?.filter((c) => c.startsWith("i:"))
        .toSorted(),
    ).toEqual(["i:1", "i:2", "i:3", "i:4", "i:5"]);
    expect(q("[data-tb-jumps]").hidden).toBe(true);
  });

  test("a filter thins the rows, the count and the map's places", () => {
    q<HTMLButtonElement>('.chip[data-v="Ushuaia"]').click();
    expect(rows().map((r) => r[0])).toEqual(["day-1"]);
    expect(rows()[0]).toContain("i:1");
    expect(rows()[0]).not.toContain("i:3");
    expect(q("[data-tb-count]").textContent).toBe("2 of 5 photos");
    const off = [...document.querySelectorAll<SVGElement>(".smap-pin")].map((p) =>
      p.classList.contains("is-off"),
    );
    expect(off).toEqual([false, true]);
    expect(
      [...document.querySelectorAll<HTMLElement>("li[data-label]")].map((l) => l.hidden),
    ).toEqual([false, true]);
  });

  test("a filter asks the page's map to group its pins again", () => {
    const asked = vi.fn<() => void>();
    q("[data-map]").addEventListener(MAP_REDRAW, asked);
    q<HTMLButtonElement>('.chip[data-v="Ushuaia"]').click();
    expect(asked).toHaveBeenCalledOnce();
  });

  test("a cell takes the width its row gives it, whatever it was drawn at", () => {
    const cell = q('[data-cell="i:3"]');
    const built = cell.className;
    const other = built.includes("pg-3") ? "pg-1" : "pg-3";
    cell.className = built.replace(/pg-[1-3]/, other);
    // The build's own order gives the build's own widths, and leaves the cell's other classes.
    sortBy("oldest");
    expect(cell.className).toBe(built);
  });

  test("each new jump line is watched for the part on screen", () => {
    const watched: string[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe(el: Element): void {
          watched.push(el.id);
        }
        disconnect(): void {}
      },
    );
    sortBy("newest");
    expect(watched).toEqual(["kayaking", "day-1"]);
    vi.unstubAllGlobals();
  });

  test("a written page, whose rows have no rail label, lays out without one", async () => {
    await mountPanel(false, SAMPLE_RECORD, { ...SAMPLE_LAYOUT, flow: "written" });
    expect(document.querySelector(".ptl h2.rail-y")).toBeNull();
    initPageTimelines();
    expect(() => sortBy("newest")).not.toThrow();
    expect(rows().flat()).toContain("i:1");
  });

  test("a search with no match shows the no-match line; clearing brings every photo back", () => {
    const input = q<HTMLInputElement>("[data-tb-search] input");
    input.value = "nothing like this";
    input.dispatchEvent(new Event("input"));
    expect(rows()).toEqual([]);
    expect(q("[data-tb-empty]").hidden).toBe(false);
    q<HTMLButtonElement>("[data-tb-empty] [data-tb-clear]").click();
    expect(rows()).toHaveLength(2);
    expect(q("[data-tb-count]").textContent).toBe("5 photos");
  });

  test("a row the build did not draw is made like the build's", () => {
    // Sorted newest first with only Port Lockroy on, then back: rows are reused, never doubled.
    pressPlace("Port Lockroy");
    sortBy("newest");
    expect(rows().map((r) => r[0])).toEqual(["kayaking"]);
    pressPlace("Port Lockroy");
    sortBy("oldest");
    expect(document.querySelectorAll("#day-1")).toHaveLength(1);
    sortBy("az");
    const flat = q(".ptl section[data-moment]");
    expect(flat.querySelector(".pg-box ul.pgrid")).not.toBeNull();
    expect(flat.getAttribute("aria-label")).not.toBeNull();
  });

  test("Sort leaves while the map shows", async () => {
    q("[data-panel='map']").hidden = false;
    await Promise.resolve();
    expect(q("[data-tb-sort-box]").hidden).toBe(true);
  });

  test("a page without a map; every timeline with a toolbar is wired", async () => {
    await mountPanel(false);
    initPageTimelines();
    expect(q("[data-toolbar]").hidden).toBe(false);
    expect(q("[data-tb-sort-box]").hidden).toBe(false);
  });

  test("one photo is counted as one", async () => {
    await mountPanel(false, buildRecord({ files: SAMPLE_FILES.slice(0, 1) }));
    initPageTimelines();
    expect(q("[data-tb-count]").textContent).toBe("1 photo");
  });
});
