// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What each kind of page's body takes, row by row: forms, picks, runs, moves, adds and issues.
import { describe, expect, test } from "vitest";
import { KINDS, kindNamed } from "../../src/kinds";
import {
  addAt,
  bodyIssues,
  formOf,
  HOME_CARD,
  isDoor,
  landingOf,
  listedKinds,
  LISTS,
  PICKED,
  pickedOf,
  picksOf,
  placesOf,
  rulesOf,
  spanOf,
  wordOf,
  type BodyForm,
} from "../../src/rows";
import { readPage } from "../../src/short";
import { readSite } from "../../src/site";

const SITE = readSite({ labels: {}, filters: { software: { role: { name: "Built at" } } } });

const home = kindNamed("home");
const about = kindNamed("about");
const software = kindNamed("software list");

/** Home's body in short: a section with its cards. */
const homeBody = [
  { section: "Built" },
  { text: "Things I made." },
  { cards: ["/professional/software/a", "/professional/software/b"] },
  { text: "[More](/professional/software)" },
  { section: "Talks" },
  { cards: "talk", limit: 3 },
];

/** What Home says of some words written after a section's cards. */
const afterCards = (text: string): string[] =>
  bodyIssues(kindNamed("home"), [{ section: "Software" }, { cards: "software" }, { text }]);

describe("forms and picks", { tags: ["smoke"] }, () => {
  test("each kind's body form", () => {
    expect(
      ["home", "professional", "software list", "about", "toolkit", "project"].map((k) =>
        formOf(kindNamed(k)),
      ),
    ).toEqual(["home", "lists", "list", "prose", "parts", "entry"]);
  });

  test("picks, doors and the card Home draws", () => {
    expect(pickedOf("/blog/posts/x")?.kinds).toEqual(["post", "external"]);
    expect(pickedOf("/lab/recipes/x")).toBeUndefined();
    expect(isDoor("/studio")).toBe(true);
    expect(isDoor("/studio/albums/antarctica")).toBe(false);
    expect(HOME_CARD["research"]).toBe("paper");
    expect(listedKinds("post")).toEqual(["post", "external"]);
    expect(listedKinds("recipe")).toEqual(["recipe"]);
    expect(HOME_CARD["external"]).toBeUndefined();
    expect(bodyIssues(kindNamed("home"), [{ section: "Recipes" }, { cards: "recipe" }])).toEqual([
      "Home has no cards for recipe; it shows software, talks, papers and patents, projects, albums or posts",
    ]);
  });

  test("the list pages and Home's kinds come from the kinds, each as it always was", () => {
    expect(LISTS).toEqual({
      "software list": { kind: "software" },
      "research list": { kind: "research" },
      "speaking list": { kind: "talk" },
      "projects list": { kind: "project" },
      "recipes list": { kind: "recipe" },
      "experiments list": { kind: "experiment" },
      studio: { kind: "album" },
      blog: { kind: "post" },
      explainers: { kind: "post", where: { list: "explainers" } },
      notes: { kind: "post", where: { list: "notes" } },
    });
    expect(PICKED.map((p) => [p.folder, p.kinds, p.card, p.words])).toEqual([
      ["/professional/software/", ["software"], "software", "software"],
      ["/professional/speaking/", ["talk"], "talk", "talks"],
      ["/professional/research/", ["research"], "paper", "papers and patents"],
      ["/lab/projects/", ["project"], "project", "projects"],
      ["/studio/albums/", ["album"], "studio", "albums"],
      ["/blog/posts/", ["post", "external"], "post", "posts"],
    ]);
  });

  test("a row's word, its picks and lone links", () => {
    expect(wordOf({ text: "a" })).toBe("text");
    expect(wordOf({ id: "x" })).toBeUndefined();
    expect(wordOf("text")).toBeUndefined();
    expect(picksOf({ cards: ["/a", { "/b": "Words" }, 3] })).toEqual(["/a", "/b"]);
    expect(picksOf({ cards: "software" })).toBeUndefined();
    // A lone link after a section's cards is its "see all"; words with a link in them are words.
    expect(afterCards("[More](/x)")).toEqual([]);
    expect(afterCards("  [More](/x) ")).toEqual([]);
    expect(afterCards("See [more](/x)")).toEqual([
      'the section "Software" holds words this page has no place for: one line before its cards, and a link after',
    ]);
  });
});

describe("runs and moves", { tags: ["sanity"] }, () => {
  test("runs and spans", () => {
    const rows = [{ text: "lead" }, ...homeBody];
    // The rows before the first section are a run of their own, which no section moves into.
    expect(placesOf(home, rows, 1)).toEqual([7]);
    expect(placesOf(home, rows, 5)).toEqual([1]);
    expect(spanOf(rows, 1)).toBe(4);
    expect(spanOf(rows, 2)).toBe(1);
    expect(bodyIssues(home, [])).toEqual([]);
  });

  test("Home: sections move between sections; a line of words goes, cards stay", () => {
    expect(rulesOf(home, homeBody, 0)).toEqual({ moves: true, removes: true });
    expect(rulesOf(home, homeBody, 1)).toEqual({ moves: false, removes: true });
    expect(rulesOf(home, homeBody, 2)).toEqual({ moves: false, removes: false });
    expect(placesOf(home, homeBody, 4)).toEqual([0]);
    expect(placesOf(home, homeBody, 0)).toEqual([6]);
    expect(placesOf(home, homeBody, 2)).toEqual([]);
    expect(landingOf(homeBody, 0, 6)).toBe(2);
    expect(landingOf(homeBody, 4, 0)).toBe(0);
  });

  test("a list page keeps its list first", () => {
    const rows = [{ cards: "software" }, { section: "A" }, { text: "a" }, { section: "B" }];
    expect(rulesOf(software, rows, 0)).toEqual({ moves: false, removes: false });
    expect(rulesOf(software, rows, 2)).toEqual({ moves: false, removes: true });
    expect(placesOf(software, rows, 3)).toEqual([1]);
    expect(rulesOf(kindNamed("professional"), [{ section: "A" }], 0).removes).toBe(false);
    expect(rulesOf(kindNamed("accessibility"), [{ section: "A" }], 0).moves).toBe(false);
    expect(rulesOf(kindNamed("project"), [{ text: "a" }], 0)).toEqual({
      moves: true,
      removes: true,
    });
  });

  test("About: its heading stays, its slot section stays empty, new rows go before it", () => {
    const rows = [
      { section: "Hi" },
      { text: "a" },
      { section: "More" },
      { text: "b" },
      { section: "Find" },
    ];
    expect(rulesOf(about, rows, 0)).toEqual({ moves: false, removes: false });
    expect(rulesOf(about, rows, 4)).toEqual({ moves: true, removes: false });
    expect(rulesOf(about, rows, 2)).toEqual({ moves: true, removes: true });
    // The words never go under Find, nor above the heading.
    expect(placesOf(about, rows, 1)).toEqual([3, 4]);
    expect(addAt(about, rows)).toBe(4);
    expect(addAt(home, homeBody)).toBe(6);
  });
});

describe("bodyIssues", { tags: ["sanity"] }, () => {
  test("pages that fit their kind have none; an entry's page takes every row", () => {
    expect(bodyIssues(home, homeBody)).toEqual([]);
    expect(bodyIssues(kindNamed("project"), [{ media: [1] }, { gear: "x" }])).toEqual([]);
    expect(
      bodyIssues(
        software,
        [
          { cards: "software", filters: ["role"] },
          { section: "A" },
          { text: "A line." },
          { text: "[More](/x)" },
        ],
        SITE,
      ),
    ).toEqual([]);
    expect(
      bodyIssues(kindNamed("explainers"), [{ cards: "post", where: { list: "explainers" } }]),
    ).toEqual([]);
    expect(bodyIssues(about, [{ section: "Hi" }, { text: "a" }, { section: "Find" }])).toEqual([]);
    expect(bodyIssues(kindNamed("not found"), [{ section: "Gone" }, { cards: ["/"] }])).toEqual([]);
    expect(bodyIssues(kindNamed("toolkit"), [{ section: "Desk" }, { gear: "Desk" }])).toEqual([]);
    expect(
      bodyIssues(kindNamed("professional"), [{ section: "Work" }, { cards: "experience" }]),
    ).toEqual([]);
  });

  test.each([
    ["home", [{ text: "a" }, { media: [1] }], "every row of Home sits in a section"],
    ["home", [{ media: [1] }], "a media row has no place on this page"],
    ["home", [{ section: "S" }], 'the section "S" has no cards'],
    ["home", [{ section: "S" }, { cards: ["/"] }, { cards: ["/"] }], "has two rows of cards"],
    ["home", [{ section: "S" }, { cards: "experience" }], "Home has no cards for experience"],
    ["home", [{ section: "S" }, { cards: ["/"] }, { text: "more words" }], "one line before"],
    ["home", [{ section: "S" }, { note: "n" }, { cards: ["/"] }], "a note row has no place"],
    [
      "home",
      [{ section: "S" }, { cards: ["/lab/projects/a", "/studio/albums/b"] }],
      "entries of one kind Home shows",
    ],
    ["home", [{ section: "S" }, { cards: ["/lab/recipes/a"] }], "entries of one kind Home shows"],
    ["software list", [{ section: "S" }], "starts with one row of every software"],
    ["software list", [{ cards: "software", limit: 3 }], "leave limit out"],
    ["software list", [{ cards: "software", where: { a: 1 } }], "leave where out"],
    ["notes", [{ cards: "post" }], 'where {"list":"notes"}, and its row must say so'],
    ["software list", [{ cards: "software", filters: ["hue"] }], 'filter "hue" in site.yaml'],
    [
      "software list",
      [{ cards: "software" }, { section: "S" }, { text: "a" }, { text: "b" }],
      "one line and a link",
    ],
    ["professional", [{ text: "a" }], "each section of this page holds one experience row"],
    ["professional", [{ section: "W" }, { cards: "talk" }], '("W")'],
    ["about", [{ text: "a" }, { section: "Hi" }], "first row is a section: its heading"],
    ["about", [{ section: "Hi" }, { media: [1] }], "a media row has no place on this page, which"],
    ["about", [{ section: "Hi" }], "draws find, each under a section with nothing"],
    ["not found", [{ section: "Gone" }, { text: "a" }], "shows no words of its own"],
    ["link expired", [{ section: "Gone" }, { section: "B" }], 'the section "B" has no place'],
  ])("%s with %j: %s", (kind, rows, message) => {
    expect(bodyIssues(kindNamed(kind), rows, SITE).join("\n")).toContain(message);
  });
});

/** A gallery as the Site manager makes one: no kind of the site's own. */
const gallery = (flow: "time" | "written") =>
  ({
    ...kindNamed("album"),
    name: "gallery",
    form: "gallery",
    shape: { flow, intro: true },
  }) as const;

describe("a client gallery's page", { tags: ["sanity"] }, () => {
  test("takes sections and words, and runs of its pictures when laid out as written", () => {
    expect(formOf(gallery("time"))).toBe("gallery");
    const rows = [{ section: "Cake" }, { text: "Hi." }, { note: "Yes." }, { place: true }, "?"];
    expect(bodyIssues(gallery("time"), rows)).toEqual([]);
    expect(bodyIssues(gallery("written"), [...rows, { media: [1] }])).toEqual([]);
    expect(bodyIssues(gallery("time"), [{ media: [1] }, { cards: [] }, { cards: "talk" }])).toEqual(
      ["a gallery's page has no media rows", "a gallery's page has no cards rows"],
    );
  });
});

describe("one reader for a row's word", { tags: ["sanity"] }, () => {
  test("a row's word is found wherever the row writes it, as the page's reader finds it", () => {
    const row = { id: "x", text: "hello" };
    expect(wordOf(row)).toBe("text");
    // The reader takes the same row as a text block, so the two agree on it.
    expect(readPage({ body: [row] }, { flow: "written", intro: false }).page["blocks"]).toEqual([
      { id: "x", type: "text", text: "hello" },
    ]);
    expect(wordOf({ text: "a", note: "b" })).toBeUndefined();
  });

  test("a section written with its id first still starts a run and takes its rows with it", () => {
    const rows = [{ text: "lead" }, { id: "s", section: "A" }, { text: "under" }, { section: "B" }];
    expect(placesOf(home, rows, 1)).toEqual([4]);
    expect(placesOf(home, rows, 3)).toEqual([1]);
    expect(spanOf(rows, 1)).toBe(2);
  });

  test("a gallery's page refuses a row it doesn't take however its keys are ordered", () => {
    expect(bodyIssues(gallery("time"), [{ id: "x", cards: "software" }])).toEqual([
      "a gallery's page has no cards rows",
    ]);
  });
});

describe("doors", { tags: ["sanity"] }, () => {
  test("an address that names no page is not a door, nor is a post's public address", () => {
    expect(isDoor("/does-not-exist")).toBe(false);
    expect(isDoor("/blog/state-of-ml")).toBe(false);
    expect(isDoor("/")).toBe(true);
    expect(isDoor("/lab/projects")).toBe(true);
  });

  test("a hand-picked card to no page fails the page", () => {
    const rows = [{ section: "Doors" }, { cards: ["/studio", "/does-not-exist"] }];
    expect(bodyIssues(home, rows, SITE)).toEqual([
      expect.stringContaining("a hand-picked run of cards takes entries of one kind Home shows"),
    ]);
    expect(
      bodyIssues(home, [{ section: "Doors" }, { cards: ["/studio", "/about"] }], SITE),
    ).toEqual([]);
  });
});

describe("what a refused row is told", { tags: ["sanity"] }, () => {
  test("a row with no word is not called a row row", () => {
    const told = bodyIssues(home, [{ section: "A" }, { cards: "talk" }, { id: "x" }], SITE);
    expect(told).toEqual(["a row has no place on this page"]);
  });

  test("a page that shows its parts alone says so, and never that it shows words", () => {
    expect(bodyIssues(kindNamed("accessibility"), [{ media: [1] }], SITE)).toContain(
      "a media row has no place on this page, which shows its own parts alone",
    );
    expect(
      bodyIssues(about, [{ section: "Hi" }, { section: "Find" }, { media: [1] }], SITE),
    ).toContain("a media row has no place on this page, which shows words");
  });
});

describe("Toolkit and the pages with parts", { tags: ["sanity"] }, () => {
  const toolkit = kindNamed("toolkit");

  test("Toolkit's sections and gear move and can be taken out, as its checks allow them", () => {
    const rows = [
      { section: "Cameras" },
      { gear: "Bodies" },
      { section: "Shop" },
      { gear: "Saws" },
    ];
    expect(bodyIssues(toolkit, rows, SITE)).toEqual([]);
    expect(rulesOf(toolkit, rows, 0)).toEqual({ moves: true, removes: true });
    expect(rulesOf(toolkit, rows, 1)).toEqual({ moves: true, removes: true });
    expect(placesOf(toolkit, rows, 2)).toEqual([0]);
    expect(placesOf(toolkit, rows, 3)).toEqual([0, 1, 2]);
  });

  test("a section's last row stays where emptying the section would take a part's place", () => {
    // About draws its links under the section written with nothing under it.
    const rows = [{ section: "Hi" }, { section: "Story" }, { text: "Words." }, { section: "Find" }];
    expect(bodyIssues(about, rows, SITE)).toEqual([]);
    expect(rulesOf(about, rows, 2)).toEqual({ moves: false, removes: false });
    expect(placesOf(about, rows, 2)).toEqual([]);
    // With a second row under it, either can go.
    const two = [...rows.slice(0, 3), { text: "More." }, rows[3]];
    expect(rulesOf(about, two, 2)).toEqual({ moves: true, removes: true });
    // The section itself still goes, with its row.
    expect(rulesOf(about, rows, 1)).toEqual({ moves: true, removes: true });
    // A page with no parts of its own keeps no such row.
    const privacy = [{ section: "A" }, { text: "Words." }];
    expect(rulesOf(kindNamed("privacy"), privacy, 1)).toEqual({ moves: true, removes: true });
  });
});

describe("every kind's form", { tags: ["sanity"] }, () => {
  test("each kind the site has is laid out in one of the forms, by name", () => {
    const forms: Record<string, BodyForm> = {
      home: "home",
      professional: "lists",
      "software list": "list",
      "research list": "list",
      "speaking list": "list",
      "projects list": "list",
      "recipes list": "list",
      "experiments list": "list",
      studio: "list",
      blog: "list",
      explainers: "list",
      notes: "list",
      about: "prose",
      colophon: "prose",
      privacy: "prose",
      "client terms": "prose",
      accessibility: "parts",
      clients: "parts",
      toolkit: "parts",
      "not found": "parts",
      "link expired": "parts",
    };
    expect(Object.fromEntries(KINDS.map((k) => [k.name, formOf(k)]))).toEqual(
      Object.fromEntries(KINDS.map((k) => [k.name, forms[k.name] ?? "entry"])),
    );
    // Every name above is a kind there is, so the table can't keep a kind that is gone.
    expect(Object.keys(forms).filter((name) => !KINDS.some((k) => k.name === name))).toEqual([]);
  });
});
