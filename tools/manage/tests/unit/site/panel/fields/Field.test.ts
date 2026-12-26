// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// One field of a facts form, drawn as its spec says, handing on its whole new value.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PageLink, StagedFile } from "../../../../../src/site/panel/api.ts";
import {
  Field,
  NamesContext,
  PagesContext,
  StageContext,
} from "../../../../../src/site/panel/fields/Field.tsx";
import type { FieldSpec } from "../../../../../src/site/panel/fields/spec.ts";
import { PAUSE_MS } from "../../../../../src/site/panel/fields/typed.tsx";

const PAGES: PageLink[] = [
  { address: "/", title: "Home" },
  { address: "/lab/projects/bench/", title: "Bench", kind: "project" },
  { address: "/lab/projects/stool/", title: "Stool", kind: "project" },
  { address: "/about/", title: "About", kind: "about" },
  { address: "/x/", title: "X" },
];

/** Draws a field, with every page to pick from, and keeps what it hands on. */
const draw = (spec: Partial<FieldSpec>, value: unknown, error?: string, pages = PAGES) => {
  const onChange = vi.fn<(next: unknown) => void>();
  const full: FieldSpec = {
    id: "facts.x",
    path: ["facts", "x"],
    label: "X",
    required: false,
    type: "text",
    ...spec,
  };
  const view = render(
    createElement(
      PagesContext.Provider,
      { value: pages },
      createElement(Field, { spec: full, value, onChange, error }),
    ),
  );
  return { onChange, view };
};

/** A field whose value takes what it hands on, as a form holds it. */
const Held = ({ spec, start }: { readonly spec: FieldSpec; readonly start: unknown }) => {
  const [value, setValue] = useState(start);
  return createElement(Field, { spec, value, onChange: setValue });
};

/** What each text box on the screen holds, in order. */
const lines = (): string[] =>
  screen.getAllByRole<HTMLInputElement>("textbox").map((box) => box.value);

/** Types into a box and waits out the pause. */
const type = (box: HTMLElement, words: string): void => {
  fireEvent.change(box, { target: { value: words } });
  act(() => vi.advanceTimersByTime(PAUSE_MS));
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a typed field", { tags: ["smoke"] }, () => {
  test("is named, says what it takes and why it was refused, and hands on its words", () => {
    const { onChange } = draw({ help: "Where it was.", required: true }, "Ames", "Too short.");
    const box = screen.getByLabelText<HTMLInputElement>("X");
    expect(box.value).toBe("Ames");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.getAttribute("aria-required")).toBe("true");
    expect(box.getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);
    expect(screen.getByRole("alert").textContent).toBe("Too short.");
    type(box, "Ames, Iowa");
    expect(onChange).toHaveBeenLastCalledWith("Ames, Iowa");
  });

  test("says when it is optional, and takes Markdown over lines", () => {
    draw({ type: "markdown" }, undefined);
    expect(screen.getByText("Optional")).toBeTruthy();
    expect(screen.getByLabelText("X Optional").tagName).toBe("TEXTAREA");
  });

  test("writes a year alone as a number, and a file's number as one", () => {
    const date = draw({ type: "date" }, 2019);
    type(screen.getByLabelText<HTMLInputElement>(/X/), "2020");
    expect(date.onChange).toHaveBeenLastCalledWith(2020);
    type(screen.getByLabelText<HTMLInputElement>(/X/), "2020-10");
    expect(date.onChange).toHaveBeenLastCalledWith("2020-10");
    cleanup();
    // A fact marked as taking a file's number hands a whole number on as one, by its mark alone.
    const plans = draw({ id: "facts.any", fileOr: true }, null);
    type(screen.getByLabelText(/X/), " 3 ");
    expect(plans.onChange).toHaveBeenLastCalledWith(3);
    type(screen.getByLabelText(/X/), "soon");
    expect(plans.onChange).toHaveBeenLastCalledWith("soon");
    cleanup();
    const named = draw({ id: "facts.design.plans" }, null);
    type(screen.getByLabelText(/X/), "3");
    expect(named.onChange).toHaveBeenLastCalledWith("3");
  });

  test("takes a web address", () => {
    draw({ type: "link" }, "https://a.b");
    expect(screen.getByLabelText(/X/).getAttribute("inputmode")).toBe("url");
  });

  test("as a number: a number, words the site will refuse, or nothing", () => {
    const { onChange } = draw({ type: "number", whole: true }, 12);
    const box = screen.getByLabelText(/X/);
    expect(box.getAttribute("inputmode")).toBe("numeric");
    type(box, "13");
    expect(onChange).toHaveBeenLastCalledWith(13);
    type(box, "lots");
    expect(onChange).toHaveBeenLastCalledWith("lots");
    // Only a number as a page writes it is one: other spellings go on as words to be refused.
    type(box, "0x10");
    expect(onChange).toHaveBeenLastCalledWith("0x10");
    type(box, "1e3");
    expect(onChange).toHaveBeenLastCalledWith("1e3");
    type(box, " -1.5 ");
    expect(onChange).toHaveBeenLastCalledWith(-1.5);
    type(box, ".5");
    expect(onChange).toHaveBeenLastCalledWith(0.5);
    type(box, " ");
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    cleanup();
    draw({ type: "number" }, 1.5);
    expect(screen.getByLabelText(/X/).getAttribute("inputmode")).toBe("decimal");
  });
});

describe("a menu", { tags: ["smoke"] }, () => {
  const CHOICES = [
    { value: "a", words: "Alpha" },
    { value: "b", words: "Beta" },
  ];

  test("offers None while optional, and hands on the choice or nothing", () => {
    const { onChange } = draw({ type: "label", choices: CHOICES }, "a");
    const menu = screen.getByLabelText<HTMLSelectElement>(/X/);
    expect([...menu.options].map((o) => o.text)).toEqual(["None", "Alpha", "Beta"]);
    fireEvent.change(menu, { target: { value: "b" } });
    expect(onChange).toHaveBeenLastCalledWith("b");
    fireEvent.change(menu, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  test("keeps a value the list doesn't know, and offers no None once a needed value is set", () => {
    draw({ type: "choice", required: true, choices: CHOICES }, "zed");
    const menu = screen.getByLabelText<HTMLSelectElement>("X");
    expect([...menu.options].map((o) => o.value)).toEqual(["a", "b", "zed"]);
    cleanup();
    draw({ type: "choice", required: true }, "zed");
    expect([...screen.getByLabelText<HTMLSelectElement>("X").options].map((o) => o.value)).toEqual([
      "zed",
    ]);
    cleanup();
    draw({ type: "choice", required: true }, undefined);
    expect([...screen.getByLabelText<HTMLSelectElement>("X").options].map((o) => o.text)).toEqual([
      "None",
    ]);
  });
});

describe("chips", { tags: ["smoke"] }, () => {
  test("are pressed for the values held, and hand on the set in the list's order", () => {
    const choices = [
      { value: "a", words: "A" },
      { value: "b", words: "B" },
      { value: "c", words: "C" },
    ];
    const { onChange } = draw({ type: "labels", choices }, ["c", "zz"]);
    expect(screen.getByRole("group").textContent).toContain("X");
    expect(screen.getByRole("button", { name: "C" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onChange).toHaveBeenLastCalledWith(["a", "c", "zz"]);
    fireEvent.click(screen.getByRole("button", { name: "C" }));
    expect(onChange).toHaveBeenLastCalledWith(["zz"]);
    // A value written by hand that the list lacks shows as a chip too, and a press takes it off.
    const stray = screen.getByRole("button", { name: "zz" });
    expect(stray.getAttribute("title")).toContain("Not one of this fact's choices");
    fireEvent.click(stray);
    expect(onChange).toHaveBeenLastCalledWith(["c"]);
    cleanup();
    draw({ type: "labels", help: "Pick." }, undefined, "No.");
    expect(screen.getByRole("group").getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);
  });
});

describe("a date", { tags: ["smoke"] }, () => {
  test("is typed, or picked from the calendar beside it, which opens on the day typed", () => {
    const { onChange, view } = draw(
      { id: "date", path: ["date"], label: "Date", type: "date" },
      "2024-12-23",
    );
    const box = screen.getByRole<HTMLInputElement>("textbox");
    type(box, "2024-12");
    expect(onChange).toHaveBeenLastCalledWith("2024-12");
    const calendar = view.container.querySelector<HTMLInputElement>('input[type="date"]');
    if (!calendar) throw new Error("no calendar");
    const shown = vi.fn<() => void>();
    calendar.showPicker = shown;
    // A month typed is no day for a calendar to open on.
    fireEvent.click(screen.getByRole("button", { name: "Pick date on a calendar" }));
    expect(shown).toHaveBeenCalledOnce();
    expect(calendar.value).toBe("");
    // A day just typed, not yet saved, is the day it opens on: the box is read as it is now.
    fireEvent.change(box, { target: { value: "2024-12-24" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick date on a calendar" }));
    expect(calendar.value).toBe("2024-12-24");
    fireEvent.change(calendar, { target: { value: "2025-01-03" } });
    expect(onChange).toHaveBeenLastCalledWith("2025-01-03");
  });

  test("opens empty on a month or a year, and takes the focus where no picker can show", () => {
    const { view } = draw({ id: "date", path: ["date"], label: "Date", type: "date" }, 2019);
    const calendar = view.container.querySelector<HTMLInputElement>('input[type="date"]');
    if (!calendar) throw new Error("no calendar");
    calendar.showPicker = () => {
      throw new Error("not here");
    };
    fireEvent.click(screen.getByRole("button", { name: "Pick date on a calendar" }));
    expect(calendar.value).toBe("");
    // The box that can be seen takes the focus, never the hidden calendar.
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
  });
});

describe("a priority", { tags: ["smoke"] }, () => {
  test("is one of its numbers, 1 when none is written, and 1 takes the key out", () => {
    const spec = {
      id: "priority",
      path: ["priority"],
      label: "Priority",
      type: "priority" as const,
      help: "How large its card is.",
      choices: ["1", "2", "3"].map((v) => ({ value: v, words: v })),
    };
    const { onChange } = draw(spec, undefined);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "1" }).checked).toBe(true);
    // Never Optional: a page always has one.
    expect(screen.queryByText("Optional")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "3" }));
    expect(onChange).toHaveBeenLastCalledWith(3);
    cleanup();
    const again = draw(spec, 2);
    fireEvent.click(screen.getByRole("radio", { name: "1" }));
    expect(again.onChange).toHaveBeenLastCalledWith(undefined);
  });
});

describe("a page's tags", { tags: ["smoke"] }, () => {
  const spec = {
    id: "tags",
    path: ["tags"],
    label: "Tags",
    type: "tags" as const,
    labels: "albums.tag",
    choices: [
      { value: "photo", words: "Photos" },
      { value: "travel", words: "Travel" },
      { value: "video", words: "Videos" },
    ],
  };

  test("show as chips, each taken off by its cross, one the list lacks saying so", () => {
    const { onChange } = draw(spec, ["photo", "odd"]);
    expect(screen.getByText("Photos")).toBeTruthy();
    expect(screen.getByText("odd").closest(".k-chip")?.getAttribute("title")).toContain(
      "Not in the site's tag list",
    );
    fireEvent.click(screen.getByRole("button", { name: "Take off Photos" }));
    expect(onChange).toHaveBeenLastCalledWith(["odd"]);
  });

  test("are found by typing, picked by a press or Enter, and the finder shuts on Escape", () => {
    render(createElement(Held, { spec: { ...spec, required: false }, start: ["photo"] }));
    fireEvent.click(screen.getByRole("button", { name: "Tag" }));
    const find = screen.getByRole("searchbox", { name: "Find a tag" });
    // What it has already isn't offered again.
    expect(screen.queryByRole("button", { name: "Photos" })).toBeNull();
    fireEvent.change(find, { target: { value: "vid" } });
    expect(screen.getByText("1 found")).toBeTruthy();
    // Enter that picks a word while composing text adds nothing.
    fireEvent.keyDown(find, { key: "Enter", isComposing: true });
    expect(screen.queryByRole("button", { name: "Take off Videos" })).toBeNull();
    fireEvent.keyDown(find, { key: "Enter" });
    expect(screen.getByRole("button", { name: "Take off Videos" })).toBeTruthy();
    // A tag added shuts the finder, the focus back on the add button for the next.
    expect(screen.queryByRole("searchbox")).toBeNull();
    const add = screen.getByRole("button", { name: "Tag" });
    expect(document.activeElement).toBe(add);
    fireEvent.click(add);
    const again = screen.getByRole("searchbox", { name: "Find a tag" });
    fireEvent.change(again, { target: { value: "zzz" } });
    expect(screen.getByText(/No tag matches/)).toBeTruthy();
    fireEvent.keyDown(again, { key: "Enter" });
    fireEvent.change(again, { target: { value: "tra" } });
    fireEvent.click(screen.getByRole("button", { name: "Travel" }));
    expect(screen.getByRole("button", { name: "Take off Travel" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tag" }));
    // Escape shuts it, and a chip taken off leaves the focus there too: never on the page.
    fireEvent.click(screen.getByRole("button", { name: "Tag" }));
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tag" }));
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByRole("button", { name: "Take off Travel" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tag" }));
  });

  test("a tag written twice by hand is two chips, taken off one at a time", () => {
    const { onChange } = draw(spec, ["photo", "odd", "odd"]);
    const crosses = screen.getAllByRole("button", { name: "Take off odd" });
    expect(crosses).toHaveLength(2);
    fireEvent.click(crosses[1] as HTMLElement);
    expect(onChange).toHaveBeenLastCalledWith(["photo", "odd"]);
  });
});

describe("a switch", { tags: ["smoke"] }, () => {
  test("writes true when on and takes the key out when off", () => {
    const { onChange } = draw({ type: "switch", help: "A school." }, true, "No.");
    const sw = screen.getByRole("switch", { name: "X" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("A school.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("No.");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    cleanup();
    const off = draw({ type: "switch" }, undefined);
    fireEvent.click(screen.getByRole("switch"));
    expect(off.onChange).toHaveBeenLastCalledWith(true);
  });
});

describe("a list of lines", { tags: ["smoke"] }, () => {
  test("is typed line by line, moved, taken from and added to", () => {
    const { onChange } = draw({ type: "list", label: "Did" }, ["one", 2]);
    type(screen.getByLabelText("Did, line 2"), "two");
    expect(onChange).toHaveBeenLastCalledWith(["one", "two"]);
    expect(screen.getByRole("button", { name: "Move up: Did, line 1" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: "Move down: Did, line 2" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move down: Did, line 1" }));
    expect(onChange).toHaveBeenLastCalledWith(["2", "one"]);
    fireEvent.click(screen.getByRole("button", { name: "Move up: Did, line 2" }));
    expect(onChange).toHaveBeenLastCalledWith(["2", "one"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: Did, line 1" }));
    expect(onChange).toHaveBeenLastCalledWith(["2"]);
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    expect(onChange).toHaveBeenLastCalledWith(["one", "2", ""]);
  });

  test("words typed and not yet handed on go with their line as another is moved or taken off", () => {
    const spec = { id: "did", path: ["did"], label: "Did", required: false, type: "list" } as const;
    render(createElement(Held, { spec, start: ["a", "b", "c"] }));
    // Typed in the last line, and the first taken off before the pause is over.
    fireEvent.change(screen.getByLabelText("Did, line 3"), { target: { value: "see" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove: Did, line 1" }));
    expect(lines()).toEqual(["b", "see"]);
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(lines()).toEqual(["b", "see"]);
    // Typed again, and moved up before the pause: the words move with their line.
    fireEvent.change(screen.getByLabelText("Did, line 2"), { target: { value: "sea" } });
    fireEvent.click(screen.getByRole("button", { name: "Move up: Did, line 2" }));
    expect(lines()).toEqual(["sea", "b"]);
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(lines()).toEqual(["sea", "b"]);
  });

  test("holds no lines when the value isn't a list", () => {
    draw({ type: "list", label: "Did" }, "odd");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("pages picked by title", { tags: ["smoke"] }, () => {
  test("show by title, and are found by title or address, Home and the picked left out", () => {
    const { onChange } = draw({ type: "pages", label: "Built" }, ["/lab/projects/bench", "/gone/"]);
    expect(screen.getByText("Bench")).toBeTruthy();
    expect(screen.getAllByText("/gone/")).toHaveLength(1);
    expect(screen.getByText("No page has this address: remove it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a page" }));
    const find = screen.getByRole("searchbox", { name: "Find a page by title" });
    expect(document.activeElement).toBe(find);
    const list = screen.getByRole("list", { name: "Find a page by title" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Stool/lab/projects/stool/", "About/about/", "X/x/"]);
    fireEvent.change(find, { target: { value: "zzz" } });
    expect(screen.getByText("No page matches.")).toBeTruthy();
    // Enter with nothing found, or while composing text, picks nothing.
    fireEvent.keyDown(find, { key: "Enter" });
    fireEvent.change(find, { target: { value: "about" } });
    fireEvent.keyDown(find, { key: "Enter", isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
    // Enter takes the first match, as in the tag finder.
    fireEvent.keyDown(find, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith(["/lab/projects/bench", "/gone/", "/about"]);
    fireEvent.click(screen.getByRole("button", { name: "Add a page" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a page by title" }), {
      target: { value: "stool" },
    });
    fireEvent.click(
      within(screen.getByRole("list", { name: "Find a page by title" })).getByRole("button"),
    );
    expect(onChange).toHaveBeenLastCalledWith([
      "/lab/projects/bench",
      "/gone/",
      "/lab/projects/stool",
    ]);
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move down: Bench" }));
    expect(onChange).toHaveBeenLastCalledWith(["/gone/", "/lab/projects/bench"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: /gone/" }));
    expect(onChange).toHaveBeenLastCalledWith(["/lab/projects/bench"]);
  });

  test("close the finder on Escape, keeping the panel open", () => {
    draw({ type: "pages" }, undefined);
    fireEvent.click(screen.getByRole("button", { name: "Add a page" }));
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "a" });
    expect(screen.getByRole("searchbox")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  test("say nothing of no match while every page is still being read", () => {
    const onChange = vi.fn<(next: unknown) => void>();
    render(
      createElement(Field, {
        spec: { id: "facts.b", path: ["facts", "b"], label: "B", required: false, type: "pages" },
        value: ["/a/"],
        onChange,
      }),
    );
    expect(screen.getAllByText("/a/")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add a page" }));
    expect(screen.queryByText("No page matches.")).toBeNull();
  });
});

describe("pages of some kinds, and names from Toolkit", { tags: ["smoke"] }, () => {
  test("a field that takes some kinds offers only their pages, and marks any other", () => {
    draw({ type: "pages", label: "Built", kinds: ["project"] }, ["/about"]);
    expect(screen.getByText("/about")).toBeTruthy();
    expect(screen.getByText("The site can't list this page here: remove it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a page" }));
    expect(
      within(screen.getByRole("list", { name: "Find a page by title" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Bench/lab/projects/bench/", "Stool/lab/projects/stool/"]);
  });

  test("names are picked from Toolkit's, each once, by any of its names", () => {
    const onChange = vi.fn<(next: unknown) => void>();
    const toolkit = new Map([
      ["kreg jig", "Kreg Jig"],
      ["kreg 720", "Kreg Jig"],
      ["track saw", "Track saw"],
    ]);
    render(
      createElement(
        NamesContext.Provider,
        { value: new Map([["toolkit", toolkit]]) },
        createElement(Field, {
          spec: {
            id: "facts.gear",
            path: ["facts", "gear"],
            label: "Gear",
            required: false,
            type: "names",
            names: "toolkit",
          },
          value: ["Kreg 720", "Saw"],
          onChange,
        }),
      ),
    );
    expect(screen.getByText("Kreg 720")).toBeTruthy();
    expect(screen.getAllByText(/^Toolkit has no such name, so/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add from Toolkit" }));
    const list = screen.getByRole("list", { name: "Find on Toolkit" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Kreg Jig", "Track saw"]);
    expect(screen.getByRole("status").textContent).toBe("2 found");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "track" } });
    expect(screen.getByRole("status").textContent).toBe("1 found");
    fireEvent.click(within(list).getByRole("button", { name: "Track saw" }));
    expect(onChange).toHaveBeenLastCalledWith(["Kreg 720", "Saw", "Track saw"]);
    // The focus is back on the add button, to add the next; so after a Remove and Escape.
    const add = screen.getByRole("button", { name: "Add from Toolkit" });
    expect(document.activeElement).toBe(add);
    fireEvent.click(screen.getByRole("button", { name: "Remove: Saw" }));
    expect(document.activeElement).toBe(add);
    fireEvent.click(add);
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add from Toolkit" }));
  });

  test("drawn again soon after a pick, as the page loaded again, the add button takes the focus", () => {
    const spec: FieldSpec = {
      id: "facts.gear",
      path: ["facts", "gear"],
      label: "Gear",
      required: false,
      type: "names",
    };
    const mark = `manage.refocus:${location.pathname}:facts.gear`;
    sessionStorage.setItem(mark, String(Date.now()));
    const first = render(
      createElement(Field, { spec, value: undefined, onChange: vi.fn<(next: unknown) => void>() }),
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add from Toolkit" }));
    // Once only: it was taken.
    expect(sessionStorage.getItem(mark)).toBeNull();
    first.unmount();
    // A browser that hands back no notes draws the field all the same.
    const refused = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    const blind = render(
      createElement(Field, { spec, value: undefined, onChange: vi.fn<(next: unknown) => void>() }),
    );
    expect(screen.getByRole("button", { name: "Add from Toolkit" })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    refused.mockRestore();
    blind.unmount();
    sessionStorage.setItem(mark, String(Date.now() - 60_000));
    render(
      createElement(Field, { spec, value: undefined, onChange: vi.fn<(next: unknown) => void>() }),
    );
    expect(document.activeElement).toBe(document.body);
  });

  test("names not read yet, or from a list no page keeps, offer nothing and say nothing", () => {
    const spec: FieldSpec = {
      id: "facts.gear",
      path: ["facts", "gear"],
      label: "Gear",
      required: false,
      type: "names",
    };
    const onChange = vi.fn<(next: unknown) => void>();
    render(createElement(Field, { spec, value: undefined, onChange }));
    fireEvent.click(screen.getByRole("button", { name: "Add from Toolkit" }));
    expect(
      within(screen.getByRole("list", { name: "Find on Toolkit" })).queryAllByRole("button"),
    ).toHaveLength(0);
    expect(screen.queryByText(/Toolkit has no such name/)).toBeNull();
  });
});

describe("links by label", { tags: ["smoke"] }, () => {
  test("are typed as a label and a web address or a file's number, moved, taken out and added", () => {
    const { onChange } = draw(
      { type: "links", label: "Links" },
      { Paper: "https://a.b", Slides: 2 },
    );
    type(screen.getByLabelText("Web address or file number, Links, line 1"), "4");
    expect(onChange).toHaveBeenLastCalledWith({ Paper: 4, Slides: 2 });
    type(screen.getByLabelText("Label, Links, line 2"), "Deck");
    expect(onChange).toHaveBeenLastCalledWith({ Paper: "https://a.b", Deck: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Move down: Paper" }));
    expect(Object.keys(onChange.mock.lastCall?.[0] as object)).toEqual(["Slides", "Paper"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: Slides" }));
    expect(onChange).toHaveBeenLastCalledWith({ Paper: "https://a.b" });
    fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
    expect(onChange).toHaveBeenLastCalledWith({
      Paper: "https://a.b",
      Slides: 2,
      "Link 3": "",
    });
  });

  test("a link added takes the first label no row has, and never another row's place", () => {
    // One link left named Link 2, as after the first of two is removed.
    const { onChange } = draw({ type: "links", label: "Links" }, { "Link 2": "https://x.test" });
    fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
    expect(onChange).toHaveBeenLastCalledWith({ "Link 2": "https://x.test", "Link 3": "" });
  });

  test("two rows that share a label are held as typed, with the reason, until each has its own", () => {
    const spec: FieldSpec = {
      id: "facts.links",
      path: ["facts", "links"],
      label: "Links",
      required: false,
      type: "links",
    };
    const onChange = vi.fn<(next: unknown) => void>();
    render(
      createElement(Field, {
        spec,
        value: { Paper: "https://a.b", Slides: "https://c.d" },
        onChange,
      }),
    );
    // The second label retyped as the first, spaces aside: nothing is handed on, nothing merged.
    type(screen.getByLabelText("Label, Links, line 2"), "Paper ");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(
      "Not saved: two links can't share the label Paper. Give each its own.",
    );
    expect(screen.getByLabelText("Label, Links, line 2").getAttribute("aria-describedby")).toBe(
      alert.id,
    );
    // Its address typed meanwhile is kept with it.
    type(screen.getByLabelText("Web address or file number, Links, line 2"), "https://e.f");
    expect(onChange).not.toHaveBeenCalled();
    type(screen.getByLabelText("Label, Links, line 2"), "Deck");
    expect(onChange).toHaveBeenLastCalledWith({ Paper: "https://a.b", Deck: "https://e.f" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("hold none when the value isn't a map, and name a link with no label by its line", () => {
    draw({ type: "links", label: "Links" }, ["odd"]);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    cleanup();
    draw({ type: "links", label: "Links" }, { "": "x" });
    expect(screen.getByRole("button", { name: "Remove: Links, line 1" })).toBeTruthy();
  });
});

describe("titles held", { tags: ["smoke"] }, () => {
  test("write a title alone, or with its dates when there were more than one", () => {
    const { onChange } = draw({ type: "titles", label: "Titles" }, [
      "Engineer",
      { title: "Lead", when: "2020-2022" },
    ]);
    type(screen.getByLabelText("When, if more than one, Titles, line 1"), "2018-2020");
    expect(onChange).toHaveBeenLastCalledWith([
      { title: "Engineer", when: "2018-2020" },
      { title: "Lead", when: "2020-2022" },
    ]);
    type(screen.getByLabelText("Title, Titles, line 2"), "Head");
    expect(onChange).toHaveBeenLastCalledWith(["Engineer", { title: "Head", when: "2020-2022" }]);
    fireEvent.click(screen.getByRole("button", { name: "Move up: Lead" }));
    expect(onChange).toHaveBeenLastCalledWith([{ title: "Lead", when: "2020-2022" }, "Engineer"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: Engineer" }));
    expect(onChange).toHaveBeenLastCalledWith([{ title: "Lead", when: "2020-2022" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add a title" }));
    expect(onChange).toHaveBeenLastCalledWith([
      "Engineer",
      { title: "Lead", when: "2020-2022" },
      "",
    ]);
    cleanup();
    draw({ type: "titles", label: "Titles" }, [{}]);
    expect(screen.getByRole("button", { name: "Remove: Titles, line 1" })).toBeTruthy();
  });
});

describe("a table", { tags: ["smoke"] }, () => {
  test("has as many cells a row as its first row, each typed, and rows moved, taken out and added", () => {
    const { onChange } = draw({ type: "rows", label: "Faces" }, [
      ["Inter", "body"],
      ["Mono"],
      "odd",
    ]);
    type(screen.getByLabelText("Cell 2, Faces, line 2"), "code");
    expect(onChange).toHaveBeenLastCalledWith([["Inter", "body"], ["Mono", "code"], []]);
    type(screen.getByLabelText("Cell 1, Faces, line 3"), "Serif");
    expect(onChange).toHaveBeenLastCalledWith([["Inter", "body"], ["Mono"], ["Serif", ""]]);
    fireEvent.click(screen.getByRole("button", { name: "Move down: Inter" }));
    expect(onChange).toHaveBeenLastCalledWith([["Mono"], ["Inter", "body"], []]);
    fireEvent.click(screen.getByRole("button", { name: "Remove: Faces, line 3" }));
    expect(onChange).toHaveBeenLastCalledWith([["Inter", "body"], ["Mono"]]);
    fireEvent.click(screen.getByRole("button", { name: "Add a row" }));
    expect(onChange).toHaveBeenLastCalledWith([["Inter", "body"], ["Mono"], [], ["", ""]]);
    cleanup();
    const empty = draw({ type: "rows", label: "Faces" }, undefined);
    fireEvent.click(screen.getByRole("button", { name: "Add a row" }));
    expect(empty.onChange).toHaveBeenLastCalledWith([[""]]);
  });
});

describe("a group", { tags: ["smoke"] }, () => {
  const GROUP: Partial<FieldSpec> = {
    type: "group",
    label: "Build",
    fields: [
      {
        id: "facts.x.time",
        path: ["facts", "x", "time"],
        label: "Time",
        required: false,
        type: "text",
      },
      {
        id: "facts.x.gear",
        path: ["facts", "x", "gear"],
        label: "Gear",
        required: false,
        type: "list",
      },
    ],
  };

  test("is added when it isn't there, and its own fields write into it, empty ones taken out", () => {
    const none = draw(GROUP, undefined);
    fireEvent.click(screen.getByRole("button", { name: "Add build" }));
    expect(none.onChange).toHaveBeenLastCalledWith({});
    cleanup();
    const onChange = vi.fn<(next: unknown) => void>();
    render(
      createElement(Field, {
        spec: {
          id: "facts.x",
          path: ["facts", "x"],
          label: "Build",
          required: false,
          ...GROUP,
        } as FieldSpec,
        value: { time: "A week", gear: ["saw"] },
        onChange,
        error: "Needs a link.",
        errors: new Map([["facts.x.time", "Too long."]]),
      }),
    );
    expect(screen.getByRole("group", { name: "Build" })).toBeTruthy();
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Too long.",
      "Needs a link.",
    ]);
    type(screen.getByLabelText(/Time/), "Two weeks");
    expect(onChange).toHaveBeenLastCalledWith({ time: "Two weeks", gear: ["saw"] });
    fireEvent.click(screen.getByRole("button", { name: "Remove: Gear, line 1" }));
    expect(onChange).toHaveBeenLastCalledWith({ time: "A week" });
    type(screen.getByLabelText(/Time/), "");
    expect(onChange).toHaveBeenLastCalledWith({ gear: ["saw"] });
    fireEvent.click(screen.getByRole("button", { name: "Remove build" }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    // The group's problem that one of its own fields says already is said once, at that field.
    cleanup();
    render(
      createElement(Field, {
        spec: {
          id: "facts.x",
          path: ["facts", "x"],
          label: "Build",
          required: false,
          ...GROUP,
        } as FieldSpec,
        value: { time: "A week" },
        onChange,
        error: "Too long.",
        errors: new Map([["facts.x.time", "Too long."]]),
      }),
    );
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["Too long."]);
    expect(screen.getByLabelText(/Time/).getAttribute("aria-invalid")).toBe("true");
  });

  test("with no fields of its own draws only its controls", () => {
    draw({ type: "group", label: "Code" }, {});
    expect(screen.getByRole("button", { name: "Remove code" })).toBeTruthy();
  });
});

test("a field of a type the form can't draw draws nothing", { tags: ["smoke"] }, () => {
  const { view } = draw({ type: "unknown" as FieldSpec["type"] }, 1);
  expect(view.container.innerHTML).toBe("");
});

describe("an Add button", { tags: ["regression"] }, () => {
  test.each([
    ["list", "Add a line", ["one"], "Did, line 2"],
    ["links", "Add a link", { Paper: "https://a.b/" }, "Label, Did, line 2"],
    ["titles", "Add a title", ["Engineer"], "Title, Did, line 2"],
    ["rows", "Add a row", [["a", "b"]], "Cell 1, Did, line 2"],
  ] as const)("of a %s moves the focus to the line it added", (kind, add, start, box) => {
    const spec: FieldSpec = {
      id: "facts.did",
      path: ["facts", "did"],
      label: "Did",
      required: false,
      type: kind,
    };
    render(createElement(Held, { spec, start }));
    fireEvent.click(screen.getByRole("button", { name: add }));
    expect(document.activeElement).toBe(screen.getByLabelText(box));
  });
});

describe("a picture", { tags: ["smoke"] }, () => {
  const SPEC: FieldSpec = {
    id: "facts.img",
    path: ["facts", "img"],
    label: "Picture",
    required: false,
    type: "picture",
  };

  /** Draws the field with a stand-in for staging, which answers as the test says. */
  const drawn = (value: unknown, stage?: (file: File) => Promise<StagedFile>) => {
    const onChange = vi.fn<(next: unknown) => void>();
    render(
      createElement(
        StageContext.Provider,
        { value: stage && { address: "/talks/a/", stage } },
        createElement(Field, { spec: SPEC, value, onChange }),
      ),
    );
    return onChange;
  };

  /** The field over a value it holds itself, as the facts form holds it. */
  const HeldPicture = ({ stage }: { readonly stage: (file: File) => Promise<StagedFile> }) => {
    const [value, setValue] = useState<unknown>();
    return createElement(
      StageContext.Provider,
      { value: { address: "/talks/a/", stage } },
      createElement(Field, { spec: SPEC, value, onChange: setValue }),
    );
  };

  test("of the page's own shows its number, taken off by Remove", () => {
    const onChange = drawn(2);
    expect(screen.getByText("Picture 2 of this page's own")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove: Picture 2 of this page's own" }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  test("of the site's own is typed by its key; with nothing to stage there is no drop zone", () => {
    const onChange = drawn("home/01");
    type(screen.getByLabelText("Or a site picture by its key, such as home/01"), "home/02");
    expect(onChange).toHaveBeenLastCalledWith("home/02");
    expect(screen.queryByText(/Drop a picture/)).toBeNull();
  });

  test("dropped is staged and named by its number, saying what it lacks", async () => {
    const staged = Promise.withResolvers<StagedFile>();
    const stage = vi.fn<(file: File) => Promise<StagedFile>>(() => staged.promise);
    const onChange = drawn(undefined, stage);
    const box = screen.getByLabelText(/Drop a picture here/);
    const zone = box.closest("label") as HTMLElement;
    const file = new File(["x"], "hall.jpg", { type: "image/jpeg" });
    fireEvent.dragEnter(box);
    expect(zone.dataset["over"]).toBe("true");
    fireEvent.dragLeave(box);
    expect(zone.dataset["over"]).toBeUndefined();
    fireEvent.dragEnter(box);
    fireEvent.drop(box);
    expect(zone.dataset["over"]).toBeUndefined();
    fireEvent.change(box, { target: { files: [file] } });
    expect(stage).toHaveBeenCalledWith(file);
    expect(screen.getByRole("status").textContent).toBe("Staging the picture…");
    await act(async () => staged.resolve({ n: 3, gaps: ["alt text", "place"] }));
    expect(onChange).toHaveBeenLastCalledWith(3);
    const lacks =
      "It has no words yet, so it waits off the page: add them under Pictures. It has no place yet.";
    // Drawn again, as after the page reloads, it still says so while the field names it.
    cleanup();
    drawn(3, stage);
    expect(screen.getByRole("status").textContent).toBe(lacks);
    cleanup();
    drawn(4, stage);
    expect(screen.getByRole("status").textContent).toBe("");
    cleanup();
    // A note that says nothing, or can't be read at all, leaves the field drawn and quiet.
    for (const kept of ["{}", "null", "not a note"]) {
      sessionStorage.setItem("manage.dropped:/talks/a/:facts.img", kept);
      drawn(3, stage);
      expect(screen.getByRole("status").textContent).toBe("");
      cleanup();
    }
    sessionStorage.clear();
  });

  test("taken off, it stops saying what the staged picture lacked", async () => {
    const stage = vi.fn<(file: File) => Promise<StagedFile>>(async () => ({
      n: 3,
      gaps: ["alt text"],
    }));
    render(createElement(HeldPicture, { stage }));
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Drop a picture here/), {
        target: { files: [new File(["x"], "hall.jpg")] },
      });
    });
    expect(screen.getByRole("status").textContent).toContain("It has no words yet");
    fireEvent.click(screen.getByRole("button", { name: "Remove: Picture 3 of this page's own" }));
    expect(screen.getByRole("status").textContent).toBe("");
    sessionStorage.clear();
  });

  test("a drop that lands late, after a newer one or after the field is gone, changes nothing", async () => {
    const first = Promise.withResolvers<StagedFile>();
    const second = Promise.withResolvers<StagedFile>();
    const stage = vi.fn<(file: File) => Promise<StagedFile>>();
    stage.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const onChange = drawn(undefined, stage);
    const box = screen.getByLabelText(/Drop a picture here/);
    fireEvent.change(box, { target: { files: [new File(["x"], "a.jpg")] } });
    fireEvent.change(box, { target: { files: [new File(["x"], "b.jpg")] } });
    await act(async () => second.resolve({ n: 5, gaps: [] }));
    expect(onChange).toHaveBeenLastCalledWith(5);
    await act(async () => first.reject(new Error("too late")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onChange).toHaveBeenCalledOnce();
    // Gone before its drop lands: nothing is handed on.
    cleanup();
    const last = Promise.withResolvers<StagedFile>();
    stage.mockReturnValueOnce(last.promise);
    const gone = drawn(undefined, stage);
    fireEvent.change(screen.getByLabelText(/Drop a picture here/), {
      target: { files: [new File(["x"], "c.jpg")] },
    });
    cleanup();
    await act(async () => last.resolve({ n: 6, gaps: [] }));
    expect(gone).not.toHaveBeenCalled();
    sessionStorage.clear();
  });

  test("a browser that keeps no notes still stages, and the file box is emptied for the next", async () => {
    const stage = vi.fn<(file: File) => Promise<StagedFile>>(async () => ({ n: 3, gaps: [] }));
    const refused = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const onChange = drawn(undefined, stage);
    const box = screen.getByLabelText(/Drop a picture here/);
    let emptied = 0;
    Object.defineProperty(box, "value", {
      configurable: true,
      get: () => "",
      set: () => {
        emptied += 1;
      },
    });
    await act(async () => {
      fireEvent.change(box, { target: { files: [new File(["x"], "hall.jpg")] } });
    });
    expect(onChange).toHaveBeenLastCalledWith(3);
    // The same file chosen again after a failure is a change once more.
    expect(emptied).toBe(1);
    refused.mockRestore();
  });

  test("chosen is staged too; one refused says why, and nothing dropped does nothing", async () => {
    const stage = vi.fn<(file: File) => Promise<StagedFile>>();
    stage.mockRejectedValueOnce(new Error("hall.cr3 can't go on talk/a"));
    stage.mockRejectedValueOnce("odd");
    const onChange = drawn(undefined, stage);
    const input = screen.getByLabelText(/Drop a picture here/);
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(["x"], "hall.cr3")] } });
    });
    expect(screen.getByRole("alert").textContent).toBe("hall.cr3 can't go on talk/a");
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(["x"], "b.jpg")] } });
    });
    expect(screen.getByRole("alert").textContent).toBe("odd");
    fireEvent.change(input, { target: { files: [] } });
    expect(stage).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
  });
});
