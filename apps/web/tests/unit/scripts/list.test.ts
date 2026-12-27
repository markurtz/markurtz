// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The list's script: search, sort and filters in the address; the Filters panel, its chips and its
// count; the rail and jump row regrouped under each sort; and a priority timeline fitted again:
// the items a filter left move into fresh groups under the chosen sort, by the build's rules
// (sub-groups under their own headings), and the hidden ones wait outside them.
import { afterEach, describe, expect, test, vi } from "vitest";
import ListTemplate from "../../../src/components/ListTemplate.astro";
import { TOPIC_SORT, postItems } from "../../../src/lib/items";
import { initList, matches } from "../../../src/scripts/list";
import { buildPost } from "../../helpers/builders";
import { mount } from "../../helpers/render";
import { pressKey } from "../../helpers/stand-ins";

const item = (attrs: Record<string, string>): HTMLElement => {
  const li = document.createElement("li");
  for (const [k, v] of Object.entries(attrs)) li.setAttribute(k, v);
  return li;
};

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector(s) as T;

/** The facets these samples filter on. */
const KEYS: ReadonlySet<string> = new Set(["kind", "role"]);

/** What a shared link's address brings along. */
const TRACKING = [
  "utm_source=newsletter&utm_medium=email",
  "fbclid=aaaaaaaaaaa",
  "gclid=aaaaaaaaaaa",
];

afterEach(() => {
  history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

describe("list filters", { tags: ["sanity"] }, () => {
  test("search and facets narrow together; picks in one group widen it", () => {
    const el = item({
      "data-text": "sparse llama on gpus",
      "data-f-kind": "paper preprint",
      "data-f-role": "red-hat",
    });
    expect(matches(el, new URLSearchParams("q=Sparse"), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams("q=dense"), KEYS)).toBe(false);
    expect(matches(el, new URLSearchParams("kind=preprint"), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams("kind=patent"), KEYS)).toBe(false);
    expect(matches(el, new URLSearchParams("kind=patent&kind=paper"), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams("kind=paper&role=neural-magic"), KEYS)).toBe(false);
    expect(matches(item({}), new URLSearchParams("kind=paper"), KEYS)).toBe(false);
  });

  test.each(TRACKING)("a parameter that names no facet filters nothing: %s", (query) => {
    const el = item({ "data-text": "sparse", "data-f-kind": "paper" });
    expect(matches(el, new URLSearchParams(query), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams(`${query}&kind=patent`), KEYS)).toBe(false);
  });
});

/** A sort as the template writes it, with its groups' headings. */
const sortOf = (id: string, names: Record<string, string>, more = {}) => ({
  id,
  name: id,
  phrase: "",
  subs: false,
  time: false,
  names,
  ...more,
});

/**
 * A small list page around these items, with its script running, at an address.
 *
 * @param more The list's other attributes, and what stands beside its groups.
 */
const listOf = (
  items: readonly HTMLElement[],
  sorts: readonly ReturnType<typeof sortOf>[],
  { search = "", beside = "", ...attrs }: Record<string, string> = {},
): HTMLElement => {
  history.replaceState(null, "", `/${search}`);
  document.body.innerHTML = `<div data-list>${beside}<div data-groups></div></div>`;
  const list = document.querySelector("[data-list]") as HTMLElement;
  list.dataset["sorts"] = JSON.stringify(sorts);
  list.dataset["first"] = sorts[0]?.id ?? "";
  for (const [k, v] of Object.entries(attrs)) list.dataset[k] = v;
  const box = list.querySelector("[data-groups]") as HTMLElement;
  for (const el of items) {
    el.dataset["item"] = "";
    box.append(el);
  }
  initList();
  return box;
};

const idsIn = (el: ParentNode): string[] => [...el.querySelectorAll("li")].map((li) => li.id);

/** The filters the chips show, as `key=value`. */
const chips = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-drop]")].map(
    (b) => b.dataset["drop"] as string,
  );

describe("a list's filters in the address", { tags: ["sanity"] }, () => {
  const beside = ["kind=a", "kind=b", "role=c"]
    .map((x) => x.split("="))
    .map(([k, v]) => `<button data-param="${k}" data-value="${v}" data-chip="${v}"></button>`)
    .join("");

  test("each filter's values, in the order given", () => {
    listOf([], [], {
      search: "?kind=a&q=x&kind=b&role=c",
      beside: `${beside}<ul data-chips></ul>`,
    });
    expect(chips()).toEqual(["kind=a", "kind=b", "role=c"]);
  });

  test.each(TRACKING)("a parameter that names no filter shows no chip: %s", (query) => {
    listOf([], [], { search: `?${query}`, beside: `${beside}<ul data-chips></ul>` });
    expect(chips()).toEqual([]);
    expect($("[data-chips]").hidden).toBe(true);
  });
});

/** Three items in the order a sort gives them, with its sub-groups kept or not. */
const ownOrder = (subs: boolean): string[] =>
  idsIn(
    listOf(
      [
        item({ id: "c", "data-k-own": "9 0", "data-sr": "1" }),
        item({ id: "a", "data-k-own": "9 1" }),
        item({ id: "b", "data-k-own": "8 0" }),
      ],
      [sortOf("own", {}, { subs })],
    ),
  );

/** Four items under two letters, one of them hidden by a search for "kept". */
const azItems = (): HTMLElement[] => [
  item({ id: "s", "data-k-az": "83 2", "data-text": "kept" }),
  item({ id: "d", "data-k-az": "96 0", "data-text": "kept" }),
  item({ id: "gone", "data-k-az": "97 0" }),
  item({ id: "d2", "data-k-az": "96 1", "data-text": "kept" }),
];

describe("sorting in the browser", { tags: ["sanity"] }, () => {
  test("an item's place under a sort; a missing one is the lowest", () => {
    const box = listOf(
      [
        item({ id: "none" }),
        item({ id: "second", "data-k-az": "96 2" }),
        item({ id: "first", "data-k-az": "96 1" }),
      ],
      [sortOf("az", {})],
    );
    expect([...box.querySelectorAll("section")].map((g) => [g.id, idsIn(g)])).toEqual([
      ["g-96", ["first", "second"]],
      ["g-0", ["none"]],
    ]);
  });

  test("anchors match the build's", () => {
    const names = { "3": "2024", "2": "Africa and Middle East", "1": "10k+ stars" };
    const box = listOf(
      Object.keys(names).map((g) => item({ "data-k-own": `${g} 0` })),
      [sortOf("own", names)],
    );
    expect([...box.querySelectorAll("section")].map((g) => g.id)).toEqual([
      "y-2024",
      "g-africa-and-middle-east",
      "g-10k-stars",
    ]);
  });

  test("items sort by group, then sub-group when the sort keeps them, then rank", () => {
    expect(ownOrder(false)).toEqual(["c", "a", "b"]);
    expect(ownOrder(true)).toEqual(["a", "c", "b"]);
  });

  test("a sort makes one section per group in the list's view, the hidden ones held apart", () => {
    let box = listOf(azItems(), [sortOf("az", { "96": "D", "83": "S" })], {
      search: "?q=kept",
      view: "rc",
    });
    const sections = [...box.querySelectorAll("section")];
    expect(sections.map((s) => [s.id, s.querySelector("h2")?.textContent])).toEqual([
      ["g-d", "D"],
      ["g-s", "S"],
    ]);
    expect(sections[0]?.querySelector("ul")?.className).toBe("view rc-one");
    expect(idsIn(sections[0] as HTMLElement)).toEqual(["d", "d2"]);
    const holder = box.lastElementChild as HTMLElement;
    expect(holder.hidden).toBe(true);
    expect(idsIn(holder)).toEqual(["gone"]);
    box = listOf(azItems(), [sortOf("az", {})], { search: "?q=kept", view: "grid" });
    expect(box.querySelector("section")?.getAttribute("aria-label")).toBe("96");
    expect(box.querySelector("ul")?.className).toBe("view view--grid");
  });

  test("the jump row follows the rail's headings and hides with fewer than three", () => {
    const names = { "3": "A", "2": "B", "1": "C" };
    const groups = (n: number): HTMLElement[] =>
      Object.keys(names)
        .toReversed()
        .slice(0, n)
        .map((g) => item({ "data-k-az": `${g} 0` }));
    listOf(groups(2), [sortOf("az", names)], {
      beside: `<nav data-jumps><span class="tl-links-l">Jump to</span><a data-jump="y-2024">2024</a></nav>`,
    });
    expect(
      [...$("[data-jumps]").querySelectorAll("a")].map((a) => [
        a.getAttribute("href"),
        a.textContent,
      ]),
    ).toEqual([
      ["#g-a", "A"],
      ["#g-b", "B"],
    ]);
    expect($(".tl-links-l")).not.toBeNull();
    expect($("[data-jumps]").hidden).toBe(true);
    listOf(groups(3), [sortOf("az", names)], { beside: "<nav data-jumps hidden></nav>" });
    expect($("[data-jumps]").hidden).toBe(false);
    expect($("[data-jumps]").children).toHaveLength(3);
  });
});

const shown = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-item]")]
    .filter((li) => !li.hidden)
    .map((li) => (li.dataset["text"] ?? "").split(" ")[0] ?? "");

const count = (): string => document.querySelector("[data-count]")?.textContent ?? "";
const pick = (param: string, value: string): HTMLButtonElement =>
  $(`[data-filters] [data-param="${param}"][data-value="${value}"]`);

describe("the list template with its script", { tags: ["sanity"] }, () => {
  const posts = [
    buildPost({ title: "Pruning", date: "2024-03-01", section: "professional", sub: "research" }),
    buildPost({ title: "Serving", date: "2023-03-01", section: "professional", sub: "software" }),
    buildPost({ title: "A bench", date: "2022-03-01", section: "lab", sub: "projects" }),
  ];
  const FILTERS = [
    ["section", "professional", "Professional"],
    ["section", "lab", "Lab"],
    ["sub", "research", "Research"],
    ["sub", "software", "Software"],
    ["sub", "projects", "Projects"],
  ] as const;
  const topics = { research: "Research", software: "Software", projects: "Projects" };

  /** The template over these posts, with its script running, at an address. */
  const open = async (search = "", more: Record<string, unknown> = {}): Promise<void> => {
    history.replaceState(null, "", `/blog/${search}`);
    await mount(
      ListTemplate,
      {
        noun: "posts",
        one: "post",
        items: postItems(posts, topics),
        filters: FILTERS,
        filterLabels: { section: "Section", sub: "Topic" },
        filterChips: { sub: "About {value}" },
        own: TOPIC_SORT,
        view: "rc",
        ...more,
      },
      "blog/",
    );
    initList();
  };

  test("shows Sort and Filters, and counts what the address leaves", async () => {
    expect($("[data-filters-open]")).toBeNull();
    await open();
    expect($(".tb-sort").hidden).toBe(false);
    expect($("[data-filters-open]").hidden).toBe(false);
    expect(count()).toBe("3 posts, newest first");
    await open("?section=lab");
    expect(shown()).toEqual(["a"]);
    expect(count()).toBe("1 of 3 posts, newest first");
  });

  test("the panel stages picks, says how many they give, and applies them on Show", async () => {
    await open();
    const button = $<HTMLButtonElement>("[data-filters-open]");
    button.click();
    expect($("[data-filters]").hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    pick("section", "professional").click();
    expect(pick("section", "professional").getAttribute("aria-pressed")).toBe("true");
    expect($("[data-filters-show]").textContent).toBe("Show 2 posts");
    pick("sub", "software").click();
    expect($("[data-filters-show]").textContent).toBe("Show 1 post");
    // Nothing changes until Show.
    expect(location.search).toBe("");
    $("[data-filters-show]").click();
    expect($("[data-filters]").hidden).toBe(true);
    expect(location.search).toBe("?section=professional&sub=software");
    expect(shown()).toEqual(["serving"]);
    expect($("[data-filters-n]").textContent).toBe("2");
    const buttons = [...document.querySelectorAll<HTMLElement>("[data-chips] button")];
    expect(buttons.map((c) => [c.textContent, c.getAttribute("aria-label")])).toEqual([
      ["Professional", "Remove filter Professional"],
      ["About Software", "Remove filter About Software"],
    ]);
    expect($("[data-list]").classList.contains("is-narrowed")).toBe(true);
  });

  test("a second pick in a group widens; picking again drops it; Clear all empties the panel", async () => {
    await open();
    $("[data-filters-open]").click();
    pick("sub", "research").click();
    pick("sub", "projects").click();
    expect($("[data-filters-show]").textContent).toBe("Show 2 posts");
    pick("sub", "projects").click();
    expect($("[data-filters-show]").textContent).toBe("Show 1 post");
    $("[data-filters-clear]").click();
    expect(pick("sub", "research").getAttribute("aria-pressed")).toBe("false");
    expect($("[data-filters-show]").textContent).toBe("Show 3 posts");
  });

  test("closing the panel without Show, by its button or Escape, keeps the list as it was", async () => {
    await open("?section=lab");
    const button = $<HTMLButtonElement>("[data-filters-open]");
    button.click();
    expect(pick("section", "lab").getAttribute("aria-pressed")).toBe("true");
    pick("section", "professional").click();
    button.click();
    expect($("[data-filters]").hidden).toBe(true);
    expect(location.search).toBe("?section=lab");
    button.click();
    expect(pick("section", "professional").getAttribute("aria-pressed")).toBe("false");
    pressKey($("[data-filters]"), "Tab");
    expect($("[data-filters]").hidden).toBe(false);
    // Escape is spent on the panel, so nothing under it (the cook dock) closes with it.
    const esc = pressKey($("[data-filters]"), "Escape");
    expect(esc.defaultPrevented).toBe(true);
    expect($("[data-filters]").hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  test("a chip removes its own filter and keeps the rest", async () => {
    await open("?section=professional&sub=research&sub=software&q=e");
    expect(shown()).toHaveLength(2);
    $<HTMLButtonElement>('[data-drop="sub=research"]').click();
    expect(location.search).toBe("?section=professional&q=e&sub=software");
    expect(shown()).toEqual(["serving"]);
  });

  test("the sort menu regroups the rail and the jump row, and only a sort other than the first is kept", async () => {
    await open();
    const menu = $<HTMLSelectElement>("#sort");
    expect(menu.value).toBe("new");
    expect([...document.querySelectorAll("[data-groups] > section")].map((s) => s.id)).toEqual([
      "y-2024",
      "y-2023",
      "y-2022",
    ]);
    menu.value = "az";
    menu.dispatchEvent(new Event("change"));
    expect(location.search).toBe("?sort=az");
    expect(count()).toBe("3 posts, A to Z");
    expect([...document.querySelectorAll("[data-groups] > section")].map((s) => s.id)).toEqual([
      "g-a",
      "g-p",
      "g-s",
    ]);
    expect([...document.querySelectorAll("[data-jumps] a")].map((a) => a.textContent)).toEqual([
      "A",
      "P",
      "S",
    ]);
    menu.value = "topic";
    menu.dispatchEvent(new Event("change"));
    expect(
      [...document.querySelectorAll("[data-groups] > section")].map((s) =>
        s.getAttribute("aria-label"),
      ),
    ).toEqual(["Research", "Software", "Projects"]);
    menu.value = "new";
    menu.dispatchEvent(new Event("change"));
    expect(location.search).toBe("");
    await open("?sort=nonsense");
    expect($<HTMLSelectElement>("#sort").value).toBe("new");
  });

  test("the empty view clears search and filters but keeps the sort", async () => {
    await open("?section=lab&q=nothing&sort=az");
    expect($("[data-empty]").hidden).toBe(false);
    expect(count()).toBe("0 of 3 posts, A to Z");
    $("[data-clear]").click();
    expect(location.search).toBe("?sort=az");
    expect(shown()).toHaveLength(3);
    expect($("[data-empty]").hidden).toBe(true);
  });

  test("typing keeps what is typed while the address follows; the search box never submits", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    history.replaceState({ router: "kept" }, "");
    const input = $<HTMLInputElement>("#q");
    const before = $("[data-count]").textContent;
    input.focus();
    input.value = "  Serv ";
    input.dispatchEvent(new Event("input"));
    expect(input.value).toBe("  Serv ");
    // The list follows each key; the address waits for a pause, and keeps the router's state.
    expect($("[data-count]").textContent).not.toBe(before);
    expect(location.search).toBe("");
    vi.advanceTimersByTime(400);
    expect(location.search).toBe("?q=Serv");
    expect(history.state).toEqual({ router: "kept" });
    input.value = "";
    input.dispatchEvent(new Event("input"));
    // Leaving the box writes it at once.
    input.dispatchEvent(new Event("change"));
    expect(location.search).toBe("");
    vi.useRealTimers();
    const submit = new Event("submit", { cancelable: true });
    $("[data-search]").dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  test("a choice the browser refuses to write stays when the next one is made", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const write = vi.spyOn(history, "replaceState").mockImplementationOnce(() => {
      throw new Error("too many writes");
    });
    const menu = $<HTMLSelectElement>("#sort");
    menu.value = "az";
    menu.dispatchEvent(new Event("change"));
    expect(location.search).toBe("");
    expect(count()).toBe("3 posts, A to Z");
    const input = $<HTMLInputElement>("#q");
    input.value = "Serv";
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(400);
    expect(location.search).toBe("?sort=az&q=Serv");
    write.mockRestore();
    vi.useRealTimers();
  });

  test("Back while a search waits shows the list the address now names, not what was typed", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const all = shown().length;
    const input = $<HTMLInputElement>("#q");
    input.value = "Serv";
    input.dispatchEvent(new Event("input"));
    expect(shown().length).toBeLessThan(all);
    // Back has already moved the address to an entry with no search.
    dispatchEvent(new PopStateEvent("popstate"));
    expect(shown()).toHaveLength(all);
    expect(input.value).toBe("");
    vi.useRealTimers();
  });

  test("a chip whose value holds an equals sign removes that value whole", async () => {
    await open("?section=professional&sub=research");
    const chip = $<HTMLButtonElement>('[data-drop="sub=research"]');
    history.replaceState(null, "", "/blog/?section=professional&sub=a%3Db&sub=research");
    dispatchEvent(new PopStateEvent("popstate"));
    chip.dataset["drop"] = "sub=a=b";
    document.querySelector("[data-drop]")?.parentElement?.append(chip);
    chip.click();
    expect(location.search).toBe("?section=professional&sub=research");
  });

  test("Back or a page swap drops what was typed from the address; a link writes it first", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const input = $<HTMLInputElement>("#q");
    const type = (q: string): void => {
      input.value = q;
      input.dispatchEvent(new Event("input"));
    };
    type("Serv");
    // Back has already moved the address to another entry.
    dispatchEvent(new PopStateEvent("popstate"));
    vi.advanceTimersByTime(400);
    expect(location.search).toBe("");
    // The router may announce Back first: what was typed stays off the entry it goes to.
    type("Back");
    document.dispatchEvent(
      Object.assign(new Event("astro:before-preparation"), { navigationType: "traverse" }),
    );
    vi.advanceTimersByTime(400);
    expect(location.search).toBe("");
    type("Comp");
    document.dispatchEvent(
      Object.assign(new Event("astro:before-preparation"), { navigationType: "push" }),
    );
    expect(location.search).toBe("?q=Comp");
    type("Serv");
    document.dispatchEvent(new Event("astro:before-swap"));
    vi.advanceTimersByTime(400);
    dispatchEvent(new Event("pagehide"));
    expect(location.search).toBe("?q=Comp");
    vi.useRealTimers();
  });

  test("a click asking for a new tab, or outside the controls, does nothing", async () => {
    await open();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true });
    $("[data-filters-open]").dispatchEvent(click);
    expect($("[data-filters]").hidden).toBe(true);
    $("[data-count]").click();
    expect(location.search).toBe("");
  });

  test("a shared link's tracking parameters leave the list whole, and filters still apply", async () => {
    await open("?utm_source=newsletter&fbclid=aaaaaaaaaaa");
    expect(shown()).toHaveLength(3);
    await open("?section=lab&gclid=aaaaaaaaaaa");
    expect(shown()).toHaveLength(1);
  });

  test("a priority list fits its timeline again under each sort", async () => {
    await open("?sort=az", { view: "priority" });
    const groups = [...document.querySelectorAll("[data-groups] > section")];
    expect(groups.map((s) => s.getAttribute("aria-label"))).toEqual(["A · S"]);
    expect(groups[0]?.querySelectorAll("li[data-w]")).toHaveLength(3);
  });

  test("hand-made markup with no noun, no count, no panel and no inputs still filters", () => {
    history.replaceState(null, "", "/?q=x&kind=a");
    // A facet filters only when a pick names it.
    document.body.innerHTML = `<div data-list><div data-groups></div><button data-param="kind" data-value="a"></button><ul><li data-item id="a"></li><li data-item id="b" data-text="x" data-f-kind="a"></li><li data-item id="c" data-text="x"></li></ul></div>`;
    initList();
    expect(
      ["a", "b", "c"].map((id) => (document.getElementById(id) as HTMLElement).hidden),
    ).toEqual([true, false, true]);
    document.body.innerHTML = "";
    expect(() => initList()).not.toThrow();
  });
});

const TIME = sortOf("new", {}, { time: true });

const card = (
  id: string,
  group: number,
  p?: number,
  hidden = false,
  sub?: readonly [string, number],
): HTMLElement => {
  const li = document.createElement("li");
  li.id = id;
  li.setAttribute("data-k-new", `${group} 0`);
  li.setAttribute("data-k-own", `${group} 0`);
  if (p) li.dataset["p"] = String(p);
  if (sub) [li.dataset["sub"], li.dataset["sr"]] = [sub[0], String(sub[1])];
  li.dataset["text"] = hidden ? "gone" : "kept";
  return li;
};

/** A priority list of these cards, searched for the ones that stay. */
const timeline = (items: readonly HTMLElement[], sort = TIME, more = {}): HTMLElement =>
  listOf(items, [sort], { view: "priority", search: "?q=kept", ...more });

describe("a priority timeline fitted again", { tags: ["sanity"] }, () => {
  test("fits the shown items into year groups and holds the hidden ones apart", () => {
    const items = [
      card("big", 2024, 3),
      card("a", 2024),
      card("b", 2024),
      card("gone", 2024, 2, true),
      card("old", 2020),
      card("older", 2019, 2),
    ];
    const box = timeline(items);
    const groups = [...box.querySelectorAll("section")];
    expect(groups.map((g) => [g.id, g.getAttribute("aria-label")])).toEqual([
      ["y-2024", "2024"],
      ["y-2020", "2020–2019"],
    ]);
    const first = groups[0] as HTMLElement;
    expect([...first.querySelectorAll("li")].map((li) => [li.id, li.dataset["w"]])).toEqual([
      ["big", "6"],
      ["a", "3"],
      ["b", "3"],
    ]);
    // A joined row puts the higher priority left, with each card's place by date kept.
    expect(
      [...(groups[1] as HTMLElement).querySelectorAll("li")].map((li) => [li.id, li.dataset["o"]]),
    ).toEqual([
      ["older", "1"],
      ["old", "0"],
    ]);
    const holder = box.lastElementChild as HTMLElement;
    expect(holder.hidden).toBe(true);
    expect([...holder.children].map((li) => li.id)).toEqual(["gone"]);
    expect(first.querySelector("h2")?.textContent).toBe("2024");
  });

  test("a group's sub-groups get their own headings and rows, in order; an emptied one goes", () => {
    const items = [
      card("chili", 100, 3, false, ["Beef", 1]),
      card("thighs", 100, 2, false, ["Chicken", 0]),
      card("stew", 100),
      card("ribs", 100, 1, true, ["Pork", 2]),
      card("beans", 99),
    ];
    const box = timeline(items, sortOf("own", { "100": "Mains", "99": "Sides" }, { subs: true }));
    const [mains, sides] = [...box.querySelectorAll("section")] as HTMLElement[];
    expect(mains?.className).toBe("rail rail--subs");
    expect(mains?.id).toBe("g-mains");
    expect(sides?.className).toBe("rail");
    expect(sides?.querySelector("[data-part]")).toBeNull();
    const parts = [...(mains as HTMLElement).querySelectorAll(":scope > [data-part]")];
    expect(
      parts.map((p) => [
        p.querySelector(".rail-s")?.textContent ?? null,
        [...p.querySelectorAll("li")].map((li) => [li.id, li.dataset["o"]]),
      ]),
    ).toEqual([
      [null, [["stew", "0"]]],
      ["Chicken", [["thighs", "0"]]],
      ["Beef", [["chili", "0"]]],
    ]);
    expect(mains?.querySelector(":scope > h2")?.textContent).toBe("Mains");
  });

  test("a year with more cards than the stylesheet names gives each its place for a phone", () => {
    const items = Array.from({ length: 24 }, (_, i) => card(`c${i}`, 2022, i % 5 === 0 ? 3 : 1));
    const box = timeline(items);
    const places = [...box.querySelectorAll<HTMLElement>("section li")].map((li) => [
      li.dataset["o"],
      li.style.getPropertyValue("--o"),
    ]);
    expect(places).toHaveLength(24);
    for (const [o, v] of places) expect(v).toBe(o);
    expect(places.map(([o]) => Number(o)).toSorted((x, y) => x - y)).toEqual(
      Array.from({ length: 24 }, (_, i) => i),
    );
  });

  test("an even list keeps every item a third, three to a row", () => {
    const box = timeline([card("a", 1, 3), card("b", 1), card("c", 1, 2), card("d", 1)], TIME, {
      even: "",
    });
    expect([...box.querySelectorAll("li")].map((li) => li.dataset["w"])).toEqual([
      "2",
      "2",
      "2",
      "2",
    ]);
  });

  test("a list with a priority timeline fits it again whenever its filters change", () => {
    document.body.innerHTML = `<div data-list data-view="priority"><input id="q"><div data-groups>
<section data-group><ul>
<li data-item data-k-new="2024 0" data-p="3" data-text="iceland">Iceland</li>
<li data-item data-k-new="2024 1" data-text="egypt">Egypt</li></ul></section></div></div>`;
    initList();
    const input = document.getElementById("q") as HTMLInputElement;
    input.value = "egypt";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const left = [...document.querySelectorAll<HTMLElement>("[data-groups] section li")];
    expect(left.map((li) => [li.textContent, li.dataset["w"]])).toEqual([["Egypt", "3"]]);
    expect(document.querySelector("[data-groups]")?.hasAttribute("data-words")).toBe(false);
    // The list marked even fits its items as thirds.
    document.querySelector("[data-list]")?.setAttribute("data-even", "");
    history.replaceState(null, "", location.pathname);
    initList();
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-groups] section li")].map(
        (li) => li.dataset["w"],
      ),
    ).toEqual(["2", "2"]);
    history.replaceState(null, "", location.pathname);
  });
});
