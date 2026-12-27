// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's three widths: Panel, Wide and Full, and the site beside them.
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { DOCKED_SCRIPT } from "../../../../src/site/docked.ts";
import {
  type Dock,
  dockWidth,
  keepDock,
  MIN_PANEL,
  nextDock,
  readDock,
  useDockedSite,
} from "../../../../src/site/panel/kit/dock.ts";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.head.replaceChildren();
  const root = document.documentElement;
  root.className = "";
  delete root.dataset["manageDock"];
  root.style.removeProperty("--manage-dock");
});

/** Runs the script the dev server puts first in a page's head. */
const runHead = (): void => {
  // oxlint-disable-next-line no-new-func -- the script is the integration's own, run as the page would
  new Function(DOCKED_SCRIPT)();
};

describe("the panel's widths", { tags: ["smoke"] }, () => {
  test("Panel is a third, never under its narrowest; Wide two thirds; Full the window", () => {
    expect(dockWidth("panel", 1440)).toBe(480);
    expect(dockWidth("panel", 900)).toBe(MIN_PANEL);
    expect(dockWidth("wide", 1440)).toBe(960);
    expect(dockWidth("full", 1440)).toBe(1440);
  });

  test("a window too narrow for the site beside the panel gives it all", () => {
    expect(dockWidth("panel", 600)).toBe(600);
    expect(dockWidth("wide", 900)).toBe(900);
  });

  test("steps Panel, Wide, Full and back, and is kept; a broken one starts at Panel", () => {
    expect(["panel", "wide", "full"].map((d) => nextDock(d as "panel"))).toEqual([
      "wide",
      "full",
      "panel",
    ]);
    expect(readDock()).toBe("panel");
    keepDock("wide");
    expect(readDock()).toBe("wide");
    localStorage.setItem("manage:dock", "{");
    expect(readDock()).toBe("panel");
    localStorage.setItem("manage:dock", '"huge"');
    expect(readDock()).toBe("panel");
  });

  test("Astro's toolbar sits in the site's room, and is gone where the panel takes the window", () => {
    const bar = document.body.appendChild(document.createElement("astro-dev-toolbar"));
    const placed = bar.attachShadow({ mode: "open" });
    const css = (): string | undefined => placed.querySelector("style")?.textContent;
    const docked = renderHook(({ dock, width }) => useDockedSite(dock, width), {
      initialProps: { dock: "panel" as Dock, width: 480 },
    });
    expect(css()).toContain("left: calc((100vw - var(--manage-dock, 0px)) / 2)");
    docked.rerender({ dock: "full", width: globalThis.innerWidth });
    expect(css()).toContain("display: none");
    // In a window the panel fills at any width, the bar has no room beside it.
    docked.rerender({ dock: "panel", width: globalThis.innerWidth });
    expect(css()).toContain("display: none");
    // The panel closed, the bar is Astro's again.
    docked.unmount();
    expect(css()).toBeUndefined();
    bar.remove();
  });
});

describe("the site's room before the panel draws", { tags: ["smoke"] }, () => {
  test("a page opened with the panel open is narrowed at once, as the panel will narrow it", () => {
    sessionStorage.setItem("manage:open", "true");
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    runHead();
    const root = document.documentElement;
    expect(document.head.querySelector('style[data-manage="docked"]')).toBeTruthy();
    expect(root.classList.contains("manage-docked")).toBe(true);
    expect(root.dataset["manageDock"]).toBe("wide");
    expect(root.style.getPropertyValue("--manage-dock")).toBe(
      `${dockWidth("wide", globalThis.innerWidth)}px`,
    );
  });

  test("works out every width as the panel does, a broken one at Panel", () => {
    sessionStorage.setItem("manage:open", "true");
    for (const [kept, dock] of [
      ['"panel"', "panel"],
      ['"full"', "full"],
      ["{", "panel"],
    ] as const) {
      localStorage.setItem("manage:dock", kept);
      runHead();
      expect(document.documentElement.style.getPropertyValue("--manage-dock")).toBe(
        `${dockWidth(dock, globalThis.innerWidth)}px`,
      );
    }
  });

  test("a page opened with the panel closed keeps the whole window", () => {
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    runHead();
    expect(document.documentElement.classList.contains("manage-docked")).toBe(false);
  });
});
