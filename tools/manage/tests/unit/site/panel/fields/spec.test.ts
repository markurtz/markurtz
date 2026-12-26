// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A kind's facts form, made from the rules the site builds with, and its values checked as the
// site's build checks them.
import { plainly } from "../../../../../src/site/panel/fields/words.ts";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { type Kind, KINDS, kindNamed } from "@markurtz/content/kinds";
import { readSite } from "@markurtz/content/site";
import {
  checkFacts,
  specsOf,
  valueAt,
  withValue,
} from "../../../../../src/site/panel/fields/spec.ts";
import { keyName } from "../../../../../src/site/panel/fields/hints.ts";

const SITE = readSite(
  parse(
    readFileSync(
      new URL("../../../../../../../apps/web/src/content/site.yaml", import.meta.url),
      "utf8",
    ),
  ),
);

/** What a kind's date field says it takes. */
const date = (kind: string) => specsOf(kindNamed(kind), SITE).find((f) => f.id === "date")?.help;

/** The fields' ids and types. */
const shape = (kind: string) =>
  specsOf(kindNamed(kind), SITE).map((f) => `${f.id}:${f.type}${f.required ? "!" : ""}`);

/** The words a field offers for its choices. */
const words = (kind: string, id: string) =>
  (
    specsOf(kindNamed(kind), SITE).find((f) => f.id === id) as
      | { choices?: readonly { value: string; words: string }[] }
      | undefined
  )?.choices?.map((c) => c.words);

describe("a facts form", { tags: ["smoke"] }, () => {
  test("offers a list's values in words, a key no list or filter names written as one", () => {
    // A project's type takes the filter's words; a talk's org, with no role read here, its id.
    expect(words("project", "facts.type")).toContain("3D printing");
    expect(words("talk", "facts.org")).toEqual(expect.arrayContaining(["Red hat", "Personal"]));
    // A value that isn't a key stays as written.
    expect(words("software", "facts.lang")).toContain("C#");
  });

  test("is the kind's dates, priority and tags, then its own keys, each drawn as its rule says", () => {
    expect(shape("talk")).toEqual([
      "date:date!",
      "until:date",
      "priority:priority",
      "tags:tags!",
      "facts.venue:text!",
      "facts.yt:text",
      "facts.img:picture",
      "facts.event:link",
      "facts.eventKind:choice",
      "facts.org:label!",
    ]);
    const software = specsOf(kindNamed("software"), SITE);
    expect(software.find((f) => f.id === "facts.stars")).toMatchObject({
      type: "number",
      whole: true,
    });
    expect(software.find((f) => f.id === "facts.closed")?.type).toBe("switch");
    expect(software.find((f) => f.id === "facts.kind")).toMatchObject({
      type: "label",
      labels: "software.kind",
      choices: [
        { value: "library", words: "Libraries" },
        { value: "tool", words: "Tools" },
        { value: "app", words: "Apps" },
        { value: "models", words: "Models" },
      ],
    });
    expect(shape("experience")).toEqual(
      expect.arrayContaining(["facts.built:pages", "facts.titles:titles!"]),
    );
    // Fields that point at something: pages of the kinds the site lists there, and Toolkit's names.
    expect(
      specsOf(kindNamed("experience"), SITE).find((f) => f.id === "facts.built"),
    ).toMatchObject({ kinds: ["software", "research", "talk", "project"] });
    expect(specsOf(kindNamed("project"), SITE).find((f) => f.id === "facts.gear")).toMatchObject({
      type: "names",
      names: "toolkit",
    });
    expect(shape("recipe")).toContain("facts.gear:names");
    expect(shape("research")).toContain("facts.links:links");
    expect(shape("colophon")).toContain("facts.faces:rows!");
  });

  test("says what a date takes as the kind's rule does", () => {
    expect(date("project")).toBe(
      "A day, such as 2024-06-12, or a month or a year until the day is known",
    );
    expect(date("talk")).toBe(date("project"));
  });

  test("holds a group's own fields, named by the hints every kind shares", () => {
    const build = specsOf(kindNamed("project"), SITE).find((f) => f.id === "facts.build");
    expect(build?.type).toBe("group");
    expect(build?.fields?.find((f) => f.id === "facts.build.link")?.fields).toMatchObject([
      { label: "Link words", type: "text", required: true },
      { label: "Web address", type: "link", required: true },
    ]);
  });

  test("has no Until on a post, whose rule takes one day only", () => {
    expect(shape("talk")).toContain("until:date");
    for (const kind of ["post", "external"]) {
      const ids = specsOf(kindNamed(kind), SITE).map((f) => f.id);
      expect(ids).toContain("date");
      expect(ids).not.toContain("until");
    }
  });

  test("reads a rule's notes without writing on the rule", () => {
    const inner = z.string().meta({ "x-takes": "a word" });
    const noted = inner.optional().meta({ "x-labels": "albums.tag" });
    const odd = {
      ...kindNamed("talk"),
      name: "odd",
      facts: () => ({ word: noted }),
    } satisfies Kind;
    expect(specsOf(odd, SITE).find((f) => f.id === "facts.word")).toMatchObject({
      type: "label",
      help: "A word",
    });
    // The inner rule's own notes are as they were: the outer one's weren't copied onto them.
    expect(inner.meta()).toEqual({ "x-takes": "a word" });
  });

  test("picks pages where the rule says its items are pages, whatever its help reads", () => {
    const odd = {
      ...kindNamed("talk"),
      name: "odd",
      facts: () => ({
        // Marked as pages, with help that doesn't say so.
        near: z.array(z.string().meta({ "x-takes": "where it leads", "x-pages": true })).optional(),
        // Help that happens to say so, on a plain list of words.
        notes: z.array(z.string().meta({ "x-takes": "a note on a page's address" })).optional(),
      }),
    } satisfies Kind;
    const types = Object.fromEntries(specsOf(odd, SITE).map((f) => [f.id, f.type]));
    expect(types["facts.near"]).toBe("pages");
    expect(types["facts.notes"]).toBe("list");
    // The site's own: a role's built, by the mark on its rule.
    expect(shape("experience")).toContain("facts.built:pages");
  });

  test("marks the one fact whose words may be a file's number", () => {
    const design = specsOf(kindNamed("project"), SITE).find((f) => f.id === "facts.design");
    const marked = design?.fields?.filter((f) => f.fileOr).map((f) => f.id);
    expect(marked).toEqual(["facts.design.plans"]);
  });

  test("leaves out the keys other screens hold, and can hold only some keys", () => {
    for (const kind of KINDS)
      for (const f of specsOf(kind, SITE))
        expect(["title", "summary", "pin", "order", "facts.steps"]).not.toContain(f.id);
    expect(specsOf(kindNamed("talk"), SITE, ["venue", "date"]).map((f) => f.id)).toEqual([
      "date",
      "facts.venue",
    ]);
  });

  test("draws any rule the site may add, and leaves out one it can't hold", () => {
    const odd = {
      ...kindNamed("talk"),
      name: "odd",
      facts: () => ({
        size: z.enum(["s", "m"]).nullable(),
        half: z.number().default(1),
        never: z.literal(false).optional(),
        piped: z
          .string()
          .transform((s) => s.length)
          .pipe(z.number()),
        objects: z.array(z.object({ a: z.string() })).optional(),
        mixed: z.union([z.string(), z.number()]).optional(),
      }),
    } satisfies Kind;
    expect(specsOf(odd, SITE).map((f) => `${f.id}:${f.type}${f.required ? "!" : ""}`)).toEqual([
      "date:date!",
      "until:date",
      "priority:priority",
      "tags:list",
      "facts.size:choice",
      "facts.half:number",
      "facts.piped:number!",
    ]);
    const plain = { ...kindNamed("about"), facts: () => ({ tags: z.array(z.string()) }) };
    expect(specsOf(plain, SITE).map((f) => f.id)).toEqual(["tags"]);
  });

  test("takes the priorities a kind allows, and says what each does", () => {
    const priority = (kind: string) =>
      specsOf(kindNamed(kind), SITE).find((f) => f.id === "priority");
    expect(priority("album")?.choices?.map((c) => c.value)).toEqual(["1", "2", "3"]);
    // Software narrows it to 1 or 2, and its hover says only those.
    expect(priority("software")?.choices?.map((c) => c.value)).toEqual(["1", "2"]);
    expect(priority("software")?.help).toBe(
      "Its card's size in its list: 1 a third of a row, 2 two thirds. Higher comes first on Home.",
    );
    expect(priority("album")?.help).toContain("3 the whole row");
    // A page with no date of its own (Home) has none.
    expect(specsOf(kindNamed("about"), SITE).some((f) => f.id === "priority")).toBe(false);
  });

  test("says a rule's message in the site's words, never in zod's own", () => {
    expect(plainly("Invalid input: expected number, received string")).toBe("a number");
    expect(plainly("Invalid input: expected string, received number")).toBe("words");
    expect(plainly("Too small: expected number to be >=0")).toBe("0 or more");
    expect(plainly("Too small: expected number to be >0")).toBe("more than 0");
    expect(plainly("Too big: expected number to be <=5")).toBe("5 or less");
    expect(plainly("Too big: expected number to be <5")).toBe("less than 5");
    expect(plainly("Too small: expected string to have >=1 characters")).toBe("words");
    expect(plainly("Too big: expected string to have <=80 characters")).toBe(
      "80 characters at most",
    );
    expect(plainly("Too small: expected array to have >=1 items")).toBe("at least 1");
    expect(plainly('Invalid option: expected one of "a"|"b"')).toBe("one of a, b");
    expect(plainly("Invalid input: expected boolean, received string")).toBe("on or off");
    expect(plainly("Invalid input: expected array, received string")).toBe("one or more");
    expect(plainly("Invalid input")).toBe("a value the site takes");
    expect(plainly("until is before date")).toBe("a day on or after the date");
    // The site's own words stay as they are.
    expect(plainly("a day the calendar has, such as 2024-02-29")).toBe(
      "a day the calendar has, such as 2024-02-29",
    );
  });

  test("names a key with no hint from the key itself", () => {
    expect(keyName("build.eventKind")).toBe("Event kind");
    expect(keyName("venue")).toBe("Venue");
  });
});

describe("facts checked as the site checks them", { tags: ["smoke"] }, () => {
  const TALK = {
    title: "T",
    date: 2019,
    tags: ["talk"],
    facts: { venue: "V", org: "personal" },
  };

  test("pass when the site would build them", () => {
    expect(checkFacts(kindNamed("talk"), SITE, TALK)).toEqual(new Map());
  });

  test("give the site's message by the field that holds it, the first for each", () => {
    const found = checkFacts(kindNamed("talk"), SITE, {
      ...TALK,
      date: "20x9",
      nope: 1,
      facts: { venue: "V", org: "personal", eventKind: "zzz" },
    });
    expect([...found.keys()]).toEqual(["nope", "date", "facts.eventKind"]);
    expect(found.get("date")).toBe(
      "a day, such as 2024-06-12, or a month or a year until the day is known",
    );
  });

  test("give a group's problem under the group and under its own field that broke the rule", () => {
    const project = {
      title: "P",
      summary: "A bench.",
      date: 2020,
      facts: { type: "wood", build: { link: { text: "Plans", url: "nope" } } },
    };
    const found = checkFacts(kindNamed("project"), SITE, project);
    // The group says its first problem; the field that holds another says its own.
    expect(found.get("facts.build")).toBeTruthy();
    expect(found.get("facts.build.link")).toBeTruthy();
    expect(found.get("facts.build.link.url")).toBe("Invalid URL");
  });

  test("put a problem across the kind's keys under no field", () => {
    const software = {
      title: "S",
      summary: "A tool.",
      date: 2020,
      facts: { kind: "tool", role: "Creator", lang: "Rust", status: "Active", org: "personal" },
    };
    const found = checkFacts(kindNamed("software"), SITE, software);
    expect(found.get("")).toBeTruthy();
  });
});

describe("a value in a page document", { tags: ["smoke"] }, () => {
  test("is read by its path", () => {
    expect(valueAt({ facts: { venue: "V" } }, ["facts", "venue"])).toBe("V");
    expect(valueAt({ facts: "x" }, ["facts", "venue"])).toBeUndefined();
  });

  test("is set at its path, and taken out with any group left empty", () => {
    expect(withValue({ title: "T" }, ["facts", "venue"], "V")).toEqual({
      title: "T",
      facts: { venue: "V" },
    });
    expect(withValue({ facts: { venue: "V" } }, ["facts", "venue"], "")).toEqual({});
    expect(withValue({ facts: { a: 1, b: [1] } }, ["facts", "b"], [])).toEqual({ facts: { a: 1 } });
    expect(withValue({ tags: ["a"] }, ["tags"], undefined)).toEqual({});
    expect(withValue({ facts: [1] }, ["facts", "a"], 1)).toEqual({ facts: { a: 1 } });
    expect(withValue({ a: 1 }, [], 2)).toEqual({ a: 1 });
  });
});
