// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tags as typed on the command line and in the sheet.
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../src/meta/facts.ts";
import { addTags, parseTags } from "../../../src/meta/tags.ts";

describe("tags", { tags: ["sanity"] }, () => {
  test("groups, plain keywords and ; lists", () => {
    expect(parseTags(["Subject|Penguin; theme|ice", "sunset", " "])).toEqual([
      { group: "subject", name: "Penguin" },
      { group: "theme", name: "ice" },
      { group: "keywords", name: "sunset" },
    ]);
    expect(parseTags(["subject|Birds|Penguin"])).toEqual([{ group: "subject", name: "Penguin" }]);
    expect(() => parseTags(["places|Ushuaia"])).toThrow(/not a tag/);
    expect(() => parseTags(["subject|"])).toThrow(/not a tag/);
  });

  test("adds tags once, whatever their case", () => {
    const facts = { ...noFacts(), subject: ["Penguin"] };
    const out = addTags(facts, parseTags(["subject|penguin;subject|Seal;people|Mark;dusk"]));
    expect(out.subject).toEqual(["Penguin", "Seal"]);
    expect(out.people).toEqual(["Mark"]);
    expect(out.keywords).toEqual(["dusk"]);
    expect(facts.subject).toEqual(["Penguin"]);
  });
});
