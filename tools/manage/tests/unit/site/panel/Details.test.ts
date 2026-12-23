// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Details row: title and summary, written after a pause, kept across a reload.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Details, PAUSE_MS } from "../../../../src/site/panel/Details.tsx";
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

  test("come back where the reload left them, writing words not written yet", () => {
    const p = props({ typing: { field: "summary", start: 1, end: 2, unsaved: "Ice!" } });
    render(createElement(Details, p));
    const summary = screen.getByLabelText<HTMLTextAreaElement>("Summary");
    expect(document.activeElement).toBe(summary);
    expect([summary.selectionStart, summary.selectionEnd]).toEqual([1, 2]);
    expect(summary.value).toBe("Ice!");
    expect(p.save).toHaveBeenCalledWith([{ path: ["summary"], value: "Ice!" }]);
  });

  test("written words come back focused without writing again", () => {
    const p = props({ typing: { field: "title", start: 0, end: 0 } });
    render(createElement(Details, p));
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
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
