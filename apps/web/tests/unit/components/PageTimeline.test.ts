// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's timeline from its page document: a rail row per day and per section, labeled by the
// days a section spans, blocks beside their photos, widths from compose(), and a written page with
// no rail.
import { describe, expect, test } from "vitest";
import { componentOf, mountSample } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";
import { aboutOf } from "../../../src/lib/about";
import { pageItems } from "../../../src/lib/page-items";
import { toolbarFacets, toolbarWords } from "../../../src/lib/page-toolbar";
import {
  SAMPLE_LAYOUT,
  SAMPLE_PATH,
  SAMPLE_RECORD,
  withSampleRecord,
} from "../../helpers/page-sample";

const timeline = async (props: Record<string, unknown> = {}): Promise<HTMLElement> => {
  withSampleRecord(SAMPLE_PATH);
  return (
    await mountSample("PageTimeline.astro", {
      path: SAMPLE_PATH,
      record: SAMPLE_RECORD,
      layout: SAMPLE_LAYOUT,
      links: undefined,
      alt: undefined,
      ...props,
    })
  ).querySelector(".ptl") as HTMLElement;
};

const cells = (row: Element | null | undefined): string[] =>
  [...(row?.querySelectorAll("[data-cell]") ?? [])].map(
    (c) => (c as HTMLElement).dataset["cell"] as string,
  );

describe("PageTimeline", { tags: ["sanity"] }, () => {
  test("a day per row and the section as its own row, labeled by its days", async () => {
    const ptl = await timeline();
    const rows = [...ptl.querySelectorAll("section[data-moment]")] as HTMLElement[];
    expect(rows.map((r) => r.id)).toEqual(["day-1", "kayaking"]);
    expect(rows.map((r) => r.querySelector("h2")?.firstChild?.textContent)).toEqual([
      "Day 1",
      "Day 3",
    ]);
    expect(rows[0]?.querySelector("h2 small")?.textContent).toBe("2 photos");
    expect(rows[1]?.querySelector("h2 small")?.textContent).toBe("2 photos · 1 film");
    // Fewer than three rows: no jump line.
    expect(ptl.querySelector(".tl-row")).toBeNull();
  });

  test("blocks sit by time, beside their photo, and at the section's edges", async () => {
    const ptl = await timeline();
    expect(cells(ptl.querySelector("#day-1"))).toEqual(["b:arrival", "i:1", "i:2", "b:cold"]);
    expect(cells(ptl.querySelector("#kayaking"))).toEqual([
      "b:start",
      "i:3",
      "i:4",
      "i:5",
      "b:route",
    ]);
    const sec = ptl.querySelector("#kayaking") as HTMLElement;
    expect(sec.querySelector(".pg-title")?.textContent).toBe("Kayaking");
    expect(sec.querySelector(".pg-words")?.innerHTML).toContain("Two days on the water.");
    expect(ptl.querySelector("#arrival .prose strong")?.textContent).toBe("Ushuaia");
  });

  test("widths: words the whole row, a note its own, a priority 2 photo two columns, a portrait one", async () => {
    const ptl = await timeline();
    const cls = (cell: string): string =>
      (ptl.querySelector(`[data-cell="${cell}"]`) as HTMLElement).className;
    expect(cls("b:arrival")).toContain("pg-3");
    expect(cls("b:cold")).toContain("pg-1");
    expect(cls("b:cold")).toContain("pg-note");
    expect(cls("i:3")).toContain("pg-2");
    expect(cls("i:2")).toMatch(/pg-1 pg-p/);
  });

  test("a film plays in the viewer with its poster; photos open their files", async () => {
    const ptl = await timeline();
    const film = ptl.querySelector('[data-cell="i:5"] a') as HTMLAnchorElement;
    expect(film.dataset["film"]).toMatch(/sample-trip\/05/);
    expect(film.querySelector(".pg-play")).not.toBeNull();
    const photo = ptl.querySelector('[data-cell="i:1"] a') as HTMLAnchorElement;
    expect(photo.dataset["full"]).toMatch(/sample-trip\/01/);
    expect(photo.querySelector("img:not(.pic-blur)")?.getAttribute("alt")).toBe(
      "The harbor at dawn",
    );
  });

  test("a place block lists the page's towns as a route", async () => {
    const ptl = await timeline();
    expect(ptl.querySelector("#route .pg-line")?.textContent?.trim()).toBe(
      "Ushuaia → Port Lockroy",
    );
  });

  test("three rows get a jump line; a film the top plays leads the set and leaves the grid", async () => {
    const ptl = await timeline({
      layout: { ...SAMPLE_LAYOUT, sections: [], blocks: [] },
      leave: [5],
      film: { key: `${SAMPLE_PATH}/05` },
      filmLink: "https://markurtz.com/studio/albums/sample-trip/film/",
    });
    expect(ptl.querySelector(".tl-row nav")).toBeNull();
    expect(ptl.querySelector('[data-cell="i:5"]')).toBeNull();
    expect(ptl.dataset["filmLink"]).toMatch(/\/film\/$/);
    // The film's page has an About, so the viewer offers its info button.
    expect(ptl.dataset["filmAbout"]).toBe("");
    const three = await timeline({
      layout: {
        ...SAMPLE_LAYOUT,
        sections: [{ id: "harbor", rule: { items: [2] } }],
        blocks: [],
      },
    });
    expect([...three.querySelectorAll(".tl-row nav a")].map((a) => a.textContent)).toEqual([
      "Day 1",
      "Day 1",
      "Day 3",
    ]);
  });

  test("links and words for each photo come from the page when it gives them", async () => {
    const ptl = await timeline({
      alt: (n: number) => `Photo ${n}`,
      links: (n: number) => ({
        page: `https://markurtz.com/x/${n}/`,
        embed: `https://markurtz.com/embed/x/${n}/`,
        local: `x/${n}/`,
        label: `photo ${n}`,
      }),
    });
    const a = ptl.querySelector('[data-cell="i:1"] a') as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("x/1/");
    // Its page has an About; without pages of their own the photos have none.
    expect(a.dataset["about"]).toBe("");
    const bare = await timeline();
    expect(
      (bare.querySelector('[data-cell="i:1"] a') as HTMLElement).dataset["about"],
    ).toBeUndefined();
    expect(a.querySelector("img:not(.pic-blur)")?.getAttribute("alt")).toBe("Photo 1");
    expect(ptl.querySelectorAll('[data-cell="i:1"] .tile-acts button').length).toBeGreaterThan(0);
  });

  test("a written page has no rail: its sections head their blocks in order", async () => {
    const ptl = await timeline({
      layout: {
        flow: "written",
        sections: [{ id: "later", title: "Later on" }],
        blocks: [
          { id: "first", type: "text", text: "Hello." },
          { id: "pics", type: "media", items: [1, 3], caption: "Two photos." },
          { id: "after", type: "note", text: "Bye.", at: { start: "later" } },
        ],
      },
    });
    expect(ptl.classList.contains("ptl--written")).toBe(true);
    expect(ptl.querySelector(".rail-y")).toBeNull();
    expect(ptl.querySelector("#later h2.pg-title")?.textContent).toBe("Later on");
    expect(cells(ptl.querySelector("#lead"))).toEqual(["b:first", "i:1", "i:3"]);
    expect(cells(ptl.querySelector("#later"))).toEqual(["b:after"]);
  });

  test("a page with no record shows no rows", async () => {
    const ptl = await timeline({
      record: undefined,
      path: "studio/albums/none-such",
      layout: { flow: "time", sections: [], blocks: [] },
    });
    expect(ptl.querySelectorAll("section")).toHaveLength(0);
  });
});

describe("the album sample the end-to-end tests show", { tags: ["sanity"] }, () => {
  test("its HTML is the sample album's top, toolbar, timeline and a photo's About", async () => {
    // The real albums have too few photos for sections, filters or a slideshow, so the browser
    // tests (apps/web/tests/e2e/page-format.spec.ts) show this snapshot, tests/fixtures/
    // page-sample.snap, in Antarctica's place. Rewrite it with `vitest run -u` when these
    // components change.
    const path = "studio/albums/antarctica";
    withSampleRecord(path);
    const at = `${path}/`;
    const record = SAMPLE_RECORD;
    const items = pageItems(path, record);
    const top = await renderComponent(
      await componentOf("DetailTop.astro"),
      {
        up: ["Studio", "studio/"],
        title: "Sample trip",
        mode: "behind",
        cover: { img: `${path}/01` },
        slides: [`${path}/02`, `${path}/03`],
        chips: [{ text: "2024" }],
        share: { page: "https://markurtz.com/x/", credit: "Credit", label: "Sample trip" },
      },
      at,
    );
    const toolbar = await renderComponent(
      await componentOf("PageToolbar.astro"),
      { id: "album-q", facets: toolbarFacets(items), words: toolbarWords() },
      at,
    );
    const story = await renderComponent(
      await componentOf("PageTimeline.astro"),
      {
        path,
        record,
        layout: SAMPLE_LAYOUT,
        caption: "Sample trip",
        toolbar: { places: {} },
        links: (n: number) => ({
          page: `https://markurtz.com/${path}/0${n}/`,
          embed: `https://markurtz.com/embed/${path}/0${n}/`,
          local: `0${n}/`,
          label: `photo ${n}`,
        }),
      },
      at,
    );
    const about = await renderComponent(
      await componentOf("AboutPanel.astro"),
      { id: "about", about: aboutOf(path, 3, SAMPLE_LAYOUT) },
      `${path}/03/`,
    );
    const html = [
      // REUSE-IgnoreStart
      "<!-- SPDX-License-Identifier: Apache-2.0 -->",
      "<!-- SPDX-FileCopyrightText: Copyright contributors to the markurtz project -->",
      // REUSE-IgnoreEnd
      top,
      `<div class="frame dv-panels" data-page-panels>${toolbar}<section class="dv-panel" id="timeline">${story}</section></div>`,
      "<!-- about -->",
      about,
      "",
    ].join("\n");
    await expect(html).toMatchFileSnapshot("../../fixtures/page-sample.snap");
  });
});
