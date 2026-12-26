// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A typed field: its words follow the file until it holds words of its own, and it comes back
// where the site's reload left it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PAUSE_MS, Typed, TypingContext } from "../../../../../src/site/panel/fields/typed.tsx";
import type { Typing } from "../../../../../src/site/panel/state.ts";

/** Draws one typed field, with the field being typed in before the reload. */
const draw = (value: string, typing?: Typing) => {
  const commit = vi.fn<(words: string) => void>();
  const onTyping = vi.fn<(t: Typing | undefined) => void>();
  const el = (v: string) =>
    createElement(
      TypingContext.Provider,
      { value: { typing, onTyping } },
      createElement(Typed, { field: "venue", value: v, commit, "aria-label": "Venue" }),
    );
  const view = render(el(value));
  return { commit, onTyping, redraw: (v: string) => view.rerender(el(v)) };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a typed field", { tags: ["smoke"] }, () => {
  test("follows the file while it holds no words of its own, and keeps them when it does", () => {
    const { redraw } = draw("Ames");
    const box = screen.getByLabelText<HTMLInputElement>("Venue");
    redraw("Boone");
    expect(box.value).toBe("Boone");
    fireEvent.change(box, { target: { value: "Mine" } });
    redraw("Theirs");
    expect(box.value).toBe("Mine");
  });

  test("keeps words typed back to the file's own while they wait, whatever the file does", () => {
    const { commit, redraw } = draw("Ames");
    const box = screen.getByLabelText<HTMLInputElement>("Venue");
    fireEvent.change(box, { target: { value: "Boone" } });
    fireEvent.change(box, { target: { value: "Ames" } });
    // An earlier write lands: the file says something else, the field keeps what was typed.
    redraw("Boone");
    expect(box.value).toBe("Ames");
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(commit).toHaveBeenLastCalledWith("Ames");
    // Handed on, the field follows the file again.
    redraw("Ames");
    redraw("Cedar");
    expect(box.value).toBe("Cedar");
  });

  test("comes back focused where the reload left it, writing words not written yet", () => {
    const { commit } = draw("Ames", { field: "venue", start: 1, end: 3, unsaved: "Ames!" });
    const box = screen.getByLabelText<HTMLInputElement>("Venue");
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([1, 3]);
    expect(commit).toHaveBeenCalledWith("Ames!");
  });

  test("written words come back without writing again, and another field's are left alone", () => {
    const { commit } = draw("Ames", { field: "venue", start: 0, end: 0, unsaved: "Ames" });
    expect(commit).not.toHaveBeenCalled();
    cleanup();
    draw("Ames", { field: "other", start: 0, end: 0 });
    expect(document.activeElement).not.toBe(screen.getByLabelText("Venue"));
  });

  test("hands its words on after a pause, once", () => {
    const { commit, onTyping } = draw("Ames");
    fireEvent.change(screen.getByLabelText("Venue"), { target: { value: "Amesx" } });
    expect(onTyping).toHaveBeenLastCalledWith(expect.objectContaining({ unsaved: "Amesx" }));
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(commit).toHaveBeenCalledExactlyOnceWith("Amesx");
    fireEvent.blur(screen.getByLabelText("Venue"));
    expect(commit).toHaveBeenCalledOnce();
  });

  test("outside a panel types on its own, and over lines with rows", () => {
    const commit = vi.fn<(words: string) => void>();
    render(createElement(Typed, { field: "x", value: "", commit, rows: 3, "aria-label": "X" }));
    const box = screen.getByLabelText("X");
    expect(box.tagName).toBe("TEXTAREA");
    fireEvent.change(box, { target: { value: "a" } });
    fireEvent.blur(box);
    expect(commit).toHaveBeenCalledWith("a");
  });
});
