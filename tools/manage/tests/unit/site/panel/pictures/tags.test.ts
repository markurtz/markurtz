// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The tag picker's own rules: which tags are in use and how they are found, how a typed tag is
// read, which were used last, and how a tag reads where it can't change.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  KeywordChip,
  matchTags,
  optionsOf,
  parseTag,
  pathWords,
  readRecent,
  TagChip,
  TagPicker,
  TagsProvider,
  withRecent,
} from "../../../../../src/site/panel/pictures/Tags.tsx";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const picture = (id: string, facts: Record<string, readonly string[]>): Picture =>
  ({
    id,
    where: "local",
    facts: { who: [], what: [], scene: [], keywords: [], ...facts },
  }) as unknown as Picture;

const SET = [
  picture("a", { what: ["Animals|Penguin"], scene: ["Penguin colony"] }),
  picture("b", { what: ["Animals|Penguin", "Animals|Seal"], who: ["Ana"] }),
  picture("c", { what: ["Animals|Penguin chick"] }),
];

describe("the tags in use", { tags: ["smoke"] }, () => {
  test("are counted over the pictures, the most used first, then by name", () => {
    expect(optionsOf(SET).map((o) => `${o.group}|${o.tag} ${o.count}`)).toEqual([
      "what|Animals|Penguin 2",
      "scene|Penguin colony 1",
      "what|Animals|Penguin chick 1",
      "what|Animals|Seal 1",
      "who|Ana 1",
    ]);
    expect(pathWords("what|Animals|Penguin")).toBe("What › Animals › Penguin");
  });

  test("are found by the start of their last name first, then by any part, in a root or any", () => {
    const all = optionsOf(SET);
    const found = (typed: string, root: "any" | "who" | "what" | "scene", limit?: number) =>
      matchTags(all, typed, root, limit).map((o) => o.tag);
    expect(found("pen", "any")).toEqual([
      "Animals|Penguin",
      "Penguin colony",
      "Animals|Penguin chick",
    ]);
    // A level above matches too, after the names that start with it.
    expect(found("ani", "what")).toEqual([
      "Animals|Penguin",
      "Animals|Penguin chick",
      "Animals|Seal",
    ]);
    expect(found("pen", "scene")).toEqual(["Penguin colony"]);
    expect(found("", "who")).toEqual(["Ana"]);
    expect(found("", "any", 2)).toHaveLength(2);
    expect(found("zebra", "any")).toEqual([]);
    // A root typed in front is the root looked in, wherever the picker stands.
    expect(found("who: an", "what")).toEqual(["Ana"]);
    expect(found("Who: pen", "any")).toEqual([]);
    expect(found("scene:", "what")).toEqual(["Penguin colony"]);
  });
});

describe("a tag typed", { tags: ["smoke"] }, () => {
  test("goes in the root given or the one typed in front, its levels split", () => {
    expect(parseTag("  ", "what")).toBeUndefined();
    expect(parseTag("who:", "what")).toBeUndefined();
    expect(parseTag("Ice", "what")).toBe("what|Ice");
    expect(parseTag("who: Ana", "what")).toBe("who|Ana");
    expect(parseTag("Animals > Penguin", "what")).toBe("what|Animals|Penguin");
    expect(parseTag("Scene: Ice › Brash | Small", "what")).toBe("scene|Ice|Brash|Small");
  });
});

describe("the tags used last", { tags: ["smoke"] }, () => {
  test("are kept newest first, each once, six at most; nothing kept reads as none", () => {
    expect(readRecent()).toEqual([]);
    expect(withRecent(["what|a", "what|b"], "what|b")).toEqual(["what|b", "what|a"]);
    expect(withRecent(["1", "2", "3", "4", "5", "6"], "7")).toEqual(["7", "1", "2", "3", "4", "5"]);
    // Only tags under a root are read: anything else kept there has no words to show.
    localStorage.setItem(
      "manage:recent-tags",
      JSON.stringify(["what|a", 3, "odd|b", "constructor", "who|"]),
    );
    expect(readRecent()).toEqual(["what|a"]);
    localStorage.setItem("manage:recent-tags", JSON.stringify({ a: 1 }));
    expect(readRecent()).toEqual([]);
    localStorage.setItem("manage:recent-tags", "not json");
    expect(readRecent()).toEqual([]);
  });
});

describe("the picker and the chips", { tags: ["sanity"] }, () => {
  test("a press on an option picks it and keeps the box's focus; those there aren't offered", () => {
    const picked: string[] = [];
    const used: string[] = [];
    render(
      h(
        TagsProvider,
        {
          value: {
            options: optionsOf(SET),
            recent: ["who|Ana", "scene|Ice"],
            used: (tag: string) => used.push(tag),
          },
        },
        h(TagPicker, {
          label: "Add a tag",
          root: "what",
          skip: ["what|Animals|Seal"],
          onPick: (tag: string) => picked.push(tag),
        }),
      ),
    );
    // Recent keeps to the root shown.
    expect(screen.queryByText("Recent")).toBeNull();
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "What › Animals › Penguin2",
      "What › Animals › Penguin chick1",
    ]);
    const down = new Event("pointerdown", { bubbles: true, cancelable: true });
    (options[1] as HTMLElement).dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    fireEvent.click(options[1] as HTMLElement);
    expect(picked).toEqual(["what|Animals|Penguin chick"]);
    expect(used).toEqual(picked);
    // A tag already there is neither found nor made anew; one in use isn't New, whatever its case.
    const box = screen.getByRole("combobox", { name: "Add a tag" });
    fireEvent.change(box, { target: { value: "animals > seal" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.change(box, { target: { value: "animals > penguin" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "What › Animals › Penguin2",
      "What › Animals › Penguin chick1",
    ]);
    // A tag in another root is found by its root typed in front, not offered as new.
    fireEvent.change(box, { target: { value: "who: ana" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Who › Ana1"]);
    // The row marked moves down, and a switch of root starts at the top again.
    fireEvent.change(box, { target: { value: "pen" } });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Any" }));
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  test("a tag already there isn't offered as new, whatever its case", () => {
    render(
      h(
        TagsProvider,
        { value: { options: [], recent: [], used: () => undefined } },
        h(TagPicker, { label: "Add a tag", skip: ["what|Ice"], onPick: () => undefined }),
      ),
    );
    const box = screen.getByRole("combobox", { name: "Add a tag" });
    fireEvent.change(box, { target: { value: "ice" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.change(box, { target: { value: "ice floe" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  test("where nothing can change, a tag and a keyword are plain words with their path on hover", () => {
    const { container } = render(
      h(
        "span",
        null,
        h(TagChip, { tag: "what|Animals|Penguin", skip: [], onEdit: undefined }),
        h(KeywordChip, { keyword: "ice", onEdit: undefined }),
      ),
    );
    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(
      [...container.querySelectorAll(".pw-tag")].map(
        (t) => `${t.textContent}: ${t.getAttribute("title")}`,
      ),
    ).toEqual(["Penguin: What › Animals › Penguin", "ice: Keyword ice"]);
  });
});
