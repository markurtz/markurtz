// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import {
  arrange,
  related,
  relevant,
  stem,
  titleMatches,
  words,
  type Hit,
} from "../../../src/scripts/search-dialog";
import { isShortcut } from "../../../src/scripts/search";

/** A result as Pagefind gives it. */
const hit = (url: string, title: string, section?: string, more: Partial<Hit> = {}): Hit => ({
  url,
  excerpt: "",
  meta: section === undefined ? { title } : { title, section },
  ...more,
});

/** A result with its words and where the query matched them. */
const page = (content: string, locations: number[]): Hit =>
  hit("/x/", "X", "site", { content, locations });

/** A key press, with the modifier keys held. */
const press = (
  key: string,
  mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {},
) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("words", { tags: ["sanity"] }, () => {
  test("drops case, accents and punctuation", () => {
    expect(words("Crème Brûlée, Reykjavík!")).toEqual(["creme", "brulee", "reykjavik"]);
  });

  test("splits on hyphens and keeps numbers", () => {
    expect(words("make-ahead 3D printing")).toEqual(["make", "ahead", "3d", "printing"]);
  });
});

describe("stem and related", { tags: ["sanity"] }, () => {
  test.each([
    ["running", "runs"],
    ["cookies", "cookie"],
    ["berries", "berry"],
    ["baking", "bake"],
    ["tables", "table"],
  ])("%s and %s share a stem", (a, b) => {
    expect(stem(a)).toBe(stem(b));
    expect(related(a, b)).toBe(true);
    expect(related(b, a)).toBe(true);
  });

  test("a word still being typed matches the words it starts", () => {
    expect(related("antarc", "antarctica")).toBe(true);
  });

  test.each([
    ["vegetarian", "ive"],
    ["xqzvw", "x"],
    ["pottery", "pot"],
  ])("%s does not answer to %s", (query, found) => {
    expect(related(query, found)).toBe(false);
  });

  test("a short word keeps its ending", () => {
    expect(stem("the")).toBe("the");
    expect(stem("bus")).toBe("bus");
  });
});

describe("relevant", { tags: ["sanity"] }, () => {
  test("keeps a result whose matched word answers the query", () => {
    expect(relevant(page("Brown butter cookies. Chewy.", [2]), "cookie")).toBe(true);
  });

  test("forgives accents in the page and the query", () => {
    expect(relevant(page("Photos from Reykjavík.", [2]), "reykjavik")).toBe(true);
    expect(relevant(page("Photos from Reykjavik.", [2]), "reykjavík")).toBe(true);
  });

  test("drops a result whose match points past the page's words", () => {
    expect(relevant(page("Chewy cookies", [9]), "cookie")).toBe(false);
  });

  test("drops a result Pagefind matched on a shortened query", () => {
    expect(relevant(page("Photos and films I've taken", [3]), "vegetarian")).toBe(false);
    expect(relevant(page("Scholar (goes to another site). X (goes", [5]), "xqzvw")).toBe(false);
  });

  test("keeps a result when any one matched word answers any query word", () => {
    expect(relevant(page("A dark kitchen table.", [1, 3]), "oak table")).toBe(true);
  });

  test("keeps a result it cannot check", () => {
    expect(relevant(hit("/x/", "X"), "anything")).toBe(true);
    expect(relevant(page("words", []), "anything")).toBe(true);
  });
});

describe("titleMatches", { tags: ["sanity"] }, () => {
  test.each([
    ["Buttermilk pancakes", "pancake", 1],
    ["Brown butter cookies", "brown cookies", 2],
    ["Chichén Itzá", "chichen", 1],
    ["Kitchen table", "chair", 0],
  ] as const)("%s holds %s %i times", (title, q, n) => {
    expect(titleMatches(title, q)).toBe(n);
  });
});

describe("arrange", { tags: ["sanity"] }, () => {
  test("groups by section in the site's order, posts and other pages last", () => {
    const groups = arrange(
      [
        hit("/about/", "About", "site"),
        hit("/blog/", "Posts", "blog"),
        hit("/studio/", "Studio", "studio"),
        hit("/lab/", "Lab", "lab"),
        hit("/professional/", "Professional", "professional"),
      ],
      "x",
    );
    expect(groups.map(([g]) => g)).toEqual(["professional", "lab", "studio", "blog", "site"]);
  });

  test("leaves out the sections with no result", () => {
    const groups = arrange([hit("/about/", "About", "site"), hit("/lab/", "Lab", "lab")], "x");
    expect(groups.map(([g]) => g)).toEqual(["lab", "site"]);
  });

  test("in a section, title matches come first, otherwise Pagefind's order stays", () => {
    const [[, lab] = ["lab", []]] = arrange(
      [
        hit("/lab/a/", "Weeknight chili", "lab"),
        hit("/lab/b/", "Sheet-pan chicken", "lab"),
        hit("/lab/c/", "Chili crisp noodles", "lab"),
        hit("/lab/d/", "Garlic green beans", "lab"),
      ],
      "chilis",
    );
    expect(lab.map((h) => h.url)).toEqual(["/lab/a/", "/lab/c/", "/lab/b/", "/lab/d/"]);
  });

  test("a result with no section, or one it doesn't know, goes under the site's pages", () => {
    const groups = arrange(
      [hit("/x/", "X"), hit("/y/", "Y", "elsewhere"), hit("/lab/", "Lab", "lab")],
      "q",
    );
    expect(groups).toEqual([
      ["lab", [hit("/lab/", "Lab", "lab")]],
      ["site", [hit("/x/", "X"), hit("/y/", "Y", "elsewhere")]],
    ]);
  });

  test("no results make no groups", () => {
    expect(arrange([], "q")).toEqual([]);
  });
});

describe("isShortcut", { tags: ["sanity"] }, () => {
  test.each([
    ["Ctrl K", press("k", { ctrlKey: true })],
    ["Cmd K", press("k", { metaKey: true })],
    ["Ctrl K with Caps Lock", press("K", { ctrlKey: true })],
  ])("%s opens search", (_, e) => {
    expect(isShortcut(e)).toBe(true);
  });

  test.each([
    ["a bare k", press("k")],
    ["a slash", press("/")],
    ["Ctrl Shift K", press("K", { ctrlKey: true, shiftKey: true })],
    ["Ctrl Alt K", press("k", { ctrlKey: true, altKey: true })],
    ["Ctrl J", press("j", { ctrlKey: true })],
  ])("%s does not", (_, e) => {
    expect(isShortcut(e)).toBe(false);
  });
});
