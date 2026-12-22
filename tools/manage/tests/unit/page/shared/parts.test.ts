// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The shared parts: pop-overs and menus (one open at a time), hover tips and names cut short,
// dialogs and side panels, fields, switches, chips, progress bars and empty states.
import { act, fireEvent, screen } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeAll, describe, expect, onTestFinished, test, vi } from "vitest";
import { RemovableChip, ToggleChip } from "../../../../src/page/shared/Chip.tsx";
import { Dialog, SidePanel } from "../../../../src/page/shared/Dialog.tsx";
import { Empty } from "../../../../src/page/shared/Empty.tsx";
import { Field, Switch } from "../../../../src/page/shared/Field.tsx";
import { closeLayers } from "../../../../src/page/shared/layer.ts";
import { DIVIDER, keysOf, type MenuItem, MenuButton } from "../../../../src/page/shared/Menu.tsx";
import { placeBy, Popover, usePopover } from "../../../../src/page/shared/Popover.tsx";
import { countText, Progress } from "../../../../src/page/shared/Progress.tsx";
import {
  cutShort,
  IconButton,
  nudgeOf,
  TIP_MS,
  tipAt,
  Truncate,
} from "../../../../src/page/shared/Tip.tsx";
import { held } from "../../../../src/page/shell/keys.ts";
import { show, tidyPage } from "../../../helpers/page.ts";

/** Opens a dialog, as jsdom can't. */
function showModal(this: HTMLDialogElement): void {
  this.open = true;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = showModal;
});

/** Presses a key where focus is. */
const key = (k: string): boolean =>
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: k });

/** A button at a 1032px window's right side, and a tip centered on it running past. */
function edgeRect(this: HTMLElement): DOMRect {
  return this.getAttribute("role") === "tooltip"
    ? DOMRect.fromRect({ x: 954, y: 10, width: 130, height: 20 })
    : DOMRect.fromRect({ x: 1004, y: 60, width: 28, height: 28 });
}

/** An action that does nothing. */
const nothingToDo = (): void => undefined;

/** A switch that keeps its own state. */
const Toggle = () => {
  const [on, setOn] = useState(false);
  return createElement(Switch, {
    label: "Include subfolders",
    help: "Pictures in folders inside it.",
    checked: on,
    onChange: setOn,
  });
};

afterEach(() => {
  vi.useRealTimers();
  tidyPage();
});

/** A button that opens a pop-over with a field and a button in it. */
const Opener = ({ name }: { readonly name: string }) => {
  const pop = usePopover();
  return createElement(
    "div",
    null,
    createElement("button", { type: "button", ...pop.button }, name),
    pop.open &&
      createElement(
        Popover,
        { anchor: pop.anchor, label: `${name} box`, onClose: pop.close, align: "end" },
        createElement("input", { "aria-label": `${name} field` }),
      ),
  );
};

describe("placing a pop-over", { tags: ["smoke"] }, () => {
  const view = { width: 1000, height: 800 };
  test("under its button, lined up with its start or end, kept inside the window", () => {
    expect(placeBy({ left: 100, right: 180, top: 40, bottom: 70 }, 320, view)).toEqual({
      left: 100,
      top: 76,
      maxHeight: 718,
    });
    expect(placeBy({ left: 900, right: 980, top: 40, bottom: 70 }, 320, view, "end")).toEqual({
      left: 660,
      top: 76,
      maxHeight: 718,
    });
    // Too far right, or left: moved in.
    expect(placeBy({ left: 900, right: 980, top: 40, bottom: 70 }, 320, view).left).toBe(674);
    expect(placeBy({ left: 0, right: 80, top: 40, bottom: 70 }, 320, view, "end").left).toBe(6);
  });

  test("above its button when the room under it is short and above is more", () => {
    expect(placeBy({ left: 100, right: 180, top: 700, bottom: 730 }, 320, view)).toEqual({
      left: 100,
      bottom: 106,
      maxHeight: 688,
    });
  });
});

describe("pop-overs", { tags: ["smoke"] }, () => {
  test("open from their button, one at a time; Esc, a click outside or the button close", () => {
    show(
      createElement(
        "div",
        null,
        createElement(Opener, { name: "One" }),
        createElement(Opener, { name: "Two" }),
      ),
    );
    const one = screen.getByRole("button", { name: "One" });
    fireEvent.click(one);
    expect(one.getAttribute("aria-expanded")).toBe("true");
    // The first field takes the keys, and the window's keys wait.
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "One field" }));
    expect(held()).toBe(true);
    // A press inside stays open.
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "One field" }));
    expect(screen.getByRole("dialog", { name: "One box" })).toBeTruthy();
    // Another opening closes it.
    fireEvent.click(screen.getByRole("button", { name: "Two" }));
    expect(screen.queryByRole("dialog", { name: "One box" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Two box" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByRole("dialog", { name: "Two box" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Two box" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Two" }));
    expect(held()).toBe(false);
    fireEvent.click(one);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "One box" })).toBeNull();
    fireEvent.click(one);
    fireEvent.click(one);
    expect(screen.queryByRole("dialog", { name: "One box" })).toBeNull();
    // A resize places it again; closing them all closes it.
    fireEvent.click(one);
    act(() => {
      globalThis.dispatchEvent(new Event("resize"));
    });
    act(() => closeLayers());
    expect(screen.queryByRole("dialog", { name: "One box" })).toBeNull();
    act(() => closeLayers());
  });
});

/** A pop-over whose rows each have a menu, as the album switcher's do. */
const Switcher = () => {
  const pop = usePopover();
  return createElement(
    "div",
    null,
    createElement("button", { type: "button", ...pop.button }, "Albums"),
    pop.open &&
      createElement(
        Popover,
        { anchor: pop.anchor, label: "Albums box", onClose: pop.close },
        createElement(MenuButton, {
          label: "Trip actions",
          items: [{ label: "Rename", onSelect: () => undefined }],
        }),
        createElement(MenuButton, {
          label: "Cruise actions",
          items: [{ label: "Delete", onSelect: () => undefined }],
        }),
      ),
  );
};

describe("pop-overs inside pop-overs", { tags: ["smoke"] }, () => {
  test("a menu opens inside one and keeps it open; Esc closes the top one only", () => {
    show(
      createElement("div", null, createElement(Switcher), createElement(Opener, { name: "Other" })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Albums" }));
    fireEvent.click(screen.getByRole("button", { name: "Trip actions" }));
    expect(screen.getByRole("dialog", { name: "Albums box" })).toBeTruthy();
    expect(screen.getByRole("menu", { name: "Trip actions" })).toBeTruthy();
    // A press in the menu is inside the switcher too.
    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "Rename" }));
    expect(screen.getByRole("dialog", { name: "Albums box" })).toBeTruthy();
    // A sibling's menu closes this one, not the switcher.
    fireEvent.click(screen.getByRole("button", { name: "Cruise actions" }));
    expect(screen.queryByRole("menu", { name: "Trip actions" })).toBeNull();
    expect(screen.getByRole("menu", { name: "Cruise actions" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Cruise actions" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Albums box" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Albums box" })).toBeNull();
    // Another pop-over opening closes the switcher and its menu together.
    fireEvent.click(screen.getByRole("button", { name: "Albums" }));
    fireEvent.click(screen.getByRole("button", { name: "Trip actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    expect(screen.queryByRole("dialog", { name: "Albums box" })).toBeNull();
    expect(screen.queryByRole("menu", { name: "Trip actions" })).toBeNull();
    // A press outside both closes both.
    fireEvent.click(screen.getByRole("button", { name: "Albums" }));
    fireEvent.click(screen.getByRole("button", { name: "Trip actions" }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Albums box" })).toBeNull();
    expect(screen.queryByRole("menu", { name: "Trip actions" })).toBeNull();
  });
});

describe("pop-overs and scrolling", { tags: ["smoke"] }, () => {
  test("follow their button as what holds it scrolls, and close once it is out of sight", () => {
    show(createElement("div", { className: "scroller" }, createElement(Opener, { name: "Row" })));
    const scroller = document.querySelector(".scroller") as HTMLElement;
    const row = screen.getByRole("button", { name: "Row" });
    let top = 100;
    row.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: top, width: 80, height: 20 });
    scroller.getBoundingClientRect = () =>
      DOMRect.fromRect({ x: 0, y: 50, width: 300, height: 300 });
    fireEvent.click(row);
    const box = screen.getByRole("dialog", { name: "Row box" });
    expect(box.style.top).toBe("126px");
    top = 200;
    fireEvent.scroll(scroller);
    expect(box.style.top).toBe("226px");
    // A scroll inside the pop-over, or of the page, leaves it be.
    fireEvent.scroll(screen.getByRole("textbox", { name: "Row field" }));
    fireEvent.scroll(document);
    expect(screen.getByRole("dialog", { name: "Row box" })).toBeTruthy();
    top = 10;
    fireEvent.scroll(scroller);
    expect(screen.queryByRole("dialog", { name: "Row box" })).toBeNull();
  });
});

describe("menus", { tags: ["smoke"] }, () => {
  test("list actions with help lines; the arrows move, a click runs one and closes", () => {
    const ran: string[] = [];
    const item = (label: string, more: Partial<MenuItem> = {}): MenuItem => ({
      label,
      onSelect: () => ran.push(label),
      ...more,
    });
    show(
      createElement(
        MenuButton,
        {
          label: "Album actions",
          items: [
            item("Rename", { help: "Changes its name on the site." }),
            item("Publish", { checked: false }),
            DIVIDER,
            item("Archive", { disabled: true }),
            item("Delete", { danger: true }),
          ],
        },
        createElement("span", null, "⋯"),
      ),
    );
    const button = screen.getByRole("button", { name: "Album actions" });
    fireEvent.click(button);
    const menu = screen.getByRole("menu", { name: "Album actions" });
    const rename = screen.getByRole("menuitem", { name: "Rename" });
    expect(rename.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Changes its name on the site.")).toBeTruthy();
    expect(
      screen.getByRole("menuitemradio", { name: "Publish" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByRole("menuitem", { name: "Delete" }).className).toBe("menu-item danger");
    expect(document.activeElement).toBe(rename);
    key("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Publish");
    key("ArrowDown");
    // Disabled items are passed over.
    expect(document.activeElement?.textContent).toBe("Delete");
    key("ArrowDown");
    expect(document.activeElement).toBe(rename);
    key("ArrowUp");
    expect(document.activeElement?.textContent).toBe("Delete");
    key("Home");
    expect(document.activeElement).toBe(rename);
    key("End");
    expect(document.activeElement?.textContent).toBe("Delete");
    key("x");
    expect(document.activeElement?.textContent).toBe("Delete");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(ran).toEqual(["Delete"]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(menu.isConnected).toBe(false);
  });

  test("keys its entries apart, even two with one label", () => {
    expect(
      keysOf([
        { label: "Open", onSelect: nothingToDo },
        DIVIDER,
        { label: "Open", onSelect: nothingToDo },
        DIVIDER,
        DIVIDER,
      ]),
    ).toEqual(["Open", "after-Open", "Open#2", "after-Open#2", "after-"]);
  });

  test("a menu whose button says its name in words", () => {
    show(createElement(MenuButton, { label: "Tools", items: [] }, "Tools"));
    expect(screen.getByRole("button", { name: "Tools" }).hasAttribute("aria-label")).toBe(false);
  });
});

describe("tips", { tags: ["smoke"] }, () => {
  test("go over their element, or under it at the window's top, kept inside", () => {
    expect(tipAt({ left: 100, width: 40, top: 200, bottom: 230 }, 1000)).toMatchObject({
      left: 120,
    });
    expect(tipAt({ left: 980, width: 40, top: 10, bottom: 30 }, 1000)).toEqual({
      left: 992,
      top: 36,
    });
  });

  test("near the window's side, move in by what runs out", () => {
    expect(nudgeOf({ left: 950, right: 1040 }, 1000)).toBe(-48);
    expect(nudgeOf({ left: -20, right: 70 }, 1000)).toBe(28);
    expect(nudgeOf({ left: 100, right: 190 }, 1000)).toBe(0);
  });

  test("a tip at the window's right side is moved in, whole", () => {
    const was = HTMLElement.prototype.getBoundingClientRect;
    const wide = globalThis.innerWidth;
    onTestFinished(() => {
      HTMLElement.prototype.getBoundingClientRect = was;
      Object.defineProperty(globalThis, "innerWidth", { value: wide, configurable: true });
    });
    // The button at the right side; its tip, centered on it, would run 60px past the window.
    HTMLElement.prototype.getBoundingClientRect = edgeRect;
    Object.defineProperty(globalThis, "innerWidth", { value: 1032, configurable: true });
    show(createElement(IconButton, { label: "Keyboard shortcuts" }, "?"));
    const button = screen.getByRole("button", { name: "Keyboard shortcuts" });
    act(() => button.focus());
    expect(screen.getByRole("tooltip").style.left).toBe(`${1018 - 60}px`);
    act(() => button.blur());
  });

  test("an icon button's name shows a moment after the pointer rests, at once by keyboard", () => {
    vi.useFakeTimers();
    const heard: string[] = [];
    show(
      createElement(
        IconButton,
        {
          label: "Close",
          onClick: () => undefined,
          onPointerEnter: () => heard.push("enter"),
          onPointerLeave: () => heard.push("leave"),
          onFocus: () => heard.push("focus"),
          onBlur: () => heard.push("blur"),
        },
        "×",
      ),
    );
    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.pointerEnter(close);
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(TIP_MS));
    expect(screen.getByRole("tooltip").textContent).toBe("Close");
    expect(close.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
    fireEvent.pointerLeave(close);
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => close.focus());
    expect(screen.getByRole("tooltip")).toBeTruthy();
    act(() => close.blur());
    expect(screen.queryByRole("tooltip")).toBeNull();
    // The caller's own handlers still run.
    expect(heard).toEqual(["enter", "leave", "focus", "blur"]);
  });

  test("a name cut short shows its full text in a tip, and takes the keys while it is", () => {
    show(createElement(Truncate, { text: "A very long album name", className: "title" }));
    const name = screen.getByText("A very long album name");
    expect(name.className).toBe("truncate title");
    expect(name.hasAttribute("tabindex")).toBe(false);
    Object.defineProperty(name, "scrollWidth", { value: 300, configurable: true });
    Object.defineProperty(name, "clientWidth", { value: 100, configurable: true });
    expect(cutShort(name)).toBe(true);
    act(() => {
      globalThis.dispatchEvent(new Event("resize"));
    });
    expect(name.tabIndex).toBe(0);
    act(() => name.focus());
    expect(screen.getByRole("tooltip").textContent).toBe("A very long album name");
    act(() => name.blur());
    // Wide enough again: no longer a stop for the keys, and no tip.
    Object.defineProperty(name, "scrollWidth", { value: 100, configurable: true });
    act(() => {
      globalThis.dispatchEvent(new Event("resize"));
    });
    expect(name.hasAttribute("tabindex")).toBe(false);
  });

  test("a name inside a button shows its tip as the button takes the keys", () => {
    show(
      createElement(
        "button",
        { type: "button" },
        createElement(Truncate, { text: "Silence at the Bottom of the World" }),
      ),
    );
    const name = screen.getByText("Silence at the Bottom of the World");
    Object.defineProperty(name, "scrollWidth", { value: 300 });
    Object.defineProperty(name, "clientWidth", { value: 100 });
    const button = screen.getByRole("button");
    act(() => button.focus());
    expect(screen.getByRole("tooltip").textContent).toBe("Silence at the Bottom of the World");
    expect(name.hasAttribute("tabindex")).toBe(false);
    act(() => button.blur());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

describe("dialogs and side panels", { tags: ["smoke"] }, () => {
  test("close any pop-over as they open; a click outside or × closes them", () => {
    const closed = vi.fn<() => void>();
    const Both = () => {
      const [panel, setPanel] = useState(false);
      return createElement(
        "div",
        null,
        createElement(Opener, { name: "One" }),
        createElement("button", { type: "button", onClick: () => setPanel(true) }, "Panel"),
        panel && createElement(SidePanel, { label: "History", onClose: closed }, "Entries"),
      );
    };
    show(createElement(Both));
    fireEvent.click(screen.getByRole("button", { name: "One" }));
    fireEvent.click(screen.getByRole("button", { name: "Panel" }));
    expect(screen.queryByRole("dialog", { name: "One box" })).toBeNull();
    const panel = screen.getByRole("dialog", { name: "History" });
    expect(panel.className).toBe("side-panel");
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
      left: 600,
      right: 1000,
      top: 0,
      bottom: 800,
    } as DOMRect);
    // A click inside its box, or on what it holds, keeps it.
    fireEvent.click(panel, { clientX: 700, clientY: 100 });
    fireEvent.click(screen.getByText("Entries"));
    expect(closed).not.toHaveBeenCalled();
    fireEvent.click(panel, { clientX: 100, clientY: 100 });
    expect(closed).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(closed).toHaveBeenCalledTimes(2);
  });

  test("tips and menus inside a side panel draw in its box, so they show over it", () => {
    vi.useFakeTimers();
    show(
      createElement(
        SidePanel,
        { label: "History", onClose: () => undefined },
        createElement(MenuButton, {
          label: "Entry actions",
          items: [{ label: "Undo", onSelect: () => undefined }],
        }),
      ),
    );
    const panel = screen.getByRole("dialog", { name: "History" });
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Close" }));
    act(() => vi.advanceTimersByTime(TIP_MS));
    expect(screen.getByRole("tooltip").closest("dialog")).toBe(panel);
    fireEvent.click(screen.getByRole("button", { name: "Entry actions" }));
    expect(screen.getByRole("menu", { name: "Entry actions" }).closest("dialog")).toBe(panel);
  });

  test("a dialog closes on its own close, as Esc sends it", () => {
    const closed = vi.fn<() => void>();
    show(createElement(Dialog, { label: "Rename", className: "rename", onClose: closed }, "Name"));
    fireEvent(screen.getByRole("dialog", { name: "Rename" }), new Event("close"));
    expect(closed).toHaveBeenCalled();
  });
});

describe("form parts", { tags: ["smoke"] }, () => {
  test("a field names its box, with its help and what is wrong read as its description", () => {
    show(
      createElement(
        "div",
        null,
        createElement(Field, {
          label: "Summary",
          help: "One sentence on the site.",
          error: "Too long.",
          control: (ids) => createElement("input", ids),
        }),
        createElement(Field, { label: "Title", control: (ids) => createElement("input", ids) }),
      ),
    );
    const summary = screen.getByRole("textbox", { name: "Summary" });
    expect(summary.getAttribute("aria-invalid")).toBe("true");
    const described = (summary.getAttribute("aria-describedby") ?? "").split(" ");
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "One sentence on the site.",
      "Too long.",
    ]);
    const title = screen.getByRole("textbox", { name: "Title" });
    expect(title.hasAttribute("aria-describedby")).toBe(false);
    expect(title.hasAttribute("aria-invalid")).toBe(false);
  });

  test("a switch is on or off, with its help line", () => {
    show(
      createElement(
        "div",
        null,
        createElement(Toggle),
        createElement(Switch, {
          label: "Dev",
          checked: true,
          onChange: () => undefined,
          disabled: true,
        }),
      ),
    );
    const sub = screen.getByRole("switch", { name: "Include subfolders" });
    expect(sub.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sub);
    expect(sub.getAttribute("aria-checked")).toBe("true");
    expect(
      document.getElementById(sub.getAttribute("aria-describedby") as string)?.textContent,
    ).toBe("Pictures in folders inside it.");
    expect(screen.getByRole("switch", { name: "Dev" })).toHaveProperty("disabled", true);
  });
});

describe("chips, progress and empty states", { tags: ["smoke"] }, () => {
  test("a toggle chip with a count; a removable chip with ×", () => {
    const clicked = vi.fn<() => void>();
    const removed = vi.fn<() => void>();
    show(
      createElement(
        "div",
        null,
        createElement(ToggleChip, { pressed: true, onClick: clicked, count: 3 }, "Needs attention"),
        createElement(ToggleChip, { pressed: false, onClick: clicked }, "All"),
        createElement(RemovableChip, {
          text: "What: Penguin",
          title: "what › Penguin",
          onRemove: removed,
        }),
        createElement(RemovableChip, { text: "State: New", onRemove: removed }),
      ),
    );
    const needs = screen.getByRole("button", { name: /^Needs attention/ });
    expect(needs.getAttribute("aria-pressed")).toBe("true");
    expect(needs.textContent).toBe("Needs attention3");
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(clicked).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove what › Penguin" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove State: New" }));
    expect(removed).toHaveBeenCalledTimes(2);
  });

  test("a bar says how far in counts, or only that it works", () => {
    expect(countText(1204)).toBe("1,204");
    show(
      createElement(
        "div",
        null,
        createElement(Progress, { label: "Reading files", done: 1204, total: 1940 }),
        createElement(Progress, { label: "Fingerprinting" }),
        createElement(Progress, { label: "Starting", total: 10 }),
      ),
    );
    expect(screen.getByText("1,204 of 1,940")).toBeTruthy();
    expect(screen.getByText("0 of 10")).toBeTruthy();
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Fingerprinting" }).hasAttribute("value")).toBe(
      false,
    );
  });

  test("an empty state may offer an action", () => {
    show(
      createElement(
        Empty,
        {
          title: "No folder yet.",
          action: createElement("button", { type: "button" }, "Add a folder"),
        },
        "Add one to see its pictures.",
      ),
    );
    expect(screen.getByRole("button", { name: "Add a folder" }).parentElement?.className).toBe(
      "empty-action",
    );
  });
});
