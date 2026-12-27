// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { FieldChange, PageChanges } from "../../../../src/site/panel/api.ts";
import { type Line, linesIn, PageCard } from "../../../../src/site/panel/changed.tsx";
import { forgetKept } from "../../../../src/site/panel/pictures/model.ts";

afterEach(() => {
  cleanup();
  forgetKept();
});

const field = (path: string[], name: string, more: Partial<FieldChange> = {}): FieldChange =>
  ({ path, name, how: "changed", ...more }) as unknown as FieldChange;

const PAGE = {
  folder: "studio/albums/drake",
  address: "/studio/albums/drake/",
  title: "Drake Passage",
  files: [
    {
      file: "studio/albums/drake/page.yaml",
      how: "changed",
      stamp: "s1",
      fields: [
        field(["title"], "Title", { was: "Drake", now: "Drake Passage" }),
        field(["body"], "Section", { rows: { added: 1, changed: 1, removed: 0 } }),
        field(["covers"], "Pictures", { how: "added" }),
        field(["facts", "venue"], "Venue", { how: "removed", was: "MIT" }),
      ],
    },
    {
      file: "studio/albums/drake/media.yaml",
      how: "changed",
      stamp: "s2",
      said: [
        { kind: "pictures", how: "added", ns: [3, 4], names: ["IMG_5214.JPG", "IMG_8807.JPG"] },
        { kind: "aspect", aspect: "words", ns: [1, 2], names: ["a.jpg", "b.jpg"] },
        {
          kind: "aspect",
          aspect: "place",
          ns: [1, 2, 5, 6],
          names: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"],
          to: "Ushuaia, AR",
        },
      ],
    },
    { file: "studio/albums/drake/notes.md", how: "removed", stamp: "s3" },
  ],
} as unknown as PageChanges;

const SETTINGS = {
  folder: undefined,
  title: "Settings",
  files: [
    {
      file: "site.yaml",
      how: "changed",
      stamp: "s4",
      said: [
        {
          kind: "list",
          path: ["labels", "media", "what"],
          added: ["Animals|Penguins"],
          removed: [],
        },
        { kind: "setting", path: ["weights", "flour"], how: "changed" },
      ],
    },
  ],
} as unknown as PageChanges;

/** Draws a page's card, and gives what its lines' Undo is asked to put back. */
const drawn = (page: PageChanges) => {
  cleanup();
  const onUndo = vi.fn<(from: HTMLButtonElement, line: Line) => void>();
  render(
    createElement(PageCard, {
      page,
      name: page.title,
      title: page.title,
      checks: [],
      busy: false,
      onOpen: undefined,
      onUndo,
    }),
  );
  /** The change that the card's nth Undo puts back. */
  const undone = (n: number): Line => {
    fireEvent.click(screen.getAllByRole("button", { name: /^Undo / })[n] as HTMLElement);
    return onUndo.mock.lastCall?.[1] as Line;
  };
  return { undone };
};

/** What a page's card says: each group by its name, with its lines and each one's detail. */
const shown = (page: PageChanges) => {
  drawn(page);
  return [...document.querySelectorAll(".ch-part")].map((part) => [
    part.querySelector(".ch-part-name")?.textContent,
    [...part.querySelectorAll(".ch-words")].map((words) => {
      const detail = words.querySelector(".ch-detail")?.textContent;
      const said = words.firstChild?.textContent ?? "";
      return detail ? `${said} (${detail})` : said;
    }),
  ]);
};

describe("Changes, in the panel's terms", { tags: ["smoke"] }, () => {
  test("gear a page took, or let go, says which and where; its Undo puts the body back", () => {
    const toolkit = {
      folder: "toolkit",
      title: "Toolkit",
      files: [
        {
          file: "toolkit/page.yaml",
          how: "changed",
          fields: [
            {
              path: ["body"],
              name: "Gear",
              how: "changed",
              rows: { added: 0, changed: 1, removed: 0 },
              gear: [
                { where: "Lenses › Telephoto", added: ["RF100-500mm"], removed: [] },
                { where: "Lenses › Telephoto", added: [], removed: ["RF200-800mm"] },
                { where: "Cameras › Canon bodies", added: ["EOS R6"], removed: [] },
              ],
            },
          ],
        },
      ],
    } as unknown as PageChanges;
    expect(shown(toolkit)).toEqual([
      [
        "Page",
        [
          "Gear added: RF100-500mm, EOS R6 · Gear taken out: RF200-800mm (Lenses › Telephoto, Cameras › Canon bodies)",
        ],
      ],
    ]);
    expect(drawn(toolkit).undone(0).field?.path).toEqual(["body"]);
  });

  test("a page's changes by group, said as what they are, never as files", () => {
    expect(shown(PAGE)).toEqual([
      [
        "Pictures",
        [
          "2 pictures added (IMG_5214.JPG, IMG_8807.JPG)",
          "Words on 2 pictures (a.jpg, b.jpg)",
          "Place set on 4 pictures (→ Ushuaia, AR)",
        ],
      ],
      [
        "Page",
        [
          "Title changed (Drake → Drake Passage)",
          "Section: 1 added, 1 changed",
          "Cover chosen",
          "Venue cleared (was MIT)",
          "Page words taken out",
        ],
      ],
    ]);
    expect(linesIn(PAGE)).toBe(8);
    // A record changed in no way the panel names is one line for the record.
    const record = {
      ...PAGE,
      files: [
        { file: "studio/albums/drake/media.yaml", how: "changed", said: [{ kind: "record" }] },
      ],
    } as unknown as PageChanges;
    expect(shown(record)).toEqual([["Pictures", ["Picture order or history"]]]);
    const laid = {
      ...PAGE,
      files: [
        {
          file: "studio/albums/drake/page.yaml",
          how: "changed",
          fields: [field(["layout"], "Layout")],
        },
      ],
    } as unknown as PageChanges;
    expect(shown(laid)).toEqual([["Page", ["Layout changed"]]]);
  });

  test("the settings: a tag new in the site list, and any other setting", () => {
    expect(shown(SETTINGS)).toEqual([
      [
        "Site settings",
        ["New tag in the site list (What › Animals › Penguins)", "Weights › Flour changed"],
      ],
    ]);
    const { undone } = drawn(SETTINGS);
    expect(undone(0).said).toEqual({ kind: "setting", path: ["labels", "media", "what"] });
    expect(undone(1).said).toEqual({ kind: "setting", path: ["weights", "flour"] });
  });

  test("many names: the first three and how many more", () => {
    const page = {
      ...PAGE,
      files: [
        {
          file: "a/media.yaml",
          how: "changed",
          stamp: "s",
          said: [
            {
              kind: "aspect",
              aspect: "tags",
              ns: [1, 2, 3, 4, 5],
              names: ["1", "2", "3", "4", "5"],
            },
          ],
        },
      ],
    } as unknown as PageChanges;
    expect(shown(page)).toEqual([["Pictures", ["Tags on 5 pictures (1, 2, 3 and 2 more)"]]]);
  });

  test("pictures taken off the page are each named, however many", () => {
    const names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
    const page = {
      ...PAGE,
      files: [
        {
          file: "a/media.yaml",
          how: "changed",
          stamp: "s",
          said: [{ kind: "pictures", how: "removed", ns: [1, 2, 3, 4, 5], names }],
        },
      ],
    } as unknown as PageChanges;
    expect(shown(page)).toEqual([
      ["Pictures", ["5 pictures taken off the page (a.jpg, b.jpg, c.jpg, d.jpg, e.jpg)"]],
    ]);
  });

  test("a page's card: opened by its name, its checks on hover, every Undo in view, its held edits", () => {
    const onOpen = vi.fn<() => void>();
    const onOpenPictures = vi.fn<() => void>();
    const onUndo = vi.fn<(from: HTMLButtonElement, line: Line) => void>();
    const onChoose = vi.fn<(on: boolean) => void>();
    render(
      createElement(PageCard, {
        // The tool keeps one edit for its originals.
        page: { ...PAGE, held: 1 },
        name: "Drake Passage",
        title: "Drake Passage",
        checks: [
          { address: PAGE.address, page: "x", title: "x", message: "No words on 2" },
        ] as never,
        busy: false,
        choosing: { chosen: true, onChoose },
        onOpen,
        onOpenPictures,
        onUndo,
      }),
    );
    const card = screen.getByRole("region", { name: "Drake Passage" });
    fireEvent.click(within(card).getByRole("button", { name: "Drake Passage" }));
    expect(onOpen).toHaveBeenCalledOnce();
    // Why it's held back is on a button a key reaches, and shows as it takes the focus.
    const why = within(card).getByRole("button", { name: "Held back: No words on 2" });
    expect(card.querySelector(".k-tooltip")).toBeNull();
    fireEvent.focus(why);
    expect(card.querySelector(".k-tooltip")?.textContent).toBe("Held back: No words on 2");
    fireEvent.blur(why);
    expect(within(card).getByText("9 changes")).toBeTruthy();
    // Every line's Undo is a button with its word, not an icon shown on hover.
    expect(within(card).getAllByRole("button", { name: /^Undo / })).toHaveLength(8);
    fireEvent.click(within(card).getByRole("button", { name: "Undo Title on Drake Passage" }));
    expect(onUndo.mock.lastCall?.[1].field?.path).toEqual(["title"]);
    fireEvent.click(
      within(card).getByRole("button", { name: "Undo Words on 2 pictures on Drake Passage" }),
    );
    expect(onUndo.mock.lastCall?.[1].said).toEqual({ kind: "aspect", aspect: "words", ns: [1, 2] });
    expect(within(card).getByText("1 edit to write into the originals")).toBeTruthy();
    fireEvent.click(
      within(card).getByRole("button", { name: "Open the pictures of Drake Passage" }),
    );
    expect(onOpenPictures).toHaveBeenCalledOnce();
    fireEvent.click(within(card).getByRole("checkbox", { name: "Publish Drake Passage" }));
    expect(onChoose).toHaveBeenCalledWith(false);
  });

  test("a part another needs goes with it, and a draft to fill in waits", () => {
    const onOpen = vi.fn<() => void>();
    const { rerender } = render(
      createElement(PageCard, {
        page: SETTINGS,
        name: "Site settings",
        title: "Site settings",
        checks: [],
        busy: false,
        choosing: {
          chosen: true,
          needed: "Drake Passage",
          onChoose: vi.fn<(on: boolean) => void>(),
        },
        onOpen: undefined,
        onUndo: vi.fn<(from: HTMLButtonElement, line: Line) => void>(),
      }),
    );
    const box = screen.getByRole("checkbox", { name: "Publish Site settings" }) as HTMLInputElement;
    expect([box.checked, box.disabled, box.title]).toEqual([
      true,
      false,
      "Drake Passage needs it. Unticking it keeps both here.",
    ]);
    rerender(
      createElement(PageCard, {
        page: PAGE,
        name: "Drake Passage",
        title: "Drake Passage",
        checks: [],
        busy: false,
        choosing: {
          chosen: false,
          waits: "Fill in first",
          onChoose: vi.fn<(on: boolean) => void>(),
        },
        onOpen,
        onUndo: vi.fn<(from: HTMLButtonElement, line: Line) => void>(),
      }),
    );
    expect(
      (screen.getByRole("checkbox", { name: "Publish Drake Passage" }) as HTMLInputElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Fill in first" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
