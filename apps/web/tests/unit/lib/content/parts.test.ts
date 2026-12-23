// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page of the site's own, grouped as its page draws it: sections with what follows them, a
// section of cards, a section of words, and a list page's list. A row a page can't show fails.
import { describe, expect, test } from "vitest";
import {
  cardsSection,
  groupParts,
  homeSections,
  listParts,
  listSections,
  textSection,
  type PartSection,
} from "../../../../src/lib/content/parts";
import type { PagePart } from "../../../../src/lib/content/schema";

const heading = (title: string): PagePart => ({ row: "section", id: title.toLowerCase(), title });
const words = (text: string): PagePart => ({ row: "text", text });
const link = (label: string, to: string): PagePart => ({
  row: "text",
  text: `[${label}](/${to})`,
  more: [`${to}/`, label],
});
const picks: PagePart = { row: "picks", kind: "software", keys: ["a"], more: ["x/", "More"] };
const list = (kind = "software", more: Partial<PagePart> = {}): PagePart =>
  ({ row: "list", kind, ...more }) as PagePart;
const section = (...parts: PagePart[]): PartSection => ({ id: "s", title: "S", parts });

describe("groupParts", { tags: ["sanity"] }, () => {
  test("puts each row under the section before it, and rows before any section in the lead", () => {
    const parts = [words("lead"), heading("One"), words("a"), heading("Two"), picks];
    expect(groupParts(parts)).toEqual({
      lead: [words("lead")],
      sections: [
        { id: "one", title: "One", parts: [words("a")] },
        { id: "two", title: "Two", parts: [picks] },
      ],
    });
  });
});

describe("cardsSection", { tags: ["sanity"] }, () => {
  test("words before the cards are the intro; the cards' own link is the see-all", () => {
    expect(cardsSection("home", section(words("Intro"), picks))).toEqual({
      id: "s",
      title: "S",
      intro: "Intro",
      cards: picks,
      more: ["x/", "More"],
    });
  });

  test("a lone link after the cards is the see-all, and pages of their own take none", () => {
    expect(cardsSection("home", section(list(), link("All", "toolkit"))).more).toEqual([
      "toolkit/",
      "All",
    ]);
    const pages: PagePart = {
      row: "pages",
      cards: [{ name: "A", path: "a/", icon: "a", desc: "d" }],
    };
    expect(cardsSection("home", section(pages))).toEqual({ id: "s", title: "S", cards: pages });
  });

  test.each([
    [[picks, picks], /two rows of cards/],
    [[words("a"), words("b"), picks], /holds words this page has no place for/],
    [[picks, words("after")], /holds words this page has no place for/],
    [[words("a")], /has no cards/],
  ])("%j fails, naming the page and the section", (parts, message) => {
    expect(() => cardsSection("home", section(...(parts as PagePart[])))).toThrow(message);
    expect(() => cardsSection("home", section(...(parts as PagePart[])))).toThrow(
      `home: the section "S"`,
    );
  });
});

describe("textSection", { tags: ["sanity"] }, () => {
  test("one line and a see-all link, either or both", () => {
    expect(textSection("studio", section(words("Line"), link("All", "toolkit")))).toEqual({
      id: "s",
      title: "S",
      intro: "Line",
      more: ["toolkit/", "All"],
    });
    expect(textSection("studio", section())).toEqual({ id: "s", title: "S" });
  });

  test.each([[[words("a"), words("b")]], [[picks]], [[link("A", "a"), link("B", "b")]]])(
    "%j holds more than a list page shows",
    (parts) => {
      expect(() => textSection("studio", section(...(parts as PagePart[])))).toThrow(
        /holds more than this page shows/,
      );
    },
  );
});

describe("listParts", { tags: ["sanity"] }, () => {
  test("the list first, then sections of words", () => {
    const parts = [list(), heading("Gear"), words("Line")];
    expect(listParts("Software", parts, "software")).toEqual({
      list: list(),
      sections: [{ id: "gear", title: "Gear", intro: "Line" }],
    });
  });

  test("a list the page narrows itself must say so, as the page does", () => {
    const narrowed = list("post", { where: { list: "notes" }, only: [] } as Partial<PagePart>);
    expect(listParts("Notes", [narrowed], "post", { list: "notes" }).list).toBe(narrowed);
    expect(() => listParts("Notes", [list("post")], "post", { list: "notes" })).toThrow(
      /shows the post entries where \{"list":"notes"\}/,
    );
    expect(() => listParts("Software", [narrowed], "software")).toThrow(
      /one row of every software/,
    );
    expect(() =>
      listParts("Blog", [list("post", { where: { list: "notes" } } as Partial<PagePart>)], "post"),
    ).toThrow(/this list shows every entry: leave where out/);
  });

  test.each([
    [[], /starts with one row of every software/],
    [[list("talk")], /starts with one row of every software/],
    [[words("first"), list()], /starts with one row of every software/],
    [[list(), list()], /starts with one row of every software/],
    [[list("software", { limit: 3 } as Partial<PagePart>)], /leave limit out/],
  ])("%j fails, naming the page", (parts, message) => {
    expect(() => listParts("Software", parts as PagePart[], "software")).toThrow(
      new RegExp(`Software: [\\s\\S]*${message.source}`),
    );
  });
});

describe("homeSections", { tags: ["sanity"] }, () => {
  test("every section of cards, and a list of a kind Home has cards for", () => {
    expect(
      homeSections([heading("Made"), list("project", { limit: 2 } as Partial<PagePart>)]),
    ).toEqual([
      { id: "made", title: "Made", cards: list("project", { limit: 2 } as Partial<PagePart>) },
    ]);
  });

  test("a row before any section, or a kind Home has no cards for, fails", () => {
    expect(() => homeSections([picks])).toThrow(/every row of Home sits in a section/);
    expect(() =>
      homeSections([heading("Jobs"), list("experience")], "src/content/page.yaml"),
    ).toThrow(
      "src/content/page.yaml: Home has no cards for experience; it shows software, talks, papers and patents, projects, albums or posts",
    );
    expect(() => homeSections([heading("Empty")])).toThrow(
      'page.yaml: the section "Empty" has no cards',
    );
  });
});

describe("listSections", { tags: ["sanity"] }, () => {
  test("each section with its one list", () => {
    const parts = [heading("Work"), list("experience"), heading("School"), list("experience")];
    expect(listSections("professional", parts, "experience").map((s) => s.title)).toEqual([
      "Work",
      "School",
    ]);
  });

  test.each([
    [[words("lead"), heading("Work"), list("experience")]],
    [[heading("Work")]],
    [[heading("Work"), list("software")]],
    [[heading("Work"), list("experience"), words("more")]],
  ])("%j fails, naming the section", (parts) => {
    expect(() => listSections("professional", parts as PagePart[], "experience")).toThrow(
      /professional: each section of this page holds one experience row \("Work"\)/,
    );
  });
});
