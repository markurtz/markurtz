// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The toolbar over a page's photos as the build draws it: hidden until its script runs, a facet with
// tags to choose shown, one without hidden, a facet left for the script ready to fill, and Sort
// only when asked for.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("PageToolbar", { tags: ["sanity"] }, () => {
  test("search, the Filter menu's facets and Sort, hidden until the script runs", async () => {
    const body = await mountSample("PageToolbar.astro");
    const bar = body.querySelector("[data-toolbar]") as HTMLElement;
    expect(bar.hidden).toBe(true);
    expect(bar.dataset["remove"]).toContain("{name}");
    expect(bar.querySelector<HTMLInputElement>("#page-q")?.type).toBe("search");
    expect(bar.querySelector("label[for='page-q']")?.textContent?.trim()).toBe("Search photos");
    const facets = [...bar.querySelectorAll<HTMLElement>("[data-facet]")];
    expect(facets.map((f) => [f.dataset["facet"], f.hidden])).toEqual([
      ["who", false],
      ["what", true],
      ["scene", true],
    ]);
    // Each group of choices is a named group, not a heading, so a page's headings skip no level.
    expect(facets.map((f) => [f.tagName, f.querySelector("legend")?.textContent])).toContainEqual([
      "FIELDSET",
      "Who",
    ]);
    expect(bar.querySelector("h1, h2, h3, h4")).toBeNull();
    const chips = [...bar.querySelectorAll<HTMLElement>(".chip")];
    expect(chips.map((c) => [c.dataset["f"], c.dataset["v"], c.textContent?.trim()])).toEqual([
      ["who", "Ali", "Ali 2"],
      ["who", "Sam", "Sam 1"],
    ]);
    expect((bar.querySelector("[data-tb-filter]") as HTMLElement).hidden).toBe(false);
    expect(
      [...bar.querySelectorAll<HTMLOptionElement>("[data-tb-sort] option")].map((o) => o.value),
    ).toEqual(["oldest", "newest", "az"]);
  });

  test("no facet with tags hides the Filter menu; Sort can be left out", async () => {
    const body = await mountSample("PageToolbar.astro", {
      facets: [{ id: "who", label: "Who", values: [] }],
      sort: false,
    });
    expect((body.querySelector("[data-tb-filter]") as HTMLElement).hidden).toBe(true);
    expect(body.querySelector("[data-tb-sort]")).toBeNull();
  });
});
