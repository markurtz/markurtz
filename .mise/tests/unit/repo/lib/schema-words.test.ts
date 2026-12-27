// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The content guide's field tables: what a key takes, in words, from its JSON Schema.
import { describe, expect, test } from "vitest";
import { fieldRows } from "../../../../tasks/repo/lib/schema-words";

describe("what a field takes, in words", { tags: ["sanity"] }, () => {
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
    expect(fieldRows({ properties: { it: node } }, () => "")).toEqual([
      `| \`it\` | no | ${want.replaceAll("|", "\\|")} |  |`,
    ]);
  });
});

/** What two of the fields mean. */
const meaning = (field: string): string =>
  ({ name: "Its name.", order: "Where it sits." })[field] ?? "";

describe("fieldRows", { tags: ["sanity"] }, () => {
  test("one row per field: required, its kind, and its meaning", () => {
    const node = {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" }, order: { type: "integer" }, odd: {} },
    };
    expect(fieldRows(node, meaning)).toEqual([
      "| `name` | yes | text | Its name. |",
      "| `order` | no | a whole number | Where it sits. |",
      "| `odd` | no | any value |  |",
    ]);
  });

  test("a field that must be left out has no row", () => {
    expect(fieldRows({ properties: { a: { type: "string" }, b: { not: {} } } }, () => "")).toEqual([
      "| `a` | no | text |  |",
    ]);
  });

  test("an object with no fields has no rows, and pipes in a cell are escaped", () => {
    expect(fieldRows({}, () => "")).toEqual([]);
    expect(fieldRows({ properties: { a: { const: "x|y" } } }, () => "")).toEqual([
      "| `a` | no | `x\\|y` |  |",
    ]);
  });
});
