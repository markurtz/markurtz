// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The search pop-up in the page: what opens and closes it, where focus goes, how results and the
// count are written, and how the keyboard moves through them. Over the header as the site writes
// it, with a stand-in for Pagefind's script.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { fakeDialogs, fakeScrollIntoView, pressKey } from "../../helpers/stand-ins";
import { initDialog } from "../../../src/scripts/search-dialog";
import { initSearch } from "../../../src/scripts/search";
import { resetStrings } from "../../../src/scripts/strings";
import { mountSample } from "../../helpers/components";

/** The site header's markup, with its search button and dialog, as SiteHeader writes them. */
let HEADER = "";

/** A result as Pagefind gives it. */
interface Hit {
  url: string;
  excerpt: string;
  meta: { title?: string; section?: string };
  content?: string;
  locations?: number[];
}

/** A result. */
const hit = (url: string, title: string, section?: string): Hit => ({
  url,
  excerpt: `<mark>${title}</mark>`,
  meta: section === undefined ? { title } : { title, section },
});

/** A result with its words and where the query matched them. */
const page = (content: string, locations: number[]): Hit => ({
  ...hit("/x/", "X", "site"),
  content,
  locations,
});

/** What Pagefind's search gives back. */
type Found = { results: { data: () => Promise<Hit> }[] } | null;
/** Does nothing, until a test replaces it. */
const nothing = (): void => undefined;

/** A stand-in for Pagefind: each query answers with its own results, as Pagefind would. */
const fakeIndex = (answers: Record<string, Hit[] | null>) => {
  const pf = {
    options: vi.fn<() => Promise<void>>(async () => undefined),
    init: vi.fn<() => void>(),
    debouncedSearch: vi.fn<(q: string) => Promise<Found>>(async (q: string) => {
      const hits = answers[q];
      return hits === null || hits === undefined
        ? null
        : { results: hits.map((h) => ({ data: async () => h })) };
    }),
  };
  return { pf, load: vi.fn<(url: string) => Promise<unknown>>(async () => pf) };
};

const $ = <T extends Element = HTMLElement>(s: string): T => document.querySelector(s) as T;
const button = (): HTMLButtonElement => $("[data-search-open]");
const dialog = (): HTMLDialogElement => $("[data-search-dialog]");
const input = (): HTMLInputElement => $("#site-q");
const status = (): string => $("[data-search-status]").textContent ?? "";
const options = (): HTMLAnchorElement[] => [
  ...document.querySelectorAll<HTMLAnchorElement>("[role=option]"),
];
/** Wires search with the dialog's script loaded at once, and Pagefind's from `load`. */
const start = (load?: (url: string) => Promise<unknown>): void =>
  initSearch(async () => ({ initDialog: (b, d) => initDialog(b, d, load) }));
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const type = async (q: string): Promise<void> => {
  input().value = q;
  input().dispatchEvent(new Event("input"));
  await settle();
};

beforeAll(async () => {
  HEADER = (await mountSample("SiteHeader.astro")).innerHTML;
  fakeDialogs();
  fakeScrollIntoView();
});

beforeEach(() => {
  resetStrings();
  document.body.innerHTML = HEADER;
});

afterEach(() => {
  // Each test's dialog closes, so a shortcut from a later test can't reach it.
  if (dialog()?.open) dialog().close();
  document.body.innerHTML = "";
});

describe("initSearch", { tags: ["sanity"] }, () => {
  test("does nothing on a page without the button or the dialog", () => {
    document.body.innerHTML = `<button data-search-open hidden></button>`;
    const load = vi.fn<() => Promise<never>>();
    initSearch(load);
    expect(button().hidden).toBe(true);
    pressKey(window, "k", { ctrlKey: true });
    expect(load).not.toHaveBeenCalled();
  });

  test("a page's own search box shows with the button, and stays hidden where search can't run", () => {
    const box = '<form data-search-from hidden><input name="q" /></form>';
    document.body.innerHTML = `${HEADER}${box}`;
    start();
    expect(button().hidden).toBe(false);
    expect((document.querySelector("form[data-search-from]") as HTMLElement).hidden).toBe(false);
    document.body.innerHTML = box;
    start();
    expect((document.querySelector("form[data-search-from]") as HTMLElement).hidden).toBe(true);
  });

  test("a dialog missing parts never opens", async () => {
    document.body.innerHTML = `<button data-search-open hidden></button><dialog data-search-dialog></dialog>`;
    start();
    button().click();
    await settle();
    expect(dialog().open).toBe(false);
  });

  test("a dialog script that fails to load is tried again on the next open", async () => {
    const { load } = fakeIndex({});
    const script = vi
      .fn<() => Promise<{ initDialog: typeof initDialog }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ initDialog: (b, d) => initDialog(b, d, load) });
    initSearch(script);
    button().click();
    await settle();
    expect(dialog().open).toBe(false);
    button().click();
    await settle();
    expect(script).toHaveBeenCalledTimes(2);
    expect(dialog().open).toBe(true);
  });

  test("shows the button, opens with it, loads Pagefind once, and gives back the hint", async () => {
    const { pf, load } = fakeIndex({});
    start(load);
    expect(button().hidden).toBe(false);
    button().focus();
    button().click();
    await settle();
    expect(dialog().open).toBe(true);
    expect($("[data-search-results]").getAttribute("role")).toBe("listbox");
    expect(document.activeElement).toBe(input());
    await settle();
    expect(load).toHaveBeenCalledWith("/pagefind/pagefind.js");
    expect(pf.init).toHaveBeenCalledOnce();
    expect(status()).toBe("Try a place, a project or a recipe.");
    dialog().close();
    button().click();
    await settle();
    await settle();
    expect(load).toHaveBeenCalledOnce();
  });

  test("a failed load is tried again on the next open", async () => {
    const { pf } = fakeIndex({});
    const load = vi
      .fn<(url: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(pf);
    start(load);
    button().click();
    await settle();
    await settle();
    expect(status()).toBe("Search isn’t available right now.");
    dialog().close();
    button().click();
    await settle();
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(status()).toBe("Try a place, a project or a recipe.");
  });

  test("a search typed while the index can't load says so, and the next one that loads shows its results", async () => {
    const { pf } = fakeIndex({ chili: [hit("/lab/recipes/chili/", "Chili", "lab")] });
    const load = vi
      .fn<(url: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(pf);
    start(load);
    button().click();
    await settle();
    await type("chili");
    expect(status()).toBe("Search isn’t available right now.");
    expect(options()).toHaveLength(0);
    await type("chili");
    expect(options().map((a) => a.getAttribute("href"))).toEqual(["/lab/recipes/chili/"]);
    expect(status()).toBe("1 result");
  });

  test("a search typed before the index loads keeps its results, not the hint", async () => {
    const { pf } = fakeIndex({ chili: [hit("/lab/recipes/chili/", "Chili", "lab")] });
    let arrive: (v: unknown) => void = nothing;
    start(() => new Promise((r) => (arrive = r)));
    button().click();
    await settle();
    expect(status()).toBe("Loading search…");
    await type("chili");
    expect(status()).toBe("Loading search…");
    arrive(pf);
    await settle();
    await settle();
    expect(options().map((a) => a.getAttribute("href"))).toEqual(["/lab/recipes/chili/"]);
    expect(status()).toBe("1 result");
  });

  test("writes results grouped by section, counts them and selects the first", async () => {
    const { load } = fakeIndex({
      table: [
        hit("/studio/albums/italy/", "Italy", "studio"),
        hit("/lab/projects/table/", "Dining table", "lab"),
        hit("/about/", "About", "elsewhere"),
      ],
      chili: [hit("/lab/recipes/chili/", "Chili", "lab")],
    });
    start(load);
    button().click();
    await settle();
    await type("table");
    const groups = [...document.querySelectorAll("[role=group] p")].map((p) => p.textContent);
    expect(groups).toEqual(["Lab", "Studio", "About this site"]);
    expect(options().map((a) => a.getAttribute("href"))).toEqual([
      "/lab/projects/table/",
      "/studio/albums/italy/",
      "/about/",
    ]);
    expect(status()).toBe("3 results");
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(input().getAttribute("aria-activedescendant")).toBe("sr-0");
    expect($("[data-search-none]").hidden).toBe(true);
    await type("chili");
    expect(status()).toBe("1 result");
    // An emptied box has no results, so it names none as the active one.
    await type("");
    expect(options()).toHaveLength(0);
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    expect(status()).toBe("Try a place, a project or a recipe.");
  });

  test("a search that finds nothing says so and offers the sections", async () => {
    const { load } = fakeIndex({ xqzvw: [] });
    start(load);
    button().click();
    await settle();
    await type("xqzvw");
    expect(status()).toBe(
      "Nothing found for “xqzvw”. Try fewer words, or start from one of these.",
    );
    expect($("[data-search-none]").hidden).toBe(false);
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
  });

  test("drops results whose matched word doesn't answer the query", async () => {
    const weak: Hit = { ...hit("/about/", "About", "site"), content: "I've built", locations: [0] };
    const { load } = fakeIndex({ vegetarian: [weak] });
    start(load);
    button().click();
    await settle();
    await type("vegetarian");
    expect(options()).toHaveLength(0);
  });

  test("an emptied box clears the results and gives back the hint", async () => {
    const { load } = fakeIndex({ chili: [hit("/lab/recipes/chili/", "Chili", "lab")] });
    start(load);
    button().click();
    await settle();
    await type("chili");
    await type("  ");
    expect(options()).toHaveLength(0);
    expect(status()).toBe("Try a place, a project or a recipe.");
    expect($("[data-search-none]").hidden).toBe(true);
  });

  test("a search Pagefind dropped for a newer one, or one overtaken while it ran, writes nothing", async () => {
    const { pf, load } = fakeIndex({ chi: null });
    start(load);
    button().click();
    await settle();
    await type("chi");
    expect(options()).toHaveLength(0);
    // "pan" is still running when "pancakes" replaces it.
    let finish: (v: Found) => void = nothing;
    pf.debouncedSearch.mockImplementationOnce(() => new Promise<Found>((r) => (finish = r)));
    pf.debouncedSearch.mockImplementationOnce(async () => ({
      results: [{ data: async () => hit("/lab/recipes/pancakes/", "Pancakes", "lab") }],
    }));
    input().value = "pan";
    input().dispatchEvent(new Event("input"));
    await settle();
    await type("pancakes");
    finish({ results: [] });
    await settle();
    expect(options().map((a) => a.getAttribute("href"))).toEqual(["/lab/recipes/pancakes/"]);
  });

  test("a result's words that arrive after a newer search began are not written", async () => {
    const { pf, load } = fakeIndex({});
    let give: (h: Hit) => void = nothing;
    pf.debouncedSearch.mockImplementationOnce(async () => ({
      results: [{ data: () => new Promise<Hit>((r) => (give = r)) }],
    }));
    start(load);
    button().click();
    await settle();
    input().value = "pan";
    input().dispatchEvent(new Event("input"));
    await settle();
    input().value = "";
    input().dispatchEvent(new Event("input"));
    give(hit("/lab/recipes/pancakes/", "Pancakes", "lab"));
    await settle();
    expect(options()).toHaveLength(0);
  });

  test("the arrow keys move the selection round the results, and Enter opens the selected one", async () => {
    const { load } = fakeIndex({
      table: [
        hit("/lab/projects/table/", "Table", "lab"),
        hit("/blog/table/", "Table post", "blog"),
      ],
    });
    start(load);
    button().click();
    await settle();
    await type("table");
    pressKey(input(), "ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe("sr-1");
    pressKey(input(), "ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe("sr-0");
    pressKey(input(), "ArrowUp");
    expect(options()[1]?.getAttribute("aria-selected")).toBe("true");
    pressKey(input(), "x");
    const opened = vi.fn<(e: Event) => void>((e) => e.preventDefault());
    options()[1]?.addEventListener("click", opened);
    $("[data-search-form]").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(opened).toHaveBeenCalledOnce();
  });

  test("Enter with no results opens nothing", async () => {
    const { load } = fakeIndex({});
    start(load);
    button().click();
    await settle();
    const e = new Event("submit", { cancelable: true });
    $("[data-search-form]").dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  test("Ctrl K and Cmd K open it from anywhere; other keys don't", async () => {
    const { load } = fakeIndex({});
    start(load);
    const theme = $<HTMLButtonElement>(".theme-btn");
    theme.focus();
    expect(pressKey(window, "k").defaultPrevented).toBe(false);
    expect(dialog().open).toBe(false);
    expect(pressKey(window, "k", { metaKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(dialog().open).toBe(true);
    // Pressed again while open, it stays open and keeps what opened it.
    pressKey(window, "K", { ctrlKey: true });
    await settle();
    pressKey(input(), "Escape");
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(theme);
  });

  test("closing gives focus to the button when nothing else had it", async () => {
    const { load } = fakeIndex({});
    start(load);
    (document.activeElement as HTMLElement | null)?.blur();
    pressKey(window, "k", { ctrlKey: true });
    await settle();
    $<HTMLButtonElement>("[data-search-close]").click();
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(button());
  });

  test("a click on the backdrop closes it; a click inside does not", async () => {
    const { load } = fakeIndex({});
    start(load);
    button().click();
    await settle();
    // The dialog in the middle of a 1280 by 800 window.
    dialog().getBoundingClientRect = () => new DOMRect(340, 100, 600, 500);
    const on = (kind: string, clientX: number, clientY: number): boolean =>
      dialog().dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX, clientY }));
    input().click();
    expect(dialog().open).toBe(true);
    // A press on the dialog's own padding stays.
    on("pointerdown", 345, 105);
    on("click", 345, 105);
    expect(dialog().open).toBe(true);
    // A drag that selects the box's words and ends beside the dialog stays too.
    on("pointerdown", 500, 300);
    on("click", 100, 300);
    expect(dialog().open).toBe(true);
    on("pointerdown", 100, 300);
    on("click", 100, 300);
    expect(dialog().open).toBe(false);
  });

  test("a browser with command buttons and closedby closes it by itself: the script adds nothing", async () => {
    // What the browser acts on is in the header's markup.
    const close = $<HTMLButtonElement>("[data-search-close]");
    expect(close.getAttribute("commandfor")).toBe(dialog().id);
    expect(close.getAttribute("command")).toBe("close");
    expect(dialog().getAttribute("closedby")).toBe("any");
    Object.defineProperty(HTMLButtonElement.prototype, "command", {
      configurable: true,
      value: "",
    });
    Object.defineProperty(HTMLDialogElement.prototype, "closedBy", {
      configurable: true,
      value: "",
    });
    try {
      const { load } = fakeIndex({});
      start(load);
      button().click();
      await settle();
      dialog().getBoundingClientRect = () => new DOMRect(340, 100, 600, 500);
      // jsdom acts on neither, so a second close by the script would show as a closed dialog.
      close.click();
      for (const kind of ["pointerdown", "click"])
        dialog().dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX: 100, clientY: 300 }));
      expect(dialog().open).toBe(true);
    } finally {
      delete (HTMLButtonElement.prototype as { command?: string }).command;
      delete (HTMLDialogElement.prototype as { closedBy?: string }).closedBy;
    }
  });

  test("another search box opens it with its words, on a page a tab band brought in too", async () => {
    const { load } = fakeIndex({ chili: [hit("/lab/recipes/chili/", "Chili", "lab")], "": [] });
    start(load);
    // The boxes join the page after the search is wired, as a page brought in by a tab band's do.
    document.body.insertAdjacentHTML(
      "beforeend",
      `<form data-search-from action="/blog/"><input name="q" value="chili" /></form><form data-search-from></form>`,
    );
    const [words, bare] = [...document.querySelectorAll<HTMLFormElement>("form[data-search-from]")];
    const e = new Event("submit", { bubbles: true, cancelable: true });
    words?.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    await settle();
    expect(dialog().open).toBe(true);
    expect(input().value).toBe("chili");
    await settle();
    await settle();
    expect(options().map((a) => a.getAttribute("href"))).toEqual(["/lab/recipes/chili/"]);
    bare?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(input().value).toBe("");
  });

  test("a result with no title shows its address, and a dialog with no name names no list", async () => {
    dialog().removeAttribute("aria-label");
    const { load } = fakeIndex({ notes: [{ url: "/blog/notes/", excerpt: "notes", meta: {} }] });
    start(load);
    button().click();
    await settle();
    expect($("[data-search-results]").getAttribute("aria-label")).toBe("");
    await type("notes");
    expect($(".search-hit-t").textContent).toBe("/blog/notes/");
  });

  test("on its own it loads Pagefind from the site, and a page without it says search is not available", async () => {
    initSearch();
    button().click();
    await vi.waitFor(() => expect(dialog().open).toBe(true));
    await settle();
    expect(status()).toBe("Search isn’t available right now.");
  });

  test("the site's root from the page decides where Pagefind is loaded from", async () => {
    document.body.dataset["root"] = "/markurtz/";
    const { load } = fakeIndex({});
    start(load);
    button().click();
    await settle();
    await settle();
    expect(load).toHaveBeenCalledWith("/markurtz/pagefind/pagefind.js");
    delete document.body.dataset["root"];
  });
});

/** The addresses the dialog shows for a query, when Pagefind answers it with these results. */
const search = async (q: string, hits: Hit[]): Promise<(string | null)[]> => {
  start(fakeIndex({ [q]: hits }).load);
  button().click();
  await settle();
  await type(q);
  return options().map((a) => a.getAttribute("href"));
};

/** Whether the dialog keeps a result whose matched word is `found`. */
const answers = async (q: string, found: string): Promise<boolean> =>
  (await search(q, [page(found, [0])])).length === 1;

describe("which results answer a search", { tags: ["sanity"] }, () => {
  test.each([
    ["creme", "Crème"],
    ["brulee", "Brûlée,"],
    ["reykjavik", "Reykjavík!"],
    ["make", "make-ahead"],
    ["ahead", "make-ahead"],
    ["3d", "3D"],
    ["printing", "printing"],
  ])(
    "case, accents, punctuation and hyphens are forgiven, and numbers kept: %s finds %s",
    async (q, found) => {
      expect(await answers(q, found)).toBe(true);
    },
  );

  test.each([
    ["running", "runs"],
    ["cookies", "cookie"],
    ["berries", "berry"],
    ["baking", "bake"],
    ["tables", "table"],
  ])("%s and %s answer each other", async (a, b) => {
    expect(await answers(a, b)).toBe(true);
    dialog().close();
    document.body.innerHTML = HEADER;
    expect(await answers(b, a)).toBe(true);
  });

  test("a word still being typed matches the words it starts", async () => {
    expect(await answers("antarc", "antarctica")).toBe(true);
  });

  test.each([
    ["vegetarian", "ive"],
    ["xqzvw", "x"],
    ["pottery", "pot"],
    // A short word keeps its ending.
    ["the", "th"],
    ["bus", "bu"],
  ])("%s does not answer to %s", async (q, found) => {
    expect(await answers(q, found)).toBe(false);
  });

  test.each([
    ["the matched word answers the query", "cookie", page("Brown butter cookies. Chewy.", [2])],
    ["the page has an accent", "reykjavik", page("Photos from Reykjavík.", [2])],
    ["the query has an accent", "reykjavík", page("Photos from Reykjavik.", [2])],
    ["any one matched word does", "oak table", page("A dark kitchen table.", [1, 3])],
    ["it has no words to check", "anything", hit("/x/", "X")],
    ["it says nowhere it matched", "anything", page("words", [])],
  ])("a result stays when %s", async (_, q, found) => {
    expect(await search(q, [found])).toEqual(["/x/"]);
  });

  test.each([
    ["its match points past the page's words", "cookie", page("Chewy cookies", [9])],
    ["Pagefind matched a shortened query", "vegetarian", page("Photos and films I've taken", [3])],
    ["Pagefind matched one letter", "xqzvw", page("Scholar (goes to another site). X (goes", [5])],
  ])("a result goes when %s", async (_, q, found) => {
    expect(await search(q, [found])).toEqual([]);
  });
});

describe("the order of the results", { tags: ["sanity"] }, () => {
  /** Each group's heading and its results' addresses. */
  const groups = (): [string | null | undefined, (string | null)[]][] =>
    [...document.querySelectorAll("[role=group]")].map((g) => [
      g.querySelector("p")?.textContent,
      [...g.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    ]);

  test.each([
    ["Buttermilk pancakes", "pancake", 1],
    ["Brown butter cookies", "brown cookies", 2],
    ["Chichén Itzá", "chichen", 1],
    ["Kitchen table", "chair", 0],
  ])("%s holds %s %i times", async (title, q, n) => {
    // Rivals holding none, one, and so on up to all of the query's words. The title comes last of
    // those that hold as many, and before those that hold fewer.
    const asked = q.split(" ");
    const rivals = [...asked.keys(), asked.length].map((k) =>
      hit(`/${k}/`, ["Other", ...asked.slice(0, k)].join(" "), "lab"),
    );
    const order = await search(q, [...rivals, hit("/title/", title, "lab")]);
    const ahead = Array.from({ length: asked.length + 1 - n }, (_, i) => `/${asked.length - i}/`);
    expect(order.slice(0, order.indexOf("/title/"))).toEqual(ahead);
  });

  test("groups by section in the site's order, posts and other pages last", async () => {
    await search("x", [
      hit("/about/", "About", "site"),
      hit("/blog/", "Posts", "blog"),
      hit("/studio/", "Studio", "studio"),
      hit("/lab/", "Lab", "lab"),
      hit("/professional/", "Professional", "professional"),
    ]);
    expect(groups()).toEqual([
      ["Professional", ["/professional/"]],
      ["Lab", ["/lab/"]],
      ["Studio", ["/studio/"]],
      ["Posts", ["/blog/"]],
      ["About this site", ["/about/"]],
    ]);
  });

  test("leaves out the sections with no result", async () => {
    await search("x", [hit("/about/", "About", "site"), hit("/lab/", "Lab", "lab")]);
    expect(groups().map(([g]) => g)).toEqual(["Lab", "About this site"]);
  });

  test("in a section, title matches come first, otherwise Pagefind's order stays", async () => {
    expect(
      await search("chilis", [
        hit("/lab/a/", "Weeknight chili", "lab"),
        hit("/lab/b/", "Sheet-pan chicken", "lab"),
        hit("/lab/c/", "Chili crisp noodles", "lab"),
        hit("/lab/d/", "Garlic green beans", "lab"),
      ]),
    ).toEqual(["/lab/a/", "/lab/c/", "/lab/b/", "/lab/d/"]);
  });

  test("a result with no section, or one it doesn't know, goes under the site's pages", async () => {
    await search("q", [hit("/x/", "X"), hit("/y/", "Y", "elsewhere"), hit("/lab/", "Lab", "lab")]);
    expect(groups()).toEqual([
      ["Lab", ["/lab/"]],
      ["About this site", ["/x/", "/y/"]],
    ]);
  });

  test("no results make no groups", async () => {
    await search("q", []);
    expect(groups()).toEqual([]);
  });
});
