// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A Toolkit gear row in the panel: its words, its groups of things and the things no longer used,
// written in the format's shortest form, and held with the reason when the site would refuse it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PageView } from "../../../../../src/site/panel/api.ts";
import { Gear } from "../../../../../src/site/panel/gear/Gear.tsx";
import { PAUSE_MS } from "../../../../../src/site/panel/fields/typed.tsx";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";

const ROW = {
  gear: "Cameras",
  summary: "Canon bodies.",
  groups: {
    "Canon bodies": ["EOS R5", { "EOS R8": "Light." }],
    Editing: [{ Lightroom: { why: "Every photo.", exif: ["Lightroom Classic"] } }, { Odd: null }],
  },
  past: ["EOS 5D"],
};

/** The page with one gear row, as the panel reads it. */
const pageOf = (row: unknown): PageView => ({
  address: "/toolkit/",
  folder: "toolkit",
  file: "toolkit/page.yaml",
  stamp: "s1",
  title: "Toolkit",
  summary: "",
  kind: "toolkit",
  doc: { title: "Toolkit", body: [{ section: "Photography" }, row] },
  rows: [{ id: "body.1", kind: "gear", text: "Cameras" }],
});

const props = (row: unknown = ROW) => {
  const page = pageOf(row);
  return {
    page,
    row: page.rows[0] as EditorProps["row"],
    save: vi.fn<EditorProps["save"]>(),
    typing: undefined,
    onTyping: vi.fn<EditorProps["onTyping"]>(),
  };
};

/** A document with edits written into it, as the tool writes page.yaml. */
const edited = (doc: Record<string, unknown>, edits: Parameters<EditorProps["save"]>[0]) => {
  const next = structuredClone(doc);
  for (const { path, value } of edits) {
    let at = next as Record<string | number, unknown>;
    for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>;
    const last = path.at(-1) as string | number;
    if (value === undefined) delete at[last];
    else at[last] = value;
  }
  return next;
};

/** The editor over a page whose file takes each write, as the panel and tool are. */
const Live = ({ p }: { readonly p: EditorProps }) => {
  const [page, setPage] = useState(p.page);
  return createElement(Gear, {
    ...p,
    page,
    save: (edits) => {
      p.save(edits);
      setPage((was) => ({ ...was, doc: edited(was.doc, edits) }));
    },
  });
};

/** Draws the editor over a live file. */
const live = (row: unknown = ROW) => {
  const p = props(row);
  render(createElement(Live, { p }));
  return p;
};

/** A group's fieldset, by its name. */
const group = (name: string): HTMLElement => screen.getByRole("group", { name });

/** Picks an action from a group's or thing's menu. */
const pick = (name: string, action: string): void => {
  fireEvent.click(screen.getByRole("button", { name: `${name}: more` }));
  fireEvent.click(screen.getByRole("menuitem", { name: action }));
};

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

describe("a gear row", { tags: ["smoke"] }, () => {
  test("shows its words, groups, things with why, other names and past things", () => {
    render(createElement(Gear, props()));
    expect(screen.getByLabelText<HTMLInputElement>("Kind of gear").value).toBe("Cameras");
    expect(screen.getByRole("group", { name: "Canon bodies" })).toBeTruthy();
    expect(
      screen.getByLabelText<HTMLInputElement>("Why, if worth saying, Canon bodies, line 2").value,
    ).toBe("Light.");
    expect(screen.getByText("Photos also name it: Lightroom Classic")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Name, Editing, line 2").value).toBe("Odd");
    expect(screen.getByLabelText<HTMLInputElement>("Name, No longer used, line 1").value).toBe(
      "EOS 5D",
    );
  });

  test("writes its words trimmed, and a thing's why in the shortest form", () => {
    const p = live();
    type(screen.getByLabelText("Kind of gear"), " Bodies ");
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["body", 1, "gear"], value: "Bodies" }]);
    type(screen.getByLabelText("Summary"), "All Canon.");
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["body", 1, "summary"], value: "All Canon." },
    ]);
    type(screen.getByLabelText("Why, if worth saying, Canon bodies, line 1"), "My main body.");
    // Only the group that changed is written: the others stay as the file has them.
    expect(p.save.mock.lastCall?.[0]).toEqual([
      {
        path: ["body", 1, "groups", "Canon bodies"],
        value: [{ "EOS R5": "My main body." }, { "EOS R8": "Light." }],
      },
    ]);
    type(screen.getByLabelText("Why, if worth saying, Editing, line 1"), "");
    expect(p.save.mock.lastCall?.[0]).toContainEqual({
      path: ["body", 1, "groups", "Editing"],
      value: [{ Lightroom: { exif: ["Lightroom Classic"] } }, "Odd"],
    });
  });

  test("is hidden and shown by its switch", () => {
    const p = props();
    render(createElement(Gear, p));
    fireEvent.submit(screen.getByLabelText("Kind of gear").closest("form") as HTMLFormElement);
    fireEvent.click(screen.getByRole("switch", { name: "Hidden" }));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["body", 1, "hidden"], value: true }]);
    cleanup();
    const hidden = props({ ...ROW, hidden: true });
    render(createElement(Gear, hidden));
    fireEvent.click(screen.getByRole("switch", { name: "Hidden" }));
    expect(hidden.save).toHaveBeenLastCalledWith([
      { path: ["body", 1, "hidden"], value: undefined },
    ]);
  });

  test("moves, takes out and adds things, a thing added unwritten until it has a name", () => {
    const p = live();
    pick("EOS R5", "Move down");
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["body", 1, "groups", "Canon bodies"], value: [{ "EOS R8": "Light." }, "EOS R5"] },
    ]);
    pick("EOS 5D", "Remove");
    expect(p.save.mock.lastCall?.[0]).toContainEqual({
      path: ["body", 1, "past"],
      value: undefined,
    });
    p.save.mockClear();
    const canon = screen.getByRole("group", { name: "Canon bodies" });
    fireEvent.click(within(canon).getByRole("button", { name: "Add a thing" }));
    expect(p.save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("Name, Canon bodies, line 3"));
    type(screen.getByLabelText("Name, Canon bodies, line 3"), "EOS R50");
    expect(p.save).toHaveBeenLastCalledWith([
      {
        path: ["body", 1, "groups", "Canon bodies"],
        value: [{ "EOS R8": "Light." }, "EOS R5", "EOS R50"],
      },
    ]);
  });

  test("moves, renames, takes out and adds groups", () => {
    const p = live();
    pick("Editing", "Move up");
    expect(Object.keys(p.save.mock.lastCall?.[0][0]?.value as object)).toEqual([
      "Editing",
      "Canon bodies",
    ]);
    type(screen.getAllByLabelText("Group name")[0] as HTMLElement, "Software");
    expect(Object.keys(p.save.mock.lastCall?.[0][0]?.value as object)).toEqual([
      "Software",
      "Canon bodies",
    ]);
    pick("Software", "Remove");
    expect(p.save).toHaveBeenLastCalledWith([
      {
        path: ["body", 1, "groups"],
        value: { "Canon bodies": ["EOS R5", { "EOS R8": "Light." }] },
      },
    ]);
    p.save.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Add a group" }));
    expect(document.activeElement).toBe(screen.getAllByLabelText("Group name")[1]);
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Not saved: Needs words.",
      "Not saved: A group needs at least one thing, unless the row is hidden.",
    ]);
    expect(p.save).not.toHaveBeenCalled();
  });

  test("keeps each group and thing in its own place when one before it is moved or taken out", () => {
    live({ ...ROW, groups: { ...ROW.groups, Prints: ["Canon PRO-1000"] } });
    const prints = group("Prints");
    pick("Canon bodies", "Remove");
    // The file now holds the row without that group, and the panel draws the file's row.
    expect(group("Prints")).toBe(prints);
    pick("Prints", "Move up");
    expect(group("Prints")).toBe(prints);
    expect(prints.isConnected).toBe(true);
    cleanup();

    live();
    const kept = screen.getByDisplayValue("EOS R8").closest("li");
    pick("EOS R5", "Remove");
    expect(screen.getByDisplayValue("EOS R8").closest("li")).toBe(kept);
  });

  test("holds a row the site would refuse, with the reason, and writes nothing", () => {
    const p = live();
    type(screen.getByLabelText("Summary"), " ");
    expect(screen.getByRole("alert").textContent).toBe("Not saved: Needs words.");
    expect(screen.getByLabelText("Summary").getAttribute("aria-invalid")).toBe("true");
    type(screen.getByLabelText("Summary"), "Canon bodies.");
    type(screen.getAllByLabelText("Group name")[1] as HTMLElement, "Canon bodies");
    expect(screen.getByRole("alert").textContent).toBe("Not saved: Two groups have this name.");
    // A name that is a whole number would be written ahead of the rest, wherever it was put.
    p.save.mockClear();
    type(screen.getAllByLabelText("Group name")[1] as HTMLElement, "2024");
    expect(screen.getByRole("alert").textContent).toBe(
      "Not saved: A group's name can't be a number alone: add a word.",
    );
    expect(p.save).not.toHaveBeenCalled();
    type(screen.getAllByLabelText("Group name")[1] as HTMLElement, "Canon bodies");
    type(screen.getAllByLabelText("Group name")[0] as HTMLElement, "");
    type(screen.getByLabelText("Name, No longer used, line 1"), "");
    type(screen.getByLabelText("Why, if worth saying, No longer used, line 1"), "Sold.");
    type(screen.getByLabelText("Name, Canon bodies, line 1"), "");
    type(screen.getByLabelText("Why, if worth saying, Canon bodies, line 1"), "Gone.");
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Not saved: Needs words.",
      "Not saved: Needs words.",
      "Not saved: Needs words.",
    ]);
    expect(p.save).not.toHaveBeenCalled();
  });

  test("shows the file's row once it holds what the panel wrote", () => {
    const p = props();
    const view = render(createElement(Gear, p));
    type(screen.getByLabelText("Kind of gear"), "Bodies");
    view.rerender(createElement(Gear, { ...p, page: pageOf({ ...ROW, gear: "Bodies" }) }));
    view.rerender(createElement(Gear, { ...p, page: pageOf({ ...ROW, gear: "Cams" }) }));
    expect(screen.getByLabelText<HTMLInputElement>("Kind of gear").value).toBe("Cams");
  });

  test("a row changed outside shows, in place of edits held over the old one", () => {
    const p = props();
    const view = render(createElement(Gear, p));
    // Held, not written: the site would refuse it.
    type(screen.getByLabelText("Summary"), " ");
    expect(screen.getByRole("alert")).toBeTruthy();
    // An Undo in Changes, say, puts another row in the file.
    view.rerender(
      createElement(Gear, { ...p, page: pageOf({ ...ROW, gear: "Cams", summary: "Undone." }) }),
    );
    expect(screen.getByLabelText<HTMLInputElement>("Kind of gear").value).toBe("Cams");
    expect(screen.getByLabelText<HTMLInputElement>("Summary").value).toBe("Undone.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a thing with the names a camera writes can't lose its name unsaid", () => {
    const p = live({
      ...ROW,
      groups: { Editing: [{ Lightroom: { exif: ["Lightroom Classic"] } }] },
      past: [],
    });
    type(screen.getByLabelText("Name, Editing, line 1"), "");
    expect(screen.getByRole("alert").textContent).toBe("Not saved: Needs words.");
    expect(p.save).not.toHaveBeenCalled();
  });

  test("of a body with no such row is an empty one", () => {
    const p = props();
    render(createElement(Gear, { ...p, page: { ...p.page, doc: { title: "Toolkit" } } }));
    expect(screen.getByLabelText<HTMLInputElement>("Kind of gear").value).toBe("");
    cleanup();
    render(
      createElement(Gear, props({ gear: "X", summary: "Y.", groups: { A: "odd" }, past: "odd" })),
    );
    expect(screen.getByRole("group", { name: "A" })).toBeTruthy();
    cleanup();
    render(createElement(Gear, props("odd")));
    expect(screen.getByLabelText<HTMLInputElement>("Kind of gear").value).toBe("");
  });
});
