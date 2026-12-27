// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page document's keys as rows of the content guide's tables: each key's name, whether it is
 * required, what it takes in words, read from its JSON Schema, and what it means.
 *
 * @module
 */

import { escaped } from "./readmes.ts";

/** A JSON Schema node, as much of it as the guide reads. */
export interface Node {
  readonly type?: string | readonly string[];
  readonly items?: Node;
  readonly properties?: Readonly<Record<string, Node>>;
  readonly required?: readonly string[];
  readonly anyOf?: readonly Node[];
  readonly oneOf?: readonly Node[];
  /** A field the schema refuses whatever its value (z.undefined): the guide leaves it out. */
  readonly not?: Node;
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly format?: string;
  readonly pattern?: string;
  readonly additionalProperties?: Node | boolean;
  readonly "x-labels"?: string;
  /** What the value is, in words, where its pattern would only puzzle a reader. */
  readonly "x-takes"?: string;
}

/** A cell's text, with pipes escaped. */
export const cell = (text: string): string => escaped(text).replace(/\n/g, " ");

/** What kind of value a field takes, in words. */
const kindOf = (node: Node): string => {
  if (node["x-labels"]) return `one of the ${node["x-labels"]} labels`;
  if (node["x-takes"]) return node["x-takes"];
  const options = node.anyOf ?? node.oneOf;
  // Objects told apart by their `type`, such as a page's blocks, are named by it.
  const types = options?.map((o) => o.properties?.["type"]?.const);
  if (types?.length && types.every((t) => typeof t === "string"))
    return `fields by \`type\`: ${types.map((t) => `\`${String(t)}\``).join(", ")}`;
  if (options) return [...new Set(options.map(kindOf))].join(" or ");
  if (node.const !== undefined) return `\`${String(node.const)}\``;
  if (node.enum) return node.enum.map((v) => `\`${String(v)}\``).join(", ");
  if (node.type === "array") return `a list of ${node.items ? kindOf(node.items) : "values"}`;
  if (node.type === "object") {
    const fields = Object.keys(node.properties ?? {});
    return fields.length ? `fields: ${fields.map((f) => `\`${f}\``).join(", ")}` : "named values";
  }
  if (node.format === "uri") return "an https address";
  if (node.pattern) return `text matching \`${node.pattern}\``;
  if (node.type === "integer") return "a whole number";
  if (node.type === "number") return "a number";
  if (node.type === "boolean") return "`true` or `false`";
  if (node.type === "string") return "text";
  if (node.type === "null") return "nothing (`null`)";
  return "any value";
};

/**
 * The fields of an object node, as table rows; one that must be left out has none.
 *
 * @param node The object's JSON Schema.
 * @param meaning What a field means, by its name.
 */
export const fieldRows = (node: Node, meaning: (field: string) => string): string[] => {
  const required = new Set(node.required ?? []);
  return Object.entries(node.properties ?? {}).flatMap(([field, value]) =>
    value.not
      ? []
      : [
          `| \`${field}\` | ${required.has(field) ? "yes" : "no"} | ${cell(kindOf(value))} | ${cell(meaning(field))} |`,
        ],
  );
};
