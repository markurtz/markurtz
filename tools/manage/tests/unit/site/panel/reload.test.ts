// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The field being typed in, kept as the page goes and put back once the panel is drawn again.
import { afterEach, describe, expect, test, vi } from "vitest";
import { FIELD_KEY, HELD_KEYS, HOLD_MS, STOP_HOLDING } from "../../../../src/site/keys.ts";
import {
  type FieldPlace,
  fieldIn,
  isField,
  keepField,
  placeOf,
  putBack,
  readField,
  takeHeld,
} from "../../../../src/site/panel/reload.ts";

/** A panel's root with a screen of fields: a labeled input, an aria-labeled box, a named one. */
const drawn = (): { root: ShadowRoot; screen: HTMLElement } => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const screen = document.createElement("div");
  screen.className = "screen";
  root.append(screen);
  screen.innerHTML = `
    <label for="t">Title</label><input id="t" type="text" value="Coffee table">
    <textarea aria-label="Summary">Two tones.</textarea>
    <input name="yt" value="">
    <input type="checkbox" aria-label="Draft">`;
  return { root, screen };
};

const field = (root: ShadowRoot, selector: string): HTMLInputElement =>
  root.querySelector(selector) as HTMLInputElement;

const PLACE: FieldPlace = {
  address: "/a/",
  name: "Summary",
  nth: 0,
  index: 1,
  value: "Two tones.",
  start: 3,
  end: 3,
  lines: true,
  scroll: 0,
  at: 1000,
};

afterEach(() => {
  document.body.replaceChildren();
  sessionStorage.clear();
});

describe("a field's place", { tags: ["smoke"] }, () => {
  test("is a typed field's, by its label, aria-label or name", () => {
    const { root } = drawn();
    expect(isField(field(root, "#t"))).toBe(true);
    expect(isField(field(root, "textarea"))).toBe(true);
    expect(isField(field(root, "[type=checkbox]"))).toBe(false);
    expect(isField(null)).toBe(false);
    const named = ["#t", "textarea", "[name=yt]"].map((selector) => {
      field(root, selector).focus();
      return placeOf(root, "/a/", 5)?.name;
    });
    expect(named).toEqual(["Title", "Summary", "yt"]);
  });

  test("is taken from the focused field on the screen, with the caret and the scroll", () => {
    const { root, screen } = drawn();
    expect(placeOf(root, "/a/", 5)).toBeUndefined();
    const box = field(root, "textarea");
    box.focus();
    box.setSelectionRange(3, 5);
    screen.scrollTop = 40;
    expect(placeOf(root, "/a/", 5)).toEqual({
      ...PLACE,
      start: 3,
      end: 5,
      scroll: screen.scrollTop,
      at: 5,
    });
    // A focused choice (a box, a radio) is a place with nothing to type; a panel with no screen none.
    field(root, "[type=checkbox]").focus();
    expect(placeOf(root, "/a/", 5)).toMatchObject({ name: "Draft", choice: true, index: 3 });
    screen.remove();
    expect(placeOf(root, "/a/", 5)).toBeUndefined();
  });

  test("is kept as the page goes and read back on the same page, just after", () => {
    keepField(PLACE);
    expect(readField("/a/", sessionStorage, 1000 + HOLD_MS)).toEqual(PLACE);
    expect(readField("/b/", sessionStorage, 1000)).toBeUndefined();
    expect(readField("/a/", sessionStorage, 1001 + HOLD_MS)).toBeUndefined();
    keepField(undefined);
    expect(sessionStorage.getItem(FIELD_KEY)).toBeNull();
    expect(readField("/a/")).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, "{broken");
    expect(readField("/a/")).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, JSON.stringify({ ...PLACE, start: "3" }));
    expect(readField("/a/", sessionStorage, 1000)).toBeUndefined();
    sessionStorage.setItem(FIELD_KEY, "7");
    expect(readField("/a/", sessionStorage, 1000)).toBeUndefined();
  });

  test("finds its field by name, else by its place", () => {
    const { root, screen } = drawn();
    expect(fieldIn(root, PLACE)).toBe(field(root, "textarea"));
    expect(fieldIn(root, { ...PLACE, name: "Gone", index: 0 })).toBe(field(root, "#t"));
    expect(fieldIn(root, { ...PLACE, name: "Gone", index: 9 })).toBeUndefined();
    screen.remove();
    expect(fieldIn(root, PLACE)).toBeUndefined();
  });

  test("a choice is found by its name only, its group's with its own, and takes the focus back", () => {
    const { root, screen } = drawn();
    screen.insertAdjacentHTML(
      "beforeend",
      '<span role="radiogroup" aria-label="Kind"><label><input type="radio" name="k" value="app">App</label><label><input type="radio" name="k" value="tool">Tool</label></span>',
    );
    const tool = field(root, "[value=tool]");
    tool.focus();
    screen.scrollTop = 30;
    const place = placeOf(root, "/a/", 5) as FieldPlace;
    expect(place).toMatchObject({ name: "Kind: Tool", choice: true });
    // By its place alone, a screen still drawing might offer another field: not for a choice.
    expect(fieldIn(root, { ...place, name: "Kind: Gone" })).toBeUndefined();
    field(root, "#t").focus();
    expect(putBack(root, place, ["a"])).toBe(true);
    expect(root.activeElement).toBe(tool);
    expect(tool.checked).toBe(false);
  });

  test("tells apart fields of one name by their place among them", () => {
    const { root, screen } = drawn();
    screen.insertAdjacentHTML(
      "beforeend",
      '<input aria-label="Group name" value="Saws"><input aria-label="Group name" value="Clamps">',
    );
    const [first, second] = [
      ...root.querySelectorAll<HTMLInputElement>('[aria-label="Group name"]'),
    ];
    second?.focus();
    const place = placeOf(root, "/a/", 5);
    expect(place).toMatchObject({ name: "Group name", nth: 1 });
    expect(fieldIn(root, place as FieldPlace)).toBe(second);
    first?.focus();
    expect(fieldIn(root, placeOf(root, "/a/", 5) as FieldPlace)).toBe(first);
  });
});

describe("the held keys", { tags: ["smoke"] }, () => {
  test("are taken once, stopping the hold", () => {
    const stop = vi.fn<() => void>();
    const page: Record<string, unknown> = { [HELD_KEYS]: ["a", 3, "b"], [STOP_HOLDING]: stop };
    expect(takeHeld(page)).toEqual(["a", "b"]);
    expect(stop).toHaveBeenCalledOnce();
    expect(takeHeld(page)).toEqual([]);
    expect(takeHeld()).toEqual([]);
  });

  test("type at the caret: words, Enter in a box of lines, Backspace", () => {
    const { root } = drawn();
    const box = field(root, "textarea");
    /** Puts the box back as it was, and what it holds once the keys held are typed in. */
    const typed = (value: string, start: number, end: number, keys: readonly string[]) => {
      putBack(root, { ...PLACE, value, start, end }, keys);
      return box.value;
    };
    expect(typed("Two tones.", 3, 3, ["!", "Enter", "x", "Backspace"])).toBe("Two!\n tones.");
    expect(typed("Two!\n tones.", 0, 4, ["Backspace"])).toBe("\n tones.");
    expect(typed("\n tones.", 0, 0, ["Backspace"])).toBe("\n tones.");
    // Backspace takes a whole character, though it is two units long.
    expect(typed("Ice 🧊", 6, 6, ["Backspace"])).toBe("Ice ");
    const title = { ...PLACE, name: "Title", index: 0, value: "Coffee table", lines: false };
    putBack(root, { ...title, start: 6, end: 6 }, ["Enter", "s"]);
    expect(field(root, "#t").value).toBe("Coffees table");
  });
});

describe("putting the typing back", { tags: ["smoke"] }, () => {
  test("sets the words, the caret and the scroll, types the held keys, and tells React once", () => {
    const { root, screen } = drawn();
    const box = field(root, "textarea");
    const heard = vi.fn<() => void>();
    box.addEventListener("input", heard);
    expect(
      putBack(root, { ...PLACE, value: "Two tones and ice.", start: 9, end: 9, scroll: 12 }, ["!"]),
    ).toBe(true);
    expect(box.value).toBe("Two tones! and ice.");
    expect(root.activeElement).toBe(box);
    expect(box.selectionStart).toBe(10);
    expect(screen.scrollTop).toBe(12);
    expect(heard).toHaveBeenCalledOnce();
  });

  test("a field that refuses a caret set for it still gets its words, and React is told", () => {
    const { root } = drawn();
    const box = field(root, "textarea");
    // An email input, in a browser: typing goes in, a caret set from a script throws.
    box.setSelectionRange = () => {
      throw new DOMException("no selection", "InvalidStateError");
    };
    const heard = vi.fn<() => void>();
    box.addEventListener("input", heard);
    expect(putBack(root, { ...PLACE, value: "a@b.co", start: 6, end: 6 }, ["m"])).toBe(true);
    expect(box.value).toContain("a@b.co");
    expect(box.value).toContain("m");
    expect(heard).toHaveBeenCalledOnce();
  });

  test("leaves a field that holds the words already untouched, the caret kept in range", () => {
    const { root } = drawn();
    const box = field(root, "textarea");
    const heard = vi.fn<() => void>();
    box.addEventListener("input", heard);
    expect(putBack(root, { ...PLACE, start: 99, end: 99 }, [])).toBe(true);
    expect(box.value).toBe("Two tones.");
    expect(box.selectionStart).toBe(10);
    expect(heard).not.toHaveBeenCalled();
  });

  test("finds nothing to put back on a screen with no such field", () => {
    const { root, screen } = drawn();
    screen.replaceChildren();
    expect(putBack(root, PLACE, ["a"])).toBe(false);
  });
});
