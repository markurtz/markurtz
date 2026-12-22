// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// src/content/README.md is written from the schema and labels.yaml: every
// field of every record, its kind in words, and what it means from the schema's comments.
import { describe, expect, test } from "vitest";
import {
  collectionVariables,
  contentGuide,
  FOLDERS,
  FORMS,
  fieldDocs,
  fieldRows,
  kindOf,
  repoGuide,
  SCHEMA_FILE,
  SHARED,
} from "../../../../tasks/repo/lib/content-guide";
import { readLabels } from "../../../../../apps/web/src/lib/content/files";
import { RECORDS } from "../../../../../apps/web/src/lib/content/schema";
import { repoFile } from "@markurtz/testing/fs";

/** The site's content, read from the root. */
const SITE_CONTENT = "apps/web/src/content";

const SOURCE = `
/** The thing. Its second sentence. */
const thing = z.strictObject({
  /** Its name. */
  name: text,
  /** Its size.
   * Over two lines. */
  size: z.number(),
  plain: text,
});
const other = z.strictObject({
  /** Another name. */
  name: text,
});
export const schemasFor = (labels: Labels) => {
  const a = z.object({});
  return { things: thing, other, ignored: make() };
};
`;

describe("fieldDocs", { tags: ["sanity"] }, () => {
  const docs = fieldDocs(SOURCE);

  test("keys each field's whole comment, on one line, by the variable it sits in", () => {
    expect(docs.byVariable.get("thing.name")).toBe("Its name.");
    expect(docs.byVariable.get("thing.size")).toBe("Its size. Over two lines.");
    expect(docs.byVariable.get("other.name")).toBe("Another name.");
    expect(docs.byVariable.has("thing.plain")).toBe(false);
  });

  test("keeps the first sentence of each variable's own comment", () => {
    expect(docs.variables.get("thing")).toBe("The thing.");
    expect(docs.variables.has("other")).toBe(false);
  });
});

describe("collectionVariables", { tags: ["sanity"] }, () => {
  test("maps each collection to the variable schemasFor returns for it", () => {
    expect([...collectionVariables(SOURCE)]).toEqual([
      ["things", "thing"],
      ["other", "other"],
    ]);
  });

  test("finds every record collection in the real schema", () => {
    const found = collectionVariables(repoFile(SCHEMA_FILE));
    for (const name of RECORDS) expect(found.has(name)).toBe(true);
    expect(found.get("roles")).toBe("role");
  });
});

describe("kindOf", { tags: ["sanity"] }, () => {
  test.each([
    [{ type: "string", "x-labels": "org" }, "one of the org labels"],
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

/** The guide's rows for the record folders. */
const folderRows = (text: string): string[] =>
  text
    .split("\n")
    .filter((line) => /^\| `src\/content\/(?:[a-z]+\/|[a-z/]+\/<slug>\/page\.yaml)` \|/.test(line));

describe("contentGuide", { tags: ["sanity"] }, () => {
  const guide = repoGuide(readLabels(SITE_CONTENT));

  test("is the checked-in apps/web/src/content/README.md", () => {
    expect(guide).toBe(repoFile("apps/web/src/content/README.md"));
  });

  test("has a table for every record collection, the single files and the page files", () => {
    for (const name of RECORDS) expect(guide).toContain(`\n### ${name}\n`);
    for (const heading of [
      "### Hosted posts",
      "### photos.yaml",
      "Each of `images`:",
      "### Page files",
    ])
      expect(guide).toContain(heading);
  });

  test("lists every checked label list, with empty lists marked", () => {
    expect(guide).toContain("| `software.kind` | library, tool, app, models |");
    expect(guide).toContain("| `media.who` | none yet |");
  });

  test("explains both held marks", () => {
    expect(guide).toContain("| `⟦text⟧` |");
    expect(guide).toContain("| `[confirm what]` |");
  });

  test("works from any schema source, with no comments at all", () => {
    expect(contentGuide("", readLabels(SITE_CONTENT))).toContain(
      "| `order` | yes | a whole number |",
    );
  });

  test("describes every record folder, from the schema's comment or its own words", () => {
    for (const text of [guide, contentGuide("", readLabels(SITE_CONTENT))]) {
      expect(folderRows(text)).toHaveLength(RECORDS.length);
      for (const row of folderRows(text)) expect(row).not.toMatch(/(record|below)\. +\|$/);
    }
    for (const name of RECORDS) expect(FOLDERS[name]).toBeTruthy();
  });

  test("says a project and an album are a folder each, and a recipe a page and a Cooklang file", () => {
    expect(FORMS.projects).toBe(
      "One folder per project: its page document, its write-up in `intro`.",
    );
    const projects = folderRows(guide).find((row) =>
      row.startsWith("| `src/content/lab/projects/<slug>/page.yaml` |"),
    );
    expect(projects).toContain(
      "| One folder per project: its page document, its write-up in `intro`. ",
    );
    expect(projects).not.toContain("One YAML file per record");
    expect(
      folderRows(guide).some((row) =>
        row.startsWith("| `src/content/studio/albums/<slug>/page.yaml` |"),
      ),
    ).toBe(true);
    expect(guide).toContain("| `src/content/lab/recipes/<slug>/` | A recipe:");
    expect(guide).toContain("| `src/content/<page path>/media.yaml` |");
    expect(guide).not.toMatch(/workshop/i);
  });

  test("walks through a hosted post, a Lab project, a recipe and refreshing the saved numbers", () => {
    for (const heading of [
      "## Walkthroughs",
      "### Write a hosted post",
      "### Add a Lab project",
      "### Add a recipe",
      "### Lay out a page",
      "### Refresh the saved numbers",
    ])
      expect(guide).toContain(`\n${heading}\n`);
    expect(guide).toContain("src/content/blog/posts/_example/");
    expect(guide).toContain("src/content/lab/projects/<slug>/page.yaml");
    expect(guide).toContain("`## The plans`");
    expect(guide).toContain("/lab/projects/<slug>/");
    expect(guide).toContain("src/content/lab/recipes/<slug>/");
    expect(guide).toContain("packages/page-format/README.md");
    expect(guide).toContain("`recipes.group`");
    expect(guide).toContain("/lab/recipes/<slug>/");
    expect(guide).toContain("src/site.config.ts");
  });

  test("names no field a record refuses, and no field as taking any value", () => {
    expect(guide).not.toContain("`tools`, `dims`");
    expect(guide).not.toContain("any value");
    const hosted = guide.slice(guide.indexOf("### Hosted posts"), guide.indexOf("## Single files"));
    expect(hosted).not.toContain("| `until` |");
  });
});
