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
  type Root,
  TagChip,
  TagPicker,
  TagsProvider,
  useTagsFrom,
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

/** The tag picker over some pictures, as the workspace draws it. */
const Workspace = (props: {
  readonly pictures: readonly Picture[];
  readonly root: Root;
  readonly skip: readonly string[];
  readonly onPick: (tag: string) => void;
}) => {
  const { pictures, ...picker } = props;
  return h(
    TagsProvider,
    { value: useTagsFrom(pictures) },
    h(TagPicker, { label: "Add a tag", ...picker }),
  );
};

/** Draws the picker; what it picks is heard. */
const draw = (root: Root = "any", pictures = SET, skip: readonly string[] = []) => {
  const picked: string[] = [];
  const onPick = (tag: string): void => void picked.push(tag);
  cleanup();
  render(h(Workspace, { pictures, root, skip, onPick }));
  return picked;
};

const box = (): HTMLElement => screen.getByRole("combobox", { name: "Add a tag" });

/** What the list offers for words typed: the tags in use found, and the new one. */
const offered = (typed: string): (string | null)[] => {
  fireEvent.change(box(), { target: { value: typed } });
  return screen.queryAllByRole("option").map((o) => o.textContent);
};

/** The tags in use it finds, less how many pictures have each. */
const found = (typed: string, root: Root, pictures = SET) => {
  draw(root, pictures);
  return offered(typed)
    .filter((o) => !o?.startsWith("New tag"))
    .map((o) => o?.slice(0, -1));
};

describe("the tags in use", { tags: ["smoke"] }, () => {
  test("are counted over the pictures, the most used first, then by name", () => {
    draw();
    expect(offered("")).toEqual([
      "What › Animals › Penguin2",
      "Scene › Penguin colony1",
      "What › Animals › Penguin chick1",
      "What › Animals › Seal1",
      "Who › Ana1",
    ]);
  });

  test("are found by the start of their last name first, then by any part, in a root or any", () => {
    const [penguin, chick] = ["What › Animals › Penguin", "What › Animals › Penguin chick"];
    expect(found("pen", "any")).toEqual([penguin, "Scene › Penguin colony", chick]);
    // A level above matches too, after the names that start with it.
    expect(found("ani", "what")).toEqual([penguin, chick, "What › Animals › Seal"]);
    expect(found("pen", "scene")).toEqual(["Scene › Penguin colony"]);
    expect(found("", "who")).toEqual(["Who › Ana"]);
    expect(found("zebra", "any")).toEqual([]);
    // A root typed in front is the root looked in, wherever the picker stands.
    expect(found("who: an", "what")).toEqual(["Who › Ana"]);
    expect(found("Who: pen", "any")).toEqual([]);
    expect(found("scene:", "what")).toEqual(["Scene › Penguin colony"]);
    // Eight at most.
    const many = [picture("m", { what: Array.from({ length: 12 }, (_, n) => `Tag ${n}`) })];
    expect(found("", "any", many)).toHaveLength(8);
  });
});

describe("a tag typed", { tags: ["smoke"] }, () => {
  test("goes in the root given or the one typed in front, its levels split", () => {
    draw("what", []);
    expect(offered("  ")).toEqual([]);
    expect(offered("who:")).toEqual([]);
    expect(offered("Ice")).toEqual(["New tag What › Ice"]);
    expect(offered("who: Ana")).toEqual(["New tag Who › Ana"]);
    expect(offered("Animals > Penguin")).toEqual(["New tag What › Animals › Penguin"]);
    expect(offered("Scene: Ice › Brash | Small")).toEqual(["New tag Scene › Ice › Brash › Small"]);
  });
});

/** The tags offered as used last. */
const recent = (): (string | null)[] =>
  [...(screen.queryByText("Recent")?.parentElement?.querySelectorAll("button") ?? [])].map(
    (b) => b.textContent,
  );

/** Types a new tag and takes it. */
const take = (typed: string): void => {
  fireEvent.change(box(), { target: { value: typed } });
  fireEvent.keyDown(box(), { key: "Enter" });
};

describe("the tags used last", { tags: ["smoke"] }, () => {
  test("are kept newest first, each once, six at most", () => {
    draw("what", []);
    expect(recent()).toEqual([]);
    for (const tag of ["a", "b", "a"]) take(tag);
    expect(recent()).toEqual(["What › a", "What › b"]);
    for (const tag of ["c", "d", "e", "f", "g"]) take(tag);
    const six = ["g", "f", "e", "d", "c", "a"].map((tag) => `What › ${tag}`);
    expect(recent()).toEqual(six);
    // Kept for the next page too.
    draw("what", []);
    expect(recent()).toEqual(six);
  });

  test("nothing kept that is no tag is offered", () => {
    // Only tags under a root are read: anything else kept there has no words to show.
    const kept = JSON.stringify(["what|a", 3, "odd|b", "constructor", "who|"]);
    for (const [was, offers] of [
      [kept, ["What › a"]],
      [JSON.stringify({ a: 1 }), []],
      ["not json", []],
    ] as const) {
      localStorage.setItem("manage:recent-tags", was);
      draw("any", []);
      expect(recent()).toEqual(offers);
    }
  });
});

describe("the picker and the chips", { tags: ["sanity"] }, () => {
  test("a press on an option picks it and keeps the box's focus; those there aren't offered", () => {
    localStorage.setItem("manage:recent-tags", JSON.stringify(["who|Ana", "scene|Ice"]));
    const picked = draw("what", SET, ["what|Animals|Seal"]);
    // Recent keeps to the root shown.
    expect(screen.queryByText("Recent")).toBeNull();
    const both = ["What › Animals › Penguin2", "What › Animals › Penguin chick1"];
    expect(offered("")).toEqual(both);
    const chick = screen.getAllByRole("option")[1] as HTMLElement;
    const down = new Event("pointerdown", { bubbles: true, cancelable: true });
    chick.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    fireEvent.click(chick);
    expect(picked).toEqual(["what|Animals|Penguin chick"]);
    // Used now, it is offered first the next time.
    expect(recent()).toEqual(["What › Animals › Penguin chick"]);
    // A tag already there is neither found nor made anew; one in use isn't New, whatever its case.
    expect(offered("animals > seal")).toEqual([]);
    expect(offered("animals > penguin")).toEqual(both);
    // A tag in another root is found by its root typed in front, not offered as new.
    expect(offered("who: ana")).toEqual(["Who › Ana1"]);
    // The row marked moves down, and a switch of root starts at the top again.
    offered("pen");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Any" }));
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  test("a tag already there isn't offered as new, whatever its case", () => {
    draw("any", [], ["what|Ice"]);
    expect(offered("ice")).toEqual([]);
    expect(offered("ice floe")).toHaveLength(1);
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
