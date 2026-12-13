// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The shared list template: the pinned band, filters with counts and
// sub-labels, search, years, the count line, groups and rails, the jump bar, and the empty text.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildPost } from "../../helpers/builders";
import { fill } from "../../../src/lib/cards";
import type { Filter, Group, ListItem } from "../../../src/lib/list";

const item = (year: number, more: Partial<ListItem> = {}): ListItem => ({
  card: { kind: "post", post: buildPost({ title: `Post ${year}`, date: `${year}-01-01` }) },
  year,
  text: `post ${year}`,
  facets: { section: ["lab"], sub: ["projects"] },
  ...more,
});
const four = [2024, 2023, 2022, 2021].map((y) => item(y));

describe("ListTemplate", { tags: ["sanity"] }, () => {
  test("lists every item under its year, with a jump bar and the count", async () => {
    const body = await mountSample("ListTemplate.astro", { noun: "posts", items: four });
    expect([...body.querySelectorAll("section.rail")].map((s) => s.id)).toEqual([
      "y-2024",
      "y-2023",
      "y-2022",
      "y-2021",
    ]);
    expect(body.querySelector(".tl-row nav.jump")).not.toBeNull();
    expect(body.querySelector("[data-count]")?.textContent?.trim()).toBe("4 posts, newest first");
    expect([...body.querySelectorAll("#year option")].map((o) => o.textContent)).toEqual([
      t("list.allYears"),
      "2024",
      "2023",
      "2022",
      "2021",
    ]);
    expect(body.querySelector(".seg")).toBeNull();
    expect(body.querySelector("[data-pinned]")).toBeNull();
  });

  test("one item is counted as one, without the jump bar, and can hide its count", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: [item(2024)],
      countPlain: true,
      noCount: true,
    });
    expect(body.querySelector(".tl-row")).toBeNull();
    const count = body.querySelector("[data-count]") as HTMLElement;
    expect(count.textContent?.trim()).toBe("1 post");
    expect(count.className).toBe("count vh");
  });

  test("filters show their counts; a section's topics sit in a closed row under the switch", async () => {
    const filters: Filter[] = [
      ["section", "lab", "Lab"],
      ["sub", "projects", "Projects", "lab"],
    ];
    const list = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: four,
      filters,
      filterLabel: "Filter",
    });
    const seg = list.querySelector(".seg") as HTMLElement;
    expect(seg.getAttribute("aria-label")).toBe("Filter");
    const [all, top, ...rest] = [...seg.querySelectorAll("a")] as HTMLElement[];
    expect(all?.textContent).toBe(`${t("list.all")}4`);
    expect(top?.getAttribute("href")).toBe("?section=lab");
    expect(rest).toHaveLength(0);
    const row = list.querySelector('.seg-row[data-for="lab"]') as HTMLElement;
    expect(row.hasAttribute("inert")).toBe(true);
    expect(row.hasAttribute("data-open")).toBe(false);
    expect(row.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe(
      "Filter within Lab",
    );
    expect(row.querySelector("a")?.getAttribute("href")).toBe("?section=lab&sub=projects");
  });

  test.each([
    [true, "sc-grid"],
    [false, "view view--compact"],
  ])("pinned items lead in their band (small %s)", async (small, cls) => {
    const pin = item(2024, {
      pinned: true,
      small,
      compact: { kind: "small", card: { eye: "E", title: "Pinned" } },
    });
    const band = (
      await mountSample("ListTemplate.astro", {
        noun: "posts",
        items: [pin, item(2023, { pinned: true })],
      })
    ).querySelector("[data-pinned]") as HTMLElement;
    expect(band.querySelector("ul")?.className).toContain(cls);
    expect(band.querySelectorAll("li")).toHaveLength(2);
    expect(band.querySelector("h2")?.textContent?.trim()).toBe(t("list.pinned"));
  });

  test("noPins leaves the band out", async () => {
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: [item(2024, { pinned: true })],
      noPins: true,
    });
    expect(body.querySelector("[data-pinned]")).toBeNull();
  });

  test("custom groups: a named group, a rail, an empty group left out, each in its view", async () => {
    const groups: Group[] = [
      ["Recent", (i) => i.year >= 2023, "rc"],
      ["Older", (i) => i.year < 2023, undefined, true],
      ["None", () => false],
    ];
    const body = await mountSample("ListTemplate.astro", {
      noun: "posts",
      items: four,
      groups,
      view: "list",
    });
    const sections = [...body.querySelectorAll("[data-group]")] as HTMLElement[];
    expect(
      sections.map((s) => [s.className, s.getAttribute("aria-label"), s.hasAttribute("id")]),
    ).toEqual([
      ["group", "Recent", false],
      ["rail", "Older", false],
    ]);
    expect(sections[0]?.querySelector("ul")?.className).toBe("view rc-one");
    expect(sections[1]?.querySelector("ul")?.className).toBe("view view--list");
  });

  test("the empty text puts the clear button where the hint says", async () => {
    const empty = (
      await mountSample("ListTemplate.astro", {
        noun: "posts",
        items: four,
        empty: ["None.", "Try {clear} now."],
      })
    ).querySelector("[data-empty]") as HTMLElement;
    expect(empty.hidden).toBe(true);
    expect(empty.querySelector("p:last-child")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      `Try ${t("list.clear")} now.`,
    );
    const plain = (
      await mountSample("ListTemplate.astro", {
        noun: "posts",
        items: four,
        empty: ["None.", "No hint."],
      })
    ).querySelector("[data-empty] p:last-child");
    expect(plain?.textContent?.replace(/\s+/g, " ").trim()).toBe(`No hint.${t("list.clear")}`);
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
    expect(
      body.querySelector("[data-list], .toolbar, [data-count], [data-empty], .seg"),
    ).toBeNull();
  });
});
