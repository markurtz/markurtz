// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The shared list template: the toolbar (search, Sort menu, Filters button and panel), the count,
// the jump row, groups down a rail under the opening sort, priority timelines with sub-groups,
// and the empty views.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";
import { buildPost } from "../../helpers/builders";
import { fill } from "../../../src/lib/cards";
import type { Filter, ListItem } from "../../../src/lib/list";

const t = useTranslations();

const item = (year: number, more: Partial<ListItem> = {}): ListItem => ({
  card: {
    kind: "post",
    post: buildPost({ title: `Post ${year}`, date: `${year}-01-01` }),
  },
  year,
  name: `Post ${year}`,
  text: `post ${year}`,
  facets: { section: ["lab"], sub: ["projects"] },
  ...more,
});
const four = [2024, 2023, 2022, 2021].map((y) => item(y));

/** An item in a sub-group. */
const sub = (year: number, label: string, rank: number): ListItem =>
  item(year, { text: `${label} ${year}`, sub: { label, rank } });

const ids = (body: HTMLElement, sel: string): string[] =>
  [...body.querySelectorAll(sel)].map((s) => s.id);

describe("ListTemplate", { tags: ["sanity"] }, () => {
  test("lists every item under its year, with a jump row, the count and a Sort menu", async () => {
    const body = await mountSample("ListTemplate.astro", { noun: "posts", items: four });
    expect(ids(body, "section.rail")).toEqual(["y-2024", "y-2023", "y-2022", "y-2021"]);
    expect(body.querySelector("[data-groups]")?.hasAttribute("data-words")).toBe(false);
    const jump = body.querySelector(".tl-row nav.jump") as HTMLElement;
    expect(jump.hidden).toBe(false);
    expect([...jump.querySelectorAll("[data-jump]")].map((a) => a.textContent)).toEqual([
      "2024",
      "2023",
      "2022",
      "2021",
    ]);
    expect(body.querySelector("[data-count]")?.textContent?.trim()).toBe(
      fill("list.count", { n: 4, noun: "posts", order: t("sort.newFirst") }),
    );
    const sorts = [...body.querySelectorAll<HTMLOptionElement>("#sort option")];
    expect(sorts.map((o) => [o.value, o.textContent?.trim(), o.selected])).toEqual([
      ["new", t("sort.new"), true],
      ["az", t("sort.az"), false],
    ]);
    // Sort waits for the script; with no filters there's no Filters button or panel.
    expect((body.querySelector(".tb-sort") as HTMLElement).hidden).toBe(true);
    expect(body.querySelector("[data-filters-open], [data-filters]")).toBeNull();
    const list = body.querySelector("[data-list]") as HTMLElement;
    expect(list.dataset["first"]).toBe("new");
    expect(JSON.parse(list.dataset["sorts"] ?? "[]").map((s: { name: string }) => s.name)).toEqual([
      "new",
      "az",
    ]);
    // Each item carries its place under every sort.
    const li = body.querySelector("#y-2024 li") as HTMLElement;
    expect(li.getAttribute("data-k-new")).toBe("2024 0");
    expect(li.getAttribute("data-k-az")).not.toBeNull();
  });

  test("a group label that holds a guess shows its mark in the jump row, as in the heading, never the raw brackets", async () => {
    const seasons = ["\u27E6Spring\u27E7", "Summer", "Fall", "Winter"].map((label, n) =>
      item(2020 + n, { time: { group: n, label } }),
    );
    const body = await mountSample("ListTemplate.astro", { noun: "posts", items: seasons });
    const jump = [...body.querySelectorAll(".jump [data-jump]")].find((a) =>
      a.textContent?.includes("Spring"),
    ) as HTMLElement;
    expect(jump.textContent?.trim()).toBe("Spring");
    const heading = [...body.querySelectorAll(".rail-y")].find((h) =>
      h.textContent?.includes("Spring"),
    ) as HTMLElement;
    expect(jump.innerHTML.trim()).toBe(heading.innerHTML.trim());
    expect(jump.querySelector("*")).not.toBeNull();
  });

  test("one item is counted as one, without the jump row, and can hide its count", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: [item(2024)],
      noCount: true,
    });
    expect((body.querySelector("nav.jump") as HTMLElement).hidden).toBe(true);
    const count = body.querySelector("[data-count]") as HTMLElement;
    expect(count.textContent?.trim()).toBe(
      fill("list.count", { n: 1, noun: "post", order: t("sort.newFirst") }),
    );
    expect(count.className).toBe("count vh");
  });

  test("filters sit in one panel of groups, each pick with its chip words, and Show counts", async () => {
    const filters: Filter[] = [
      ["section", "lab", "Lab"],
      ["sub", "projects", "Projects"],
      ["sub", "nothing", "Nothing"],
    ];
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: four,
      filters,
      filterLabels: { section: "Section", sub: "Topic" },
      filterChips: { section: "In {value}" },
    });
    const open = body.querySelector("[data-filters-open]") as HTMLElement;
    expect(open.hidden).toBe(true);
    expect(open.getAttribute("aria-controls")).toBe("list-filters");
    const panel = body.querySelector("#list-filters") as HTMLElement;
    expect(panel.hidden).toBe(true);
    expect([...panel.querySelectorAll("legend")].map((l) => l.textContent?.trim())).toEqual([
      "Section",
      "Topic",
    ]);
    const picks = [...panel.querySelectorAll<HTMLElement>("[data-param]")];
    // An option that matches nothing is left out.
    expect(picks.map((b) => [b.dataset["param"], b.dataset["value"], b.dataset["chip"]])).toEqual([
      ["section", "lab", "In Lab"],
      ["sub", "projects", "Projects"],
    ]);
    expect(panel.querySelector("[data-filters-show]")?.textContent?.trim()).toBe(
      fill("list.show", { n: 4, noun: "posts" }),
    );
  });

  test("an own sort that opens the list groups it by its own headings", async () => {
    const items = [
      item(2024, { own: { group: 2, label: "Mains", rank: 0 } }),
      item(2023, { own: { group: 2, label: "Mains", rank: 1 } }),
      item(2022, { own: { group: 1, label: "Sides", rank: 0 } }),
    ];
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items,
      own: { id: "course", label: "By course", phrase: "by course", first: true },
    });
    expect(ids(body, "section.rail")).toEqual(["g-mains", "g-sides"]);
    // Word headings, not years, take the smaller style.
    expect(body.querySelector("[data-groups]")?.hasAttribute("data-words")).toBe(true);
    const sorts = [...body.querySelectorAll<HTMLOptionElement>("#sort option")];
    expect(sorts.map((o) => [o.value, o.selected])).toEqual([
      ["new", false],
      ["az", false],
      ["course", true],
    ]);
    const list = body.querySelector("[data-list]") as HTMLElement;
    expect(list.dataset["first"]).toBe("own");
    const own = JSON.parse(list.dataset["sorts"] ?? "[]")[2];
    expect([own.name, own.names]).toEqual(["course", { "1": "Sides", "2": "Mains" }]);
    expect(body.querySelector("[data-count]")?.textContent?.trim()).toBe(
      fill("list.count", { n: 3, noun: "posts", order: "by course" }),
    );
  });

  test("the empty view says nothing matches, with a way to clear the filters", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: four,
      icon: "blog",
    });
    const empty = body.querySelector("[data-empty]") as HTMLElement;
    expect(empty.hidden).toBe(true);
    expect(empty.querySelector(".empty-state-h")?.textContent).toBe(
      fill("list.none", { noun: "posts" }),
    );
    expect(empty.querySelector("[data-clear]")?.textContent?.trim()).toBe(t("list.clear"));
    expect(empty.querySelector("svg")).not.toBeNull();
  });

  test("a list with no items shows the shared empty state, with no toolbar, count or filters", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: [],
      icon: "experiments",
    });
    const box = body.querySelector(".empty-state");
    expect(box?.querySelector(".empty-state-h")?.textContent).toBe(
      fill("list.soon", { noun: "posts" }),
    );
    expect(box?.querySelector("svg")).not.toBeNull();
    expect(body.querySelector("[data-list], .toolbar, [data-count], [data-empty]")).toBeNull();
  });

  test("a priority timeline gives a group's sub-groups their own headings and rows; the jump row keeps to the groups", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      view: "priority",
      own: { id: "course", label: "By course", phrase: "by course", subs: true, first: true },
      items: [
        { ...sub(2024, "Beef", 1), own: { group: 3, label: "Mains", rank: 0 } },
        { ...sub(2024, "Chicken", 0), own: { group: 3, label: "Mains", rank: 1 } },
        ...[2, 2, 1, 1].map((g, k) =>
          item(2020 + k, { own: { group: g, label: g === 2 ? "Sides" : "Soups", rank: k } }),
        ),
      ],
    });
    const top = body.querySelector("#g-mains") as HTMLElement;
    expect(top.className).toBe("rail rail--subs");
    expect(top.querySelector(":scope > h2.rail-y")?.textContent).toBe("Mains");
    const parts = [...top.querySelectorAll(":scope > .rail-sub[data-part]")];
    expect(parts.map((p) => p.querySelector("h3.rail-s")?.textContent)).toEqual([
      "Chicken",
      "Beef",
    ]);
    expect(parts.map((p) => p.querySelector("li")?.getAttribute("data-sr"))).toEqual(["0", "1"]);
    expect(body.querySelectorAll("[data-part]")).toHaveLength(2);
    expect(
      body.querySelectorAll("section.rail:not(.rail--subs) > ul.view--priority"),
    ).not.toHaveLength(0);
    expect(body.querySelectorAll(".jump [data-jump]")).toHaveLength(
      body.querySelectorAll("[data-groups] > section").length,
    );
  });

  test("an even priority timeline gives every item a third, and says so for the browser", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      view: "priority",
      even: true,
      items: [item(2024, { priority: 3 }), item(2024), item(2024, { priority: 2 })],
    });
    expect((body.querySelector("[data-list]") as HTMLElement).hasAttribute("data-even")).toBe(true);
    expect([...body.querySelectorAll("li[data-w]")].map((li) => li.getAttribute("data-w"))).toEqual(
      ["2", "2", "2"],
    );
  });

  test("a sub-group's items without a label sit first, under the group's heading alone", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      view: "priority",
      own: { id: "course", label: "By course", phrase: "by course", subs: true, first: true },
      items: [
        item(2024, { sub: { label: "Beef", rank: 0 }, own: { group: 1, label: "Mains", rank: 0 } }),
        item(2024, { own: { group: 1, label: "Mains", rank: 1 } }),
      ],
    });
    const parts = [...body.querySelectorAll("#g-mains > [data-part]")];
    expect(parts.map((p) => p.querySelector(".rail-s")?.textContent ?? null)).toEqual([
      null,
      "Beef",
    ]);
  });

  test("an item a group helper copied stops the build, instead of drawing a card that sorts last", async () => {
    vi.resetModules();
    vi.doMock("../../../src/lib/list", async (original) => {
      const real = await original<typeof import("../../../src/lib/list")>();
      const copied: typeof real.sortGroups = (...given) =>
        real
          .sortGroups(...given)
          .map((g) => Object.assign({}, g, { items: structuredClone(g.items) }));
      return { ...real, sortGroups: copied };
    });
    onTestFinished(() => {
      vi.doUnmock("../../../src/lib/list");
      vi.resetModules();
    });
    const fresh = await import("../../helpers/components");
    await expect(fresh.mountSample("ListTemplate.astro", { items: four })).rejects.toThrow(
      "an item lost its sort keys",
    );
  });
});
