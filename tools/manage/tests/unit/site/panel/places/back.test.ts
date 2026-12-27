// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Where the focus goes back to once a place is set: now, and after the page is drawn again.
import { act, cleanup, render } from "@testing-library/react";
import { createElement, useRef } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { backFrom, giveBack, usePlaceBack } from "../../../../../src/site/panel/places/back.ts";
import { focusHeld } from "../../../../../src/site/panel/structure/kept.ts";

const BACK_MS = 10_000;

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  document.body.replaceChildren();
});

/** A page: two days, each with a Place button, and a picker's form after the second. */
const page = () => {
  document.body.innerHTML = `
    <button aria-label="Place">one</button>
    <button aria-label="Place">two</button>
    <button disabled>Off</button>
    <form><button>Set place</button></form>
    <button>After</button>`;
  const [one, two] = [...document.querySelectorAll<HTMLElement>('[aria-label="Place"]')];
  return {
    one: one as HTMLElement,
    two: two as HTMLElement,
    form: document.querySelector("form") as HTMLFormElement,
  };
};

/** A screen drawn again: the same two buttons, with the hook on its box. */
const Screen = ({ fields = false }: { fields?: boolean }) => {
  const ref = useRef<HTMLDivElement>(null);
  usePlaceBack(ref);
  return createElement(
    "div",
    // oxlint-disable-next-line react/refs -- handed to the element, as JSX's ref is
    { ref },
    createElement("button", { "aria-label": "Place" }, "one"),
    createElement("button", { "aria-label": "Place" }, "two"),
    fields ? createElement("input", { "aria-label": "Title", autoFocus: true }) : null,
  );
};

describe("the focus after a place is set", { tags: ["smoke"] }, () => {
  test("goes to the control that opened the picker, else the last one before it", () => {
    const { one, two, form } = page();
    expect(backFrom(form, one)).toBe(one);
    // An opener that went away with its menu, the page's body, or one in the picker itself.
    const gone = document.createElement("button");
    expect(backFrom(form, gone)).toBe(two);
    expect(backFrom(form, document.body)).toBe(two);
    expect(backFrom(form, form.querySelector("button"))).toBe(two);
    expect(backFrom(form, null)).toBe(two);
    two.remove();
    one.remove();
    expect(backFrom(form, null)).toBeUndefined();
  });

  test("is given back now, and again once the page is drawn anew", async () => {
    const { two } = page();
    giveBack(undefined);
    expect(focusHeld()).toBe(false);
    giveBack(two);
    await act(async () => {});
    expect(document.activeElement).toBe(two);
    // A screen's heading leaves the focus alone meanwhile.
    expect(focusHeld()).toBe(true);
    // The write redraws the page: the second Place button there takes the focus.
    document.body.replaceChildren();
    const view = render(createElement(Screen));
    const again = view.container.querySelectorAll("button")[1];
    expect(document.activeElement).toBe(again);
    view.rerender(createElement(Screen));
    expect(document.activeElement).toBe(again);
    // Taken once: the focus moved on stays where it went, however often the screen draws.
    const first = view.container.querySelectorAll("button")[0] as HTMLElement;
    first.focus();
    view.rerender(createElement(Screen));
    view.rerender(createElement(Screen));
    expect(document.activeElement).toBe(first);
  });

  test("a picker put away with nothing changed gives the focus back and keeps nothing", async () => {
    const { one } = page();
    giveBack(one, Date.now(), false);
    await act(async () => {});
    expect(document.activeElement).toBe(one);
    expect(sessionStorage.getItem("manage:kept:place-back")).toBeNull();
    expect(focusHeld()).toBe(false);
  });

  test("a control the picker sits inside counts as before it", () => {
    document.body.innerHTML = `<div role="button" aria-label="Day"><form><button>Set</button></form></div>`;
    const form = document.querySelector("form") as HTMLFormElement;
    expect(backFrom(form, null)?.getAttribute("aria-label")).toBe("Day");
  });

  test("with nowhere to keep it, the focus still goes back now", async () => {
    const { two } = page();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(() => giveBack(two)).not.toThrow();
    full.mockRestore();
    await act(async () => {});
    expect(document.activeElement).toBe(two);
  });

  test("a control that left the page is not focused now; a field being typed in keeps the focus", async () => {
    const { one } = page();
    giveBack(one);
    one.remove();
    await act(async () => {});
    expect(document.activeElement).toBe(document.body);
    document.body.replaceChildren();
    const view = render(createElement(Screen, { fields: true }));
    expect(document.activeElement).toBe(view.container.querySelector("input"));
  });

  test("nothing kept, a control no longer there, or one kept too long ago does nothing", () => {
    render(createElement(Screen));
    expect(document.activeElement).toBe(document.body);
    cleanup();
    const { two } = page();
    two.setAttribute("aria-label", "Shift");
    giveBack(two);
    document.body.replaceChildren();
    render(createElement(Screen));
    expect(document.activeElement).toBe(document.body);
    cleanup();
    const old = page();
    giveBack(old.one, Date.now() - BACK_MS - 1);
    document.body.replaceChildren();
    render(createElement(Screen));
    expect(document.activeElement).toBe(document.body);
    expect(sessionStorage.getItem("manage:kept:place-back")).toBeNull();
  });
});
