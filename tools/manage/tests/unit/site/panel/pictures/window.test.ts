// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A page of a long view: drawn while near the screen, else a stand-in as tall as it last was, or
// as its guess once it holds other rows.
import { act, cleanup, render } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Page } from "../../../../../src/site/panel/pictures/window.tsx";

type Seen = (entries: { isIntersecting: boolean }[]) => void;
let seen: Seen[] = [];

beforeEach(() => {
  seen = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(f: Seen) {
        seen.push(f);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly f: (e: unknown[]) => void;
      constructor(f: (e: unknown[]) => void) {
        this.f = f;
      }
      observe() {
        this.f([{ contentRect: { height: 300 } }]);
      }
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Tells the page how it stands against the screen, as the browser would. */
const tell = (...entries: boolean[]): void =>
  act(() => {
    for (const f of seen) f(entries.map((isIntersecting) => ({ isIntersecting })));
  });

/** A page with this guess of its height. */
const page = (guess: number) => h(Page, { guess, children: () => h("p", null, "rows") });

describe("a page of a long view", { tags: ["sanity"] }, () => {
  test("stands in at its last height, and at its guess once it holds other rows", () => {
    const view = render(page(100));
    const box = view.container.firstElementChild as HTMLElement;
    expect(box.dataset["page"]).toBe("empty");
    expect(box.style.height).toBe("100px");
    tell(true);
    expect(box.textContent).toBe("rows");
    // Off the screen again: as tall as it was drawn.
    tell(false);
    expect(box.style.height).toBe("300px");
    // Its rows change (a view switched, a filter set): the new guess, not the old size.
    view.rerender(page(40));
    expect(box.style.height).toBe("40px");
  });

  test("goes by the last of several changes told at once", () => {
    const view = render(h(Page, { guess: 100, children: () => h("p", null, "rows") }));
    const box = view.container.firstElementChild as HTMLElement;
    tell(false, true);
    expect(box.dataset["page"]).toBe("drawn");
    tell(true, false);
    expect(box.dataset["page"]).toBe("empty");
  });
});
