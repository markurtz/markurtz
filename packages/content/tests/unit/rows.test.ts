// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What each kind of page's body takes, row by row: forms, picks, runs, moves, adds and issues.
import { describe, expect, test } from "vitest";
import { kindNamed } from "../../src/kinds";
import {
  addAt,
  bodyIssues,
  formOf,
  HOME_CARD,
  isDoor,
  isLink,
  landingOf,
  listedKinds,
  pickedOf,
  PICKED_WORDS,
  picksOf,
  placesOf,
  rulesOf,
  runsOf,
  spanOf,
  wordOf,
} from "../../src/rows";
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
    expect(PICKED_WORDS).toBe("software, talks, papers and patents, projects, albums or posts");
  });

  test("a row's word, its picks and lone links", () => {
    expect(wordOf({ text: "a" })).toBe("text");
    expect(wordOf({ id: "x" })).toBeUndefined();
    expect(wordOf("text")).toBeUndefined();
    expect(picksOf({ cards: ["/a", { "/b": "Words" }, 3] })).toEqual(["/a", "/b"]);
    expect(picksOf({ cards: "software" })).toBeUndefined();
    expect(isLink("[More](/x)")).toBe(true);
    expect(isLink("See [more](/x)")).toBe(false);
    expect(isLink(3)).toBe(false);
  });
});

describe("runs and moves", { tags: ["sanity"] }, () => {
  test("runs and spans", () => {
    const rows = [{ text: "lead" }, ...homeBody];
    expect(runsOf(rows).map((r) => [r.at, r.count, r.section])).toEqual([
      [0, 1, false],
      [1, 4, true],
      [5, 2, true],
    ]);
    expect(spanOf(rows, 1)).toBe(4);
    expect(spanOf(rows, 2)).toBe(1);
    expect(runsOf([])).toEqual([]);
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
    expect(rulesOf(kindNamed("toolkit"), [{ section: "A" }], 0).moves).toBe(false);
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
    ["software list", [{ cards: "software", filters: ["colour"] }], 'filter "colour" in site.yaml'],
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

describe("a client gallery's page", { tags: ["sanity"] }, () => {
  /** A gallery as the Site manager makes one: no kind of the site's own. */
  const gallery = (flow: "time" | "written") =>
    ({ ...kindNamed("album"), name: "gallery", shape: { flow, intro: true } }) as const;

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
