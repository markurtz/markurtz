// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pointer map: every place a page names another, and the words moved or taken off with it.
import { describe, expect, test } from "vitest";
import {
  dropCook,
  dropLinks,
  linksIn,
  moveCook,
  movedAddress,
  moveLinks,
  pointedAt,
  pointersIn,
} from "../../src/pointers";

const FOLDERS = [
  "",
  "professional",
  "professional/software",
  "professional/software/guidellm",
  "professional/software/llm-compressor",
  "lab/recipes",
  "lab/recipes/rolls",
  "lab/recipes/rolls-sweet",
  "lab/recipes/chili",
  "blog",
  "blog/posts/2023-03-a-post",
  "toolkit",
  "studio",
];

const HOME = {
  title: "Mark Kurtz",
  summary: "See [the toolkit](/toolkit#photography).",
  body: [
    { section: "Take it apart" },
    {
      cards: [
        { "/professional": "My [research](/professional/software/guidellm) and engineering." },
        "/studio",
      ],
    },
    { section: "Built in the open" },
    {
      cards: ["/professional/software/guidellm", "/blog/posts/2023-03-a-post"],
      more: "[More software](/professional/software)",
    },
    { cards: "software", filters: ["kind"] },
  ],
};

describe("pointersIn", { tags: ["smoke"] }, () => {
  test("finds cards by hand in all their forms, links in words and the sections they sit under", () => {
    const found = pointersIn("", HOME, FOLDERS);
    expect(found.map((p) => [p.form, p.written, p.to, p.where, p.path.join("."), p.key])).toEqual([
      ["link", "/toolkit#photography", "toolkit", "summary", "summary", undefined],
      ["card", "/professional", "professional", "Take it apart", "body.1.cards.0", true],
      [
        "link",
        "/professional/software/guidellm",
        "professional/software/guidellm",
        "Take it apart",
        "body.1.cards.0./professional",
        undefined,
      ],
      ["card", "/studio", "studio", "Take it apart", "body.1.cards.1", undefined],
      [
        "card",
        "/professional/software/guidellm",
        "professional/software/guidellm",
        "Built in the open",
        "body.3.cards.0",
        undefined,
      ],
      [
        "card",
        "/blog/posts/2023-03-a-post",
        "blog/posts/2023-03-a-post",
        "Built in the open",
        "body.3.cards.1",
        undefined,
      ],
      [
        "link",
        "/professional/software",
        "professional/software",
        "Built in the open",
        "body.3.more",
        undefined,
      ],
    ]);
  });

  test("finds a flow list of cards, a list of addresses under facts and links in facts", () => {
    const found = pointersIn(
      "professional/experience/red-hat",
      {
        title: "Red Hat",
        facts: {
          built: ["/professional/software/guidellm", "/blog/a-post"],
          related: ["/lab/recipes/rolls"],
          venue: "with [a post](/blog/a-post/)",
        },
        body: [{ cards: ["/", "/nowhere"] }, { text: "Rows with no words" }, "stray"],
      },
      FOLDERS,
    );
    expect(found.map((p) => [p.form, p.written, p.to, p.where])).toEqual([
      ["list", "/professional/software/guidellm", "professional/software/guidellm", "built"],
      ["list", "/blog/a-post", "blog/posts/2023-03-a-post", "built"],
      ["list", "/lab/recipes/rolls", "lab/recipes/rolls", "related"],
      ["link", "/blog/a-post/", "blog/posts/2023-03-a-post", "venue"],
      ["card", "/", "", "the page's top"],
      ["card", "/nowhere", undefined, "the page's top"],
    ]);
  });

  test("finds the recipes a recipe uses, by slug beside it", () => {
    const found = pointersIn("lab/recipes/chili", { title: "Chili" }, FOLDERS, {
      "recipe.cook": "Serve with @./rolls{2} and @./gone{} and @cheese{1%cup}.",
    });
    expect(found.map((p) => [p.form, p.file, p.written, p.to])).toEqual([
      ["cook", "recipe.cook", "./rolls", "lab/recipes/rolls"],
      ["cook", "recipe.cook", "./gone", undefined],
    ]);
  });

  test("a page that isn't a map names nothing; a cards item that is no address is skipped", () => {
    expect(pointersIn("", "words", FOLDERS)).toEqual([]);
    expect(pointersIn("", { body: [{ cards: ["words", { words: "more" }, 3] }] }, FOLDERS)).toEqual(
      [],
    );
  });
});

describe("pointedAt", { tags: ["smoke"] }, () => {
  test("names a folder by its address or its folder, a picture's number or a part after it", () => {
    expect(pointedAt("/lab/recipes/rolls#steps", FOLDERS)).toBe("lab/recipes/rolls");
    expect(pointedAt("/lab/recipes/rolls/3", FOLDERS)).toBe("lab/recipes/rolls");
    expect(pointedAt("/blog/a-post?x=1", FOLDERS)).toBe("blog/posts/2023-03-a-post");
    expect(pointedAt("/lab/recipes/roll", FOLDERS)).toBeUndefined();
  });
});

describe("moving and dropping", { tags: ["sanity"] }, () => {
  test("an address moves only when it names the folder, written the same way", () => {
    expect(movedAddress("/lab/recipes/rolls", "lab/recipes/rolls", "lab/recipes/buns")).toBe(
      "/lab/recipes/buns",
    );
    expect(movedAddress("/lab/recipes/rolls/2#a", "lab/recipes/rolls", "lab/recipes/buns")).toBe(
      "/lab/recipes/buns/2#a",
    );
    expect(
      movedAddress("/lab/recipes/rolls-sweet", "lab/recipes/rolls", "lab/recipes/buns"),
    ).toBeUndefined();
    expect(
      movedAddress("/blog/a-post/", "blog/posts/2023-03-a-post", "blog/posts/2023-03-b-post"),
    ).toBe("/blog/b-post/");
    expect(
      movedAddress(
        "/blog/posts/2023-03-a-post",
        "blog/posts/2023-03-a-post",
        "blog/posts/2023-03-b-post",
      ),
    ).toBe("/blog/posts/2023-03-b-post");
  });

  test("links move and drop by folder, leaving every other link as written", () => {
    const words =
      "[Rolls](/lab/recipes/rolls), [sweet](/lab/recipes/rolls-sweet) and [steps](/lab/recipes/rolls#steps).";
    expect(moveLinks(words, "lab/recipes/rolls", "lab/recipes/buns")).toBe(
      "[Rolls](/lab/recipes/buns), [sweet](/lab/recipes/rolls-sweet) and [steps](/lab/recipes/buns#steps).",
    );
    expect(dropLinks(words, "lab/recipes/rolls")).toBe(
      "Rolls, [sweet](/lab/recipes/rolls-sweet) and steps.",
    );
    expect(linksIn("[a \\] b](/x) and [c](https://e.com)")).toEqual(["/x"]);
  });

  test("a recipe used by another moves, or becomes a plain ingredient named as its title", () => {
    const steps = "Serve with @./rolls{2} and @./rolls-sweet{}.";
    expect(moveCook(steps, "rolls", "buns")).toBe("Serve with @./buns{2} and @./rolls-sweet{}.");
    expect(dropCook(steps, "rolls", "Dinner Rolls")).toBe(
      "Serve with @dinner rolls{2} and @./rolls-sweet{}.",
    );
  });
});
