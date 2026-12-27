// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Details row: title and summary, written after a pause, kept across a reload.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { KINDS } from "@markurtz/content/kinds";
import { Details, PAUSE_MS } from "../../../../src/site/panel/Details.tsx";
import { UnsavedContext } from "../../../../src/site/panel/unsaved.ts";
import { SUMMARY_SHOWN, WORDS } from "../../../../src/site/panel/words.ts";
import type { PageView } from "../../../../src/site/panel/api.ts";
import type { EditorProps } from "../../../../src/site/panel/registry.ts";

const PAGE: PageView = {
  address: "/a/",
  folder: "a",
  file: "a/page.yaml",
  stamp: "s1",
  title: "Antarctica",
  summary: "Ice.",
  doc: {},
  rows: [{ id: "details", kind: "details", text: "Antarctica" }],
};

const props = (over: Partial<EditorProps> = {}): EditorProps => ({
  page: PAGE,
  row: PAGE.rows[0] as EditorProps["row"],
  save: vi.fn<EditorProps["save"]>(),
  typing: undefined,
  onTyping: vi.fn<EditorProps["onTyping"]>(),
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the Details fields", { tags: ["smoke"] }, () => {
  test("show the page's words, with the summary's help", () => {
    render(createElement(Details, props()));
    expect(screen.getByLabelText<HTMLInputElement>("Title").value).toBe("Antarctica");
    const summary = screen.getByLabelText<HTMLTextAreaElement>("Summary");
    expect(summary.value).toBe("Ice.");
    expect(summary.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByLabelText("Title").hasAttribute("aria-describedby")).toBe(false);
  });

  test("a title past what a card holds says so, in amber words, as it is typed", () => {
    render(createElement(Details, props()));
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    fireEvent.change(title, { target: { value: `${"Drake Passage ".repeat(6)}` } });
    expect(screen.getByRole("status").textContent).toBe(WORDS.longTitle(83));
    expect(title.getAttribute("aria-describedby")).toMatch(/-long$/);
    fireEvent.change(title, { target: { value: "Drake" } });
    expect(screen.getByRole("status").textContent).toBe("");
    expect(title.hasAttribute("aria-describedby")).toBe(false);
  });

  test("write after a pause in typing, and keep the field while it waits", () => {
    const p = props();
    render(createElement(Details, p));
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    fireEvent.change(title, { target: { value: "Antarc" } });
    fireEvent.change(title, { target: { value: "Antarctic" } });
    expect(p.onTyping).toHaveBeenLastCalledWith(
      expect.objectContaining({ field: "title", unsaved: "Antarctic", kept: expect.any(Number) }),
    );
    expect(p.save).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenCalledOnce();
    expect(p.save).toHaveBeenCalledWith([{ path: ["title"], value: "Antarctic" }]);
    expect(p.onTyping).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ unsaved: expect.anything() }),
    );
  });

  test("follow the file when the field holds no words of its own, and keep them when it does", () => {
    const p = props();
    const view = render(createElement(Details, p));
    view.rerender(createElement(Details, { ...p, page: { ...PAGE, title: "South" } }));
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    expect(title.value).toBe("South");
    fireEvent.change(title, { target: { value: "Mine" } });
    view.rerender(createElement(Details, { ...p, page: { ...PAGE, title: "Theirs" } }));
    expect(title.value).toBe("Mine");
  });

  test("words the file doesn't hold once their write is over are told as not saved", () => {
    const p = props();
    const told = vi.fn<(form: string, n: number) => void>();
    const draw = (page: PageView) =>
      createElement(
        UnsavedContext.Provider,
        { value: told },
        createElement(Details, { ...p, page }),
      );
    const view = render(draw(PAGE));
    const count = (): number => [...new Map(told.mock.calls).values()].reduce((a, b) => a + b, 0);
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    // Still typing: the write is yet to come, so nothing is called unsaved.
    fireEvent.change(title, { target: { value: "Mine" } });
    expect(count()).toBe(0);
    // The write went and failed: the file still holds the old title, the field the new.
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenCalledOnce();
    expect(count()).toBe(1);
    // Written at last: the file holds the field's words.
    view.rerender(draw({ ...PAGE, title: "Mine" }));
    expect(count()).toBe(0);
  });

  test("come back after the reload with words not written yet, and write them", () => {
    const p = props({ typing: { field: "summary", start: 1, end: 2, unsaved: "Ice!" } });
    render(createElement(Details, p));
    const summary = screen.getByLabelText<HTMLTextAreaElement>("Summary");
    expect(summary.value).toBe("Ice!");
    expect(p.save).toHaveBeenCalledWith([{ path: ["summary"], value: "Ice!" }]);
    // The focus and the caret are the panel's to put back, if the field had them as the page went.
    expect(document.activeElement).not.toBe(summary);
  });

  test("words typed back to the file's own stay while they wait, whatever the file does", () => {
    const p = props();
    const view = render(createElement(Details, p));
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    fireEvent.change(title, { target: { value: "Drake" } });
    fireEvent.change(title, { target: { value: "Antarctica" } });
    // An earlier write lands: the file says something else, the field keeps what was typed.
    view.rerender(createElement(Details, { ...p, page: { ...PAGE, title: "Drake" } }));
    expect(title.value).toBe("Antarctica");
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["title"], value: "Antarctica" }]);
  });

  test("a field left has no caret to put back", () => {
    const p = props();
    render(createElement(Details, p));
    const title = screen.getByLabelText<HTMLInputElement>("Title");
    fireEvent.change(title, { target: { value: "Drake" } });
    fireEvent.blur(title);
    expect(p.save).toHaveBeenCalledOnce();
    expect(vi.mocked(p.onTyping).mock.lastCall).toEqual([undefined]);
  });

  test("written words come back without writing again", () => {
    const p = props({ typing: { field: "title", start: 0, end: 0 } });
    render(createElement(Details, p));
    expect(p.save).not.toHaveBeenCalled();
  });

  test("words typed inside the pause are written as the field is left, the screen goes or the page goes", () => {
    const p = props();
    const view = render(createElement(Details, p));
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "One" } });
    fireEvent.blur(title);
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["title"], value: "One" }]);
    fireEvent.change(title, { target: { value: "Two" } });
    act(() => {
      globalThis.dispatchEvent(new Event("pagehide"));
    });
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["title"], value: "Two" }]);
    fireEvent.change(title, { target: { value: "Three" } });
    view.unmount();
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["title"], value: "Three" }]);
    // Each once: the pause that was waiting writes nothing more.
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenCalledTimes(3);
    // Leaving with nothing pending writes nothing.
    render(createElement(Details, p)).unmount();
    expect(p.save).toHaveBeenCalledTimes(3);
  });
});

/** The help of the Summary field on a page of this kind, or nothing when it has no field. */
const helpOf = (kind: string | undefined, summary: string): string | null | undefined => {
  cleanup();
  const { kind: _, ...page } = PAGE;
  render(createElement(Details, props({ page: { ...page, summary, ...(kind ? { kind } : {}) } })));
  const field = screen.queryByLabelText("Summary");
  if (!field) return undefined;
  return document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent;
};

describe("the Summary field, by where the site shows a summary", { tags: ["sanity"] }, () => {
  test("says where each kind's summary shows, and is left out where it shows nowhere", () => {
    expect(helpOf(undefined, "")).toBe(WORDS.summaryHelp);
    expect(helpOf("about", "")).toBe(WORDS.summaryHelp);
    expect(helpOf("software", "")).toBe(SUMMARY_SHOWN["software"]);
    expect(helpOf("recipe", "")).toBeUndefined();
    // One written by hand stays in reach, saying the site doesn't show it.
    expect(helpOf("talk", "Words.")).toBe(WORDS.summaryNowhere);
  });

  test("names only kinds the site has", () => {
    const names = new Set(KINDS.map((k) => k.name));
    expect(Object.keys(SUMMARY_SHOWN).filter((k) => !names.has(k))).toEqual([]);
  });

  test("a recipe's Details has no Summary; a project's says where it shows", () => {
    const recipe = { ...PAGE, kind: "recipe", summary: "" };
    const view = render(createElement(Details, props({ page: recipe })));
    expect(screen.queryByLabelText("Summary")).toBeNull();
    expect(screen.getByLabelText("Title")).toBeTruthy();
    view.rerender(createElement(Details, props({ page: { ...PAGE, kind: "project" } })));
    expect(screen.getByText(SUMMARY_SHOWN["project"] as string)).toBeTruthy();
  });
});
