// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { beforeEach, describe, expect, test } from "vitest";
import ListTemplate from "../../../src/components/ListTemplate.astro";
import { pageContext } from "../../../src/lib/html";
import { postItems } from "../../../src/lib/items";
import { describe as words, initList, matches } from "../../../src/scripts/list";
import { buildPost } from "../../helpers/builders";
import { mount } from "../../helpers/render";

const item = (attrs: Record<string, string>): HTMLElement => {
  const li = document.createElement("li");
  for (const [k, v] of Object.entries(attrs)) li.setAttribute(k, v);
  return li;
};

/** The facets these samples filter on. */
const KEYS: ReadonlySet<string> = new Set(["kind"]);

describe("list filters", { tags: ["sanity"] }, () => {
  test("search, year and facets narrow together", () => {
    const el = item({
      "data-text": "sparse llama on gpus",
      "data-year": "2024",
      "data-f-kind": "paper preprint",
    });
    expect(matches(el, new URLSearchParams("q=Sparse"), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams("q=sparse&year=2023"), KEYS)).toBe(false);
    expect(matches(el, new URLSearchParams("kind=preprint"), KEYS)).toBe(true);
    expect(matches(el, new URLSearchParams("kind=patent"), KEYS)).toBe(false);
  });

  test.each(["utm_source=newsletter&utm_medium=email", "fbclid=aaaaaaaaaaa", "gclid=aaaaaaaaaaa"])(
    "a parameter that names no facet filters nothing: %s",
    (query) => {
      const el = item({ "data-text": "sparse", "data-year": "2024", "data-f-kind": "paper" });
      expect(matches(el, new URLSearchParams(query), KEYS)).toBe(true);
      expect(matches(el, new URLSearchParams(`${query}&kind=patent`), KEYS)).toBe(false);
      expect(words(new URLSearchParams(query), KEYS)).toEqual([]);
    },
  );

  test("the count line says what narrowed the list", () => {
    expect(words(new URLSearchParams("kind=not-public&year=2021&q=bert"), KEYS)).toEqual([
      "kind not public",
      "year 2021",
      "“bert”",
    ]);
  });
});

describe("the list on a page", { tags: ["sanity"] }, () => {
  beforeEach(() => {
    history.replaceState(null, "", "/?q=bert");
    document.body.innerHTML = `<div data-list data-noun="papers">
      <input id="q"><p data-count></p><p data-empty hidden>None</p>
      <section data-group><ul>
        <li data-item data-text="obert" data-year="2022"></li>
        <li data-item data-text="sparse llama" data-year="2024"></li>
      </ul></section>
    </div>`;
  });

  test("applies the address on load and updates as you type", () => {
    initList();
    const [a, b] = [...document.querySelectorAll<HTMLElement>("[data-item]")];
    expect(a?.hidden).toBe(false);
    expect(b?.hidden).toBe(true);
    expect(document.querySelector("[data-count]")?.textContent).toBe("1 papers for “bert”");
    const input = document.querySelector<HTMLInputElement>("#q");
    if (!input) throw new Error("no input");
    input.value = "nothing";
    input.dispatchEvent(new Event("input"));
    expect(document.querySelector<HTMLElement>("[data-empty]")?.hidden).toBe(false);
    expect(location.search).toBe("?q=nothing");
  });
});

const pill = (value: string): HTMLElement =>
  document.querySelector(`:is(.seg, .seg-row) a[data-value="${value}"]`) as HTMLElement;

/** The row of a section's topics. */
const row = (section: string): HTMLElement =>
  document.querySelector(`.seg-row[data-for="${section}"]`) as HTMLElement;

const shown = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-item]")]
    .filter((li) => !li.hidden)
    .map((li) => li.dataset["year"] ?? "");

const count = (): string => document.querySelector("[data-count]")?.textContent ?? "";

describe("the list template with its script", { tags: ["sanity"] }, () => {
  const ctx = pageContext("blog/");
  const posts = [
    buildPost({ title: "Pruning", date: "2024-03-01", section: "professional", sub: "research" }),
    buildPost({ title: "Serving", date: "2023-03-01", section: "professional", sub: "software" }),
    buildPost({ title: "A bench", date: "2022-03-01", section: "workshop", sub: "builds" }),
  ];
  const FILTERS = [
    ["section", "professional", "Professional"],
    ["section", "workshop", "Workshop"],
    ["sub", "research", "Research", "professional"],
    ["sub", "software", "Software", "professional"],
  ] as const;

  /** The template over these posts, with its script running, at an address. */
  const open = async (search = "", more: Record<string, unknown> = {}): Promise<void> => {
    history.replaceState(null, "", `/blog/${search}`);
    await mount(
      ListTemplate,
      { noun: "posts", items: postItems(ctx, posts), filters: FILTERS, ...more },
      "blog/",
    );
    initList();
  };

  test("a pill sets its filter, and choosing it again clears it", async () => {
    await open();
    expect(count()).toBe("3 posts, newest first");
    pill("workshop").click();
    expect(location.search).toBe("?section=workshop");
    expect(shown()).toEqual(["2022"]);
    expect(count()).toBe("1 post for Workshop");
    expect(pill("workshop").getAttribute("aria-current")).toBe("true");
    pill("workshop").click();
    expect(location.search).toBe("");
    expect(shown()).toHaveLength(3);
    expect(document.querySelector(".seg a:not([data-param])")?.getAttribute("aria-current")).toBe(
      "true",
    );
  });

  test("a pill clicked with Cmd, Ctrl, Shift or Alt is left to the browser to open in a new tab", async () => {
    await open();
    for (const held of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, [held]: true });
      pill("workshop").dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
    }
    expect(location.search).toBe("");
    expect(shown()).toHaveLength(3);
  });

  test("a shared link's tracking parameters leave the list whole, and filters still apply", async () => {
    await open("?utm_source=newsletter&fbclid=aaaaaaaaaaa");
    expect(shown()).toHaveLength(3);
    expect(count()).toBe("3 posts, newest first");
    expect(document.querySelector(".seg a:not([data-param])")?.getAttribute("aria-current")).toBe(
      "true",
    );
    await open("?section=workshop&gclid=aaaaaaaaaaa");
    expect(shown()).toEqual(["2022"]);
    expect(count()).toBe("1 post for Workshop");
  });

  test("a section's topics open in their own row under the switch, which never changes", async () => {
    await open();
    expect([...document.querySelectorAll(".seg a")].map((a) => a.textContent?.trim())).toEqual([
      "All3",
      "Professional2",
      "Workshop1",
    ]);
    expect(row("professional").hasAttribute("data-open")).toBe(false);
    expect(row("professional").inert).toBe(true);
    pill("professional").click();
    expect(row("professional").hasAttribute("data-open")).toBe(true);
    expect(row("professional").inert).toBe(false);
    pill("research").click();
    expect(new URLSearchParams(location.search).get("section")).toBe("professional");
    expect(new URLSearchParams(location.search).get("sub")).toBe("research");
    expect(shown()).toEqual(["2024"]);
    expect(count()).toBe("1 post for Professional, Research");
    expect(document.querySelectorAll(".seg a")).toHaveLength(3);
    pill("workshop").click();
    expect(location.search).toBe("?section=workshop");
    expect(row("professional").hasAttribute("data-open")).toBe(false);
  });

  test("a filter leaves Featured above it in place", async () => {
    const pinned = [buildPost({ ...posts[0], pin: true }), ...posts.slice(1)];
    history.replaceState(null, "", "/blog/");
    await mount(
      ListTemplate,
      { noun: "posts", items: postItems(ctx, pinned), filters: FILTERS },
      "blog/",
    );
    initList();
    pill("workshop").click();
    const band = document.querySelector<HTMLElement>("[data-pinned]");
    expect(band).not.toBeNull();
    expect(band?.hidden).toBe(false);
    expect(document.querySelector("[data-list]")?.classList.contains("is-narrowed")).toBe(true);
  });

  test("All and the clear button reset the list", async () => {
    await open("?section=workshop&q=nothing");
    expect(document.querySelector<HTMLElement>("[data-empty]")?.hidden).toBe(false);
    (document.querySelector("[data-clear]") as HTMLElement).click();
    expect(location.search).toBe("");
    await open("?section=workshop");
    (document.querySelector(".seg a:not([data-param])") as HTMLElement).click();
    expect(shown()).toHaveLength(3);
  });

  test("choosing a year updates the address and the list; the search box never submits", async () => {
    await open();
    const year = document.querySelector<HTMLSelectElement>("#year") as HTMLSelectElement;
    year.value = "2023";
    year.dispatchEvent(new Event("change"));
    expect(location.search).toBe("?year=2023");
    expect(shown()).toEqual(["2023"]);
    expect(count()).toBe("1 post for year 2023");
    year.value = "";
    year.dispatchEvent(new Event("change"));
    expect(location.search).toBe("");
    const submit = new Event("submit", { cancelable: true });
    document.querySelector("[data-search]")?.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  test("typing keeps what is typed while the address follows", async () => {
    await open();
    const input = document.querySelector<HTMLInputElement>("#q") as HTMLInputElement;
    input.focus();
    input.value = "  Serv ";
    input.dispatchEvent(new Event("input"));
    expect(input.value).toBe("  Serv ");
    expect(location.search).toBe("?q=Serv");
  });

  test("a plain count and a list with no year groups", async () => {
    await open("", { countPlain: true, groups: [["All", () => true]] });
    expect(count()).toBe("3 posts");
    expect(document.querySelectorAll("[data-group]")).toHaveLength(1);
  });

  test("a click outside the pills does nothing", async () => {
    await open();
    (document.querySelector("[data-count]") as HTMLElement).click();
    expect(location.search).toBe("");
  });

  test("hand-made markup with no noun, no count and no inputs still filters", () => {
    history.replaceState(null, "", "/?q=x&kind=a");
    // A facet filters only when a pill names it.
    document.body.innerHTML = `<div data-list><div class="seg"><a data-param="kind" data-value="a"></a></div><ul><li data-item></li><li data-item data-text="x" data-f-kind="a"></li><li data-item data-text="x"></li></ul></div>`;
    initList();
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-item]")].map((li) => li.hidden),
    ).toEqual([true, false, true]);
    document.body.innerHTML = "";
    expect(() => initList()).not.toThrow();
  });
});
