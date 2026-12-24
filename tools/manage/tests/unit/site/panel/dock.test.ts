// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's three widths: Panel, Wide and Full, and the site beside them.
import { afterEach, describe, expect, test } from "vitest";
import {
  dockWidth,
  keepDock,
  MIN_PANEL,
  nextDock,
  readDock,
  toolbarCss,
} from "../../../../src/site/panel/kit/dock.ts";

afterEach(() => localStorage.clear());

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

  test("Astro's toolbar sits in the site's room, and is gone at Full", () => {
    expect(toolbarCss("panel")).toContain("--manage-dock");
    expect(toolbarCss("full")).toContain("display: none");
  });
});
