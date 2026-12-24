// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A new draft's facts still to fill in: a mark reads as nothing written, its field says so.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  fillAt,
  FillLine,
  FillMark,
  isMark,
  shownValue,
} from "../../../../../src/site/panel/fields/tofill.tsx";
import { TO_FILL } from "../../../../../src/site/panel/fields/words.ts";

afterEach(cleanup);

describe("to fill", { tags: ["sanity"] }, () => {
  test("a mark, or a list of them, reads as nothing written yet", () => {
    expect(isMark("[confirm the place]")).toBe(true);
    expect(isMark(["[confirm the titles]"])).toBe(true);
    expect(isMark([])).toBe(false);
    expect(isMark("Ushuaia [confirm the place]")).toBe(false);
    expect(shownValue("[confirm the place]")).toBe("");
    expect(shownValue(["[confirm the titles]"])).toEqual([]);
    expect(shownValue("Ushuaia")).toBe("Ushuaia");
    expect(fillAt([{ path: ["facts", "place"] }], ["facts", "place"])).toEqual({
      path: ["facts", "place"],
    });
    expect(fillAt([{ path: ["facts", "place"] }], ["facts"])).toBeUndefined();
    expect(fillAt(undefined, ["facts"])).toBeUndefined();
  });

  test("a field with nothing to fill draws as it is; the line counts what is left", () => {
    render(
      createElement(FillMark, {
        fill: undefined,
        label: "Place",
        save: vi.fn<(edits: readonly unknown[]) => void>(),
        children: "the field",
      }),
    );
    expect(screen.getByText("the field")).toBeTruthy();
    const { container } = render(createElement(FillLine, { toFill: [] }));
    expect(container.textContent).toBe("");
    expect(TO_FILL.line(2, 0)).toBe("2 facts to fill in before this draft can go live");
    expect(TO_FILL.line(0, 3)).toBe("3 guesses to keep or change before this draft can go live");
  });
});
