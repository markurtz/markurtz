// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tags as typed on the command line and in the sheet.
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../src/meta/facts.ts";
import { addTags, parseTags } from "../../../src/meta/tags.ts";

describe("tags", { tags: ["sanity"] }, () => {
  test("groups, plain keywords and ; lists", () => {
    expect(parseTags(["What|Penguin; scene|ice", "sunset", " "])).toEqual([
      { group: "what", name: "Penguin" },
      { group: "scene", name: "ice" },
      { group: "keywords", name: "sunset" },
    ]);
    expect(parseTags(["what|Birds|Penguin"])).toEqual([{ group: "what", name: "Birds|Penguin" }]);
    expect(() => parseTags(["places|Ushuaia"])).toThrow(/not a tag/);
    expect(() => parseTags(["what|"])).toThrow(/not a tag/);
  });

  test("adds tags once, whatever their case", () => {
    const facts = { ...noFacts(), what: ["Penguin"] };
    const out = addTags(facts, parseTags(["what|penguin;what|Seal;who|Mark;dusk"]));
    expect(out.what).toEqual(["Penguin", "Seal"]);
    expect(out.who).toEqual(["Mark"]);
    expect(out.keywords).toEqual(["dusk"]);
    expect(facts.what).toEqual(["Penguin"]);
  });
});
