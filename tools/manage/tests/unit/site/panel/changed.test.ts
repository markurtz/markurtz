// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { FieldChange, PageChanges } from "../../../../src/site/panel/api.ts";
import { PageCard, partOf, partsOf } from "../../../../src/site/panel/changed.tsx";
import { forgetKept, keep } from "../../../../src/site/panel/pictures/model.ts";

afterEach(() => {
  cleanup();
  forgetKept();
});

const field = (path: string[], name: string): FieldChange =>
  ({ path, name, how: "changed" }) as unknown as FieldChange;

const PAGE = {
  folder: "studio/albums/drake",
  address: "/studio/albums/drake/",
  title: "Drake Passage",
  files: [
    {
      file: "studio/albums/drake/page.yaml",
      how: "changed",
      stamp: "s1",
      fields: [field(["title"], "Title"), field(["body", "0"], "Body"), field(["tags"], "Tags")],
    },
    { file: "studio/albums/drake/media.yaml", how: "added", stamp: "s2" },
    { file: "studio/albums/drake/notes.md", how: "removed", stamp: "s3" },
  ],
} as unknown as PageChanges;

const words = (f: FieldChange) => `${f.name} changed`;

describe("Changes, by page and part", { tags: ["smoke"] }, () => {
  test("a change's part: the top, the body, the pictures, the settings, or a file", () => {
    expect(partOf("a/page.yaml", field(["covers"], "Covers"))).toBe("top");
    expect(partOf("a/page.yaml", field(["body", "2", "text"], "Text"))).toBe("body");
    expect(partOf("a/page.yaml", field(["kind"], "Kind"))).toBe("settings");
    expect(partOf("a/page.yaml")).toBe("settings");
    expect(partOf("a/media.yaml")).toBe("pictures");
    expect(partOf("a/recipe.cook")).toBe("files");
    expect(
      partsOf(PAGE, words).map(({ part, changes }) => [part, changes.map((c) => c.words)]),
    ).toEqual([
      ["top", ["Title changed"]],
      ["body", ["Body changed"]],
      ["pictures", ["media.yaml added"]],
      ["settings", ["Tags changed"]],
      ["files", ["notes.md removed"]],
    ]);
  });

  test("a page's card: opened by its name, its checks on hover, each change undone, its held edits", () => {
    keep("studio/albums/drake", (k) => ({
      ...k,
      held: [{ title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } }],
    }));
    const onOpen = vi.fn<() => void>();
    const onUndo = vi.fn<(from: HTMLButtonElement, file: unknown, field?: FieldChange) => void>();
    render(
      createElement(PageCard, {
        page: PAGE,
        name: "Drake Passage",
        title: "Drake Passage",
        checks: [
          { address: PAGE.address, page: "x", title: "x", message: "No alt text on 2" },
        ] as never,
        fieldWords: words,
        busy: false,
        onOpen,
        onUndo,
      }),
    );
    const card = screen.getByRole("region", { name: "Drake Passage" });
    fireEvent.click(within(card).getByRole("button", { name: "Drake Passage" }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(card.querySelector(".ch-blocked")?.getAttribute("title")).toBe("No alt text on 2");
    expect(within(card).getByText("6 changes")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Undo Title on Drake Passage" }));
    expect(onUndo.mock.lastCall?.[2]?.path).toEqual(["title"]);
    fireEvent.click(within(card).getByRole("button", { name: "Undo notes.md on Drake Passage" }));
    expect(onUndo.mock.lastCall?.[2]).toBeUndefined();
    expect(within(card).getByText("1 edit to write into the originals")).toBeTruthy();
  });
});
