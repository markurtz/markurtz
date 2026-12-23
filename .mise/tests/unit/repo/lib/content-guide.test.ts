// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// src/content/README.md is written from the kind registry and site.yaml: every kind's
// folder, the page document's keys, the body rows, every kind's facts with their kind in words and
// what they mean from the registry's comments, and the settings.
import { describe, expect, test } from "vitest";
import {
  contentGuide,
  fieldDocs,
  fieldRows,
  KIND_WORDS,
  KINDS_FILE,
  kindDocs,
  kindOf,
  repoGuide,
  ROWS,
  SHARED,
} from "../../../../tasks/repo/lib/content-guide";
import { readSiteFile } from "../../../../../apps/web/src/lib/content/short";
import { KINDS } from "../../../../../packages/content/src/kinds";
import {
  PAGE_KEYS,
  ROW_WORDS,
  SHARED_KEYS,
  TOP_WORDS,
} from "../../../../../packages/content/src/short";
import { repoFile } from "@markurtz/testing/fs";

/** The site's settings, read from the root. */
const SITE = readSiteFile("apps/web/src/content");

const SOURCE = `
/** The thing. Its second sentence. */
const thing = z.strictObject({
  /** Its name. */
  name: text,
  /** Its size.
   * Over two lines. */
  size: z.number(),
  plain: text,
  /** Its odd name. */
  "odd name": text,
});
const other = z.strictObject({
  /** Another name. */
  name: text,
});
`;

const REGISTRY = `
const own = (name, folder, facts) => kind({ name, folder, facts });
export const KINDS = [
  own("toolkit", "toolkit", () => ({
    /** When it was checked. */
    updated: text,
  })),
  kind({
    name: "talk",
    facts: () => ({
      /** Where it was given. */
      venue: text,
      plain: text,
      /** Its first run. */
      "first ran": text,
    }),
  }),
  kind({ name: other, facts: () => ({ /** Lost. */ lost: text }) }),
  kind(made()),
  other({ /** Nobody's. */ stray: text }),
];
`;

describe("the guide's words on the shared keys", { tags: ["sanity"] }, () => {
  test("top names the words page.yaml takes for it, and no other", () => {
    const named = [...(SHARED["top"] ?? "").matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
    expect(named.toSorted()).toEqual([...TOP_WORDS].toSorted());
  });
});

describe("fieldDocs", { tags: ["sanity"] }, () => {
  const docs = fieldDocs(SOURCE);

  test("keys each field's whole comment, on one line, by the variable it sits in", () => {
    expect(docs.byVariable.get("thing.name")).toBe("Its name.");
    expect(docs.byVariable.get("thing.size")).toBe("Its size. Over two lines.");
    expect(docs.byVariable.get("thing.odd name")).toBe("Its odd name.");
    expect(docs.byVariable.get("other.name")).toBe("Another name.");
    expect(docs.byVariable.has("thing.plain")).toBe(false);
  });

  test("keeps the first sentence of each variable's own comment", () => {
    expect(docs.variables.get("thing")).toBe("The thing.");
    expect(docs.variables.has("other")).toBe(false);
  });
});

describe("kindDocs", { tags: ["sanity"] }, () => {
  const docs = kindDocs(REGISTRY);

  test("keys each key's comment by the kind it's defined in, by kind() or own()", () => {
    expect([...docs.byVariable]).toEqual([
      ["toolkit.updated", "When it was checked."],
      ["talk.venue", "Where it was given."],
      ["talk.first ran", "Its first run."],
    ]);
  });

  test("finds the comments of the real registry", () => {
    const real = kindDocs(repoFile(KINDS_FILE)).byVariable;
    expect(real.get("software.repo")).toContain("owner/name");
    expect(real.get("accessibility.issue")).toBe("The report button's words.");
  });
});

describe("kindOf", { tags: ["sanity"] }, () => {
  test.each([
    [{ type: "string", "x-labels": "org" }, "one of the org labels"],
    [{ type: "string", pattern: "^\\d{4}$", "x-takes": "a year" }, "a year"],
    [
      { anyOf: [{ const: "soon" }, { type: "string", format: "uri" }] },
      "`soon` or an https address",
    ],
    [{ anyOf: [{ type: "string" }, { type: "string" }] }, "text"],
    [{ enum: ["f", "s"] }, "`f`, `s`"],
    [{ type: "array", items: { type: "integer" } }, "a list of a whole number"],
    [{ type: "array" }, "a list of values"],
    [{ type: "object", properties: { a: {}, b: {} } }, "fields: `a`, `b`"],
    [{ type: "object" }, "named values"],
    [{ type: "string", pattern: "^\\d+$" }, "text matching `^\\d+$`"],
    [{ type: "number" }, "a number"],
    [{ type: "boolean" }, "`true` or `false`"],
    [{ type: "null" }, "nothing (`null`)"],
    [{ anyOf: [{ type: "string" }, { type: "null" }] }, "text or nothing (`null`)"],
    [{}, "any value"],
    [{ oneOf: [{ type: "string" }, { type: "number" }] }, "text or a number"],
    [
      {
        oneOf: [
          { type: "object", properties: { type: { const: "text" } } },
          { type: "object", properties: { type: { const: "place" } } },
        ],
      },
      "fields by `type`: `text`, `place`",
    ],
  ])("%j is %j", (node, want) => {
    expect(kindOf(node)).toBe(want);
  });
});

describe("fieldRows", { tags: ["sanity"] }, () => {
  const docs = fieldDocs(SOURCE);

  test("one row per field: required, its kind, and its comment, else the shared meaning", () => {
    const node = {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" }, order: { type: "integer" }, odd: {} },
    };
    expect(fieldRows(node, docs, ["nothing", "thing"])).toEqual([
      "| `name` | yes | text | Its name. |",
      `| \`order\` | no | a whole number | ${SHARED["order"]} |`,
      "| `odd` | no | any value |  |",
    ]);
  });

  test("a field that must be left out has no row", () => {
    expect(fieldRows({ properties: { a: { type: "string" }, b: { not: {} } } }, docs, [])).toEqual([
      "| `a` | no | text |  |",
    ]);
  });

  test("an object with no fields has no rows, and pipes in a cell are escaped", () => {
    expect(fieldRows({}, docs, [])).toEqual([]);
    expect(fieldRows({ properties: { a: { const: "x|y" } } }, docs, [])).toEqual([
      "| `a` | no | `x\\|y` |  |",
    ]);
  });
});

describe("fieldRows", { tags: ["sanity"] }, () => {
  const docs = fieldDocs(SOURCE);

  test("one row per field: required, its kind, and its comment, else the shared meaning", () => {
    const node = {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" }, order: { type: "integer" }, odd: {} },
    };
    expect(fieldRows(node, docs, ["nothing", "thing"])).toEqual([
      "| `name` | yes | text | Its name. |",
      `| \`order\` | no | a whole number | ${SHARED["order"]} |`,
      "| `odd` | no | any value |  |",
    ]);
  });

  test("a field that must be left out has no row", () => {
    expect(fieldRows({ properties: { a: { type: "string" }, b: { not: {} } } }, docs, [])).toEqual([
      "| `a` | no | text |  |",
    ]);
  });

  test("an object with no fields has no rows, and pipes in a cell are escaped", () => {
    expect(fieldRows({}, docs, [])).toEqual([]);
    expect(fieldRows({ properties: { a: { const: "x|y" } } }, docs, [])).toEqual([
      "| `a` | no | `x\\|y` |  |",
    ]);
  });
});

describe("contentGuide", { tags: ["sanity"] }, () => {
  const guide = repoGuide(SITE);

  test("is the checked-in apps/web/src/content/README.md", () => {
    expect(guide).toBe(repoFile("apps/web/src/content/README.md"));
  });

  test("has a folder row for Home and every kind of entry, and names every page of its own", () => {
    const folders = KINDS.filter((k) => k.folder.endsWith("<slug>") || k.name === "home");
    for (const k of folders) expect(guide).toContain(cellOf(KIND_WORDS[k.name] ?? "missing"));
    for (const k of KINDS.filter((kind) => !folders.includes(kind)))
      expect(guide).toContain(`\`${k.folder}\``);
    expect(guide).toContain("| `src/content/page.yaml` | `/` | `media.yaml` |");
    expect(guide).toContain(
      "| `src/content/blog/posts/<yyyy-mm>-<slug>/page.yaml` | `/blog/<slug>` | `media.yaml` |",
    );
    expect(guide).toContain(
      "| `src/content/lab/recipes/<slug>/page.yaml` | `/lab/recipes/<slug>` | `recipe.cook`, `media.yaml` |",
    );
    expect(guide).toContain(
      "| `src/content/professional/software/<slug>/page.yaml` | its card, which opens as details | nothing else |",
    );
  });

  test("explains every key of a page document and every body row", () => {
    for (const key of [...SHARED_KEYS, ...PAGE_KEYS]) {
      expect(SHARED[key]).toBeTruthy();
      expect(guide).toContain(`| \`${key}\` | ${cellOf(SHARED[key] as string)} |`);
    }
    for (const word of ROW_WORDS) expect(guide).toContain(`| \`${word}\` |`);
    expect(Object.keys(ROWS)).toEqual([...ROW_WORDS]);
    expect(guide).toContain("| `cards` | `more`, `filters`, `where`, `limit` |");
  });

  test("gives every key of every kind a meaning, and says what each takes in words", () => {
    const facts = guide.slice(guide.indexOf("## Facts by kind"), guide.indexOf("## Settings"));
    for (const k of KINDS.filter((kind) => kind.folder.endsWith("<slug>")))
      expect(facts).toContain(`\n### ${k.name}\n`);
    for (const row of facts.split("\n").filter((line) => /^\| `[^`]+` \| (?:yes|no) \|/.test(line)))
      expect(row).not.toMatch(/\|\s*\|$/);
    expect(facts).not.toContain("any value");
    expect(facts).toContain("| `date` | yes | a year, such as 2024 |");
    expect(facts).toContain("| `repo` | no | a GitHub repository, such as vllm-project/guidellm |");
    expect(facts).toContain("a list of a page's address, such as /professional/software/guidellm");
    expect(facts).toContain("| `kind` | yes | one of the software.kind labels |");
    const post = facts.slice(facts.indexOf("### post"), facts.indexOf("### external"));
    expect(post).not.toContain("| `until` |");
  });

  test("lists every label list, with empty lists marked, and every filter group", () => {
    expect(guide).toContain("| `software.kind` | library, tool, app, models |");
    expect(guide).toContain("| `recipes.group` | chicken (Chicken),");
    expect(guide).toContain("| `media.who` | none yet |");
    expect(guide).toContain("| `software` | `role` | Built at | from the entries |");
    expect(guide).toContain("| `album` | `region` | Region | Polar, Europe,");
    expect(guide).toContain("must update the filter values that use it");
  });

  test("explains both held marks and where the site's own pictures are", () => {
    expect(guide).toContain("| `⟦text⟧` |");
    expect(guide).toContain("| `[confirm what]` |");
    expect(guide).toContain("The site's own pictures, such as the portrait, are Home's");
    expect(guide).not.toContain("photos.yaml");
  });

  test("works from sources with no comments at all", () => {
    const bare = contentGuide("", SITE);
    expect(bare).toContain(`| \`order\` | yes | a whole number | ${SHARED["order"]} |`);
    expect(bare).toContain("| `updated` | yes | text |  |");
  });

  test("walks through the common changes, in the files they're made in", () => {
    for (const heading of [
      "## Walkthroughs",
      "### Write a hosted post",
      "### Add a Lab project",
      "### Add a recipe",
      "### Add a guide to a project",
      "### Lay out a page",
      "### Refresh the saved numbers",
    ])
      expect(guide).toContain(`\n${heading}\n`);
    for (const words of [
      "src/content/blog/posts/_example/",
      "src/content/lab/projects/<slug>/page.yaml",
      "`## The plans`",
      "src/content/lab/recipes/<slug>/",
      "packages/content/README.md",
      "`recipes.group`",
      "src/site.config.ts",
      "src/content/professional/research/",
    ])
      expect(guide).toContain(words);
    for (const gone of ["body.md", "labels.yaml", "toolkit.yaml", "pages/en", "workshop"])
      expect(guide.toLowerCase()).not.toContain(gone);
  });
});

/** Text as a table cell writes it. */
const cellOf = (text: string): string => text.replace(/\|/g, "\\|");
