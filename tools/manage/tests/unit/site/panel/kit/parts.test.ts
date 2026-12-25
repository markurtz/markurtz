// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The kit every screen is drawn from: rows, cards, menus, hints, fill marks and picture states.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Icon, iconName } from "../../../../../src/site/panel/kit/icons.tsx";
import {
  Add,
  BackTo,
  Card,
  Chip,
  Fill,
  Group,
  Hint,
  hintAt,
  Lock,
  Menu,
  PictureState,
  Row,
  Seg,
  Thumbs,
  Tick,
  Tip,
} from "../../../../../src/site/panel/kit/parts.tsx";

afterEach(cleanup);

describe("icons", { tags: ["smoke"] }, () => {
  test("one set, old names mapped, an unknown name an info mark", () => {
    expect(iconName("search")).toBe("search");
    expect(iconName("chevron-down")).toBe("down");
    expect(iconName("nothing-like-it")).toBe("info");
    const { container } = render(h(Icon, { name: "up", flip: true }));
    expect(container.querySelector("svg")?.getAttribute("class")).toBe("ic flip");
  });
});

describe("rows, groups and cards", { tags: ["smoke"] }, () => {
  test("a group names its run; a row opens, or links out; the one stepped back from takes the focus", () => {
    const onOpen = vi.fn<() => void>();
    const onAdd = vi.fn<() => void>();
    render(
      h(
        Group,
        { label: "Top", action: h(Add, { label: "Add a section", onClick: onAdd }) },
        h(Row, {
          icon: "text",
          label: "Text",
          preview: "Words",
          onOpen,
          current: true,
          failed: true,
        }),
        h(Row, { icon: "link", label: "Site", href: "/x/", sub: true, marks: h("i", null, "pin") }),
      ),
    );
    const group = screen.getByRole("region", { name: "Top" });
    const open = within(group).getByRole("button", { name: /Text/ });
    expect(document.activeElement).toBe(open);
    expect(open.hasAttribute("data-failed")).toBe(true);
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Site/ }).getAttribute("href")).toBe("/x/");
    fireEvent.click(screen.getByRole("button", { name: "Add a section" }));
    expect(onAdd).toHaveBeenCalled();
  });

  test("a card opens from its title, has a menu or a lock, and the rest card is quieter", () => {
    const onOpen = vi.fn<() => void>();
    const { rerender } = render(
      h(Card, { title: "Day one", meta: "3 rows", onOpen, current: true, failed: true }, "inside"),
    );
    const title = screen.getByRole("button", { name: "Day one" });
    expect(document.activeElement).toBe(title);
    expect(title.hasAttribute("data-failed")).toBe(true);
    fireEvent.click(title);
    expect(onOpen).toHaveBeenCalled();
    rerender(h(Card, { title: "Everything else", locked: "Always last", rest: true }));
    expect(screen.getByRole("article").className).toBe("k-card rest");
    // A part always there opens and edits: a tack marks it, not the lock of what can't change.
    const mark = screen.getByRole("button", { name: "Always last" }).querySelector("svg");
    const { container } = render(h(Icon, { name: "tack" }));
    expect(mark?.innerHTML).toBe(container.querySelector("svg")?.innerHTML);
  });
});

/** A card menu with one plain, one disabled and one danger item. */
const draw = () => {
  const up = vi.fn<() => void>();
  const down = vi.fn<() => void>();
  render(
    h(Menu, {
      label: "Day one: more",
      items: [
        { label: "Move up", icon: "up", onPick: up },
        { label: "Move down", icon: "down", onPick: down, disabled: true },
        { label: "Remove", onPick: () => undefined, danger: true },
      ],
    }),
  );
  return { up, down, button: screen.getByRole("button", { name: "Day one: more" }) };
};

describe("a card's menu", { tags: ["smoke"] }, () => {
  test("opens on a click or the down arrow; the arrows, Home and End move; Escape gives the focus back", () => {
    const { button } = draw();
    fireEvent.keyDown(button, { key: "x" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(button, { key: "ArrowDown" });
    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    expect(items[1]?.hasAttribute("disabled")).toBe(true);
    expect(items[2]?.hasAttribute("data-danger")).toBe(true);

    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document.activeElement as Element, { key: "End" });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document.activeElement as Element, { key: "a" });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test("an item picked closes it; Tab and a press outside close it too", () => {
    const { up, button } = draw();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    expect(up).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

/** The words a hint shows now. */
const shown = () => document.querySelector(".k-tooltip")?.textContent;

describe("hints", { tags: ["smoke"] }, () => {
  test("show on hover, focus or a tap; Escape and leaving hide them; the words are the name", () => {
    const outside = vi.fn<(e: KeyboardEvent) => void>();
    document.addEventListener("keydown", outside);
    render(h(Hint, { text: "Every album has this part", children: "?" }));
    const button = screen.getByRole("button", { name: "Every album has this part" });
    fireEvent.mouseEnter(button);
    expect(shown()).toBe("Every album has this part");
    fireEvent.mouseLeave(button);
    expect(shown()).toBeUndefined();
    fireEvent.focus(button);
    expect(shown()).toBeDefined();
    // Escape hides the words, and goes no further while they showed.
    fireEvent.keyDown(button, { key: "Escape" });
    expect(shown()).toBeUndefined();
    expect(outside).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(outside).toHaveBeenCalled();
    fireEvent.click(button);
    expect(shown()).toBeDefined();
    fireEvent.blur(button);
    expect(shown()).toBeUndefined();
    document.removeEventListener("keydown", outside);
  });

  test("draw in the top layer where the browser has one, placed by their icon", () => {
    const opened: HTMLElement[] = [];
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    proto["showPopover"] = function (this: HTMLElement) {
      opened.push(this);
      this.dataset["open"] = "";
    };
    try {
      render(h(Hint, { text: "Every album has this part", children: "?" }));
      const button = screen.getByRole("button", { name: "Every album has this part" });
      fireEvent.mouseEnter(button);
      const words = document.querySelector(".k-tooltip") as HTMLElement;
      expect(words.getAttribute("popover")).toBe("manual");
      expect(opened).toEqual([words]);
      expect(words.style.top).toMatch(/px$/);
      // A scroll anywhere moves it with its icon.
      fireEvent.scroll(window);
      expect(words.style.left).toMatch(/px$/);
      fireEvent.mouseLeave(button);
      expect(document.querySelector(".k-tooltip")).toBeNull();
    } finally {
      delete proto["showPopover"];
    }
  });

  test("go under their icon, over it near the window's foot, never past its edges", () => {
    const view = { width: 800, height: 600 };
    const words = { width: 200, height: 40 };
    // Under, right edges in line.
    expect(hintAt({ top: 100, bottom: 124, left: 400, right: 424 }, words, view)).toEqual({
      top: 128,
      left: 224,
    });
    // Over, where the window has no room below.
    expect(hintAt({ top: 570, bottom: 594, left: 400, right: 424 }, words, view).top).toBe(526);
    // Kept in from the left and right edges.
    expect(hintAt({ top: 100, bottom: 124, left: 0, right: 24 }, words, view).left).toBe(8);
    expect(hintAt({ top: 100, bottom: 124, left: 790, right: 900 }, words, view).left).toBe(592);
    // No room either way: under it.
    expect(
      hintAt({ top: 20, bottom: 44, left: 400, right: 424 }, words, { ...view, height: 60 }).top,
    ).toBe(48);
  });

  test("a lock, a tip and a picture's states say their words", () => {
    render(
      h(
        "div",
        null,
        h(Lock, { why: "Always here" }),
        h(Tip, { text: "Order comes from the sort" }),
        h(PictureState, { at: "mac", sync: "blocked", why: "needs alt text" }),
        h(PictureState, { at: "both" }),
      ),
    );
    for (const name of [
      "Always here",
      "Order comes from the sort",
      "On this Mac only",
      "Blocked: needs alt text",
      "On this Mac and the site",
    ])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });
});

describe("fill marks and ticks", { tags: ["smoke"] }, () => {
  test("plain, filled for you, a best guess to accept, and needed", () => {
    const onAccept = vi.fn<() => void>();
    render(
      h(
        "div",
        null,
        h(Fill, { value: "Typed", how: "typed" }),
        h(Fill, { value: "Ushuaia", how: "auto", why: "From the camera's GPS" }),
        h(Fill, {
          value: "Petermann",
          how: "guess",
          why: "3 pictures near it",
          onAccept,
          label: "Place",
        }),
        h(Fill, { how: "need", label: "Alt text" }),
        h(Fill, { value: "x", how: "auto" }),
      ),
    );
    expect(screen.getByText("Typed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "From the camera's GPS" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Best guess: 3 pictures near it" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept Place" }));
    expect(onAccept).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Alt text needed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filled for you" })).toBeTruthy();
  });

  test("a tick goes on or off, and one with no change to make can't be ticked", () => {
    const onChange = vi.fn<(on: boolean) => void>();
    render(
      h(
        "div",
        null,
        h(Tick, { on: false, label: "IMG_1", onChange }),
        h(Tick, { on: true, label: "IMG_2" }),
      ),
    );
    // The check is drawn only in a ticked box, so high contrast can't show one in an unticked.
    expect(
      ["IMG_1", "IMG_2"].map(
        (name) =>
          screen.getByRole("checkbox", { name }).parentElement?.querySelectorAll("svg").length,
      ),
    ).toEqual([0, 1]);
    fireEvent.click(screen.getByRole("checkbox", { name: "IMG_1" }));
    expect(onChange).toHaveBeenCalledWith(true);
    expect((screen.getByRole("checkbox", { name: "IMG_2" }) as HTMLInputElement).disabled).toBe(
      true,
    );
  });
});

describe("choices, chips, thumbnails and Back", { tags: ["smoke"] }, () => {
  test("a segmented choice, a chip taken off, thumbnails with the rest counted, and Back", () => {
    const onChange = vi.fn<(v: string) => void>();
    const onRemove = vi.fn<() => void>();
    const onBack = vi.fn<() => void>();
    render(
      h(
        "div",
        null,
        h(Seg, {
          label: "Kind",
          value: "library",
          onChange,
          options: [
            { value: "library", label: "Library" },
            { value: "tool", label: "Tool", icon: "gear" },
          ],
        }),
        h(Chip, { icon: "clock", on: true, onRemove, children: "Dec 24" }),
        h(Chip, { children: "Plain" }),
        h(Thumbs, { srcs: ["/a.jpg", "/b.jpg"], total: 5, size: "md" }),
        h(Thumbs, { srcs: ["/c.jpg"] }),
        h(BackTo, { to: "Antarctica", onBack }),
      ),
    );
    const group = screen.getByRole("radiogroup", { name: "Kind" });
    expect(
      (within(group).getByRole("radio", { name: "Library" }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(within(group).getByRole("radio", { name: /Tool/ }));
    expect(onChange).toHaveBeenCalledWith("tool");
    fireEvent.click(screen.getByRole("button", { name: "Take off Dec 24" }));
    expect(onRemove).toHaveBeenCalled();
    expect(screen.getByText("+3")).toBeTruthy();
    expect(screen.queryByText("+0")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    expect(onBack).toHaveBeenCalled();
  });
});
