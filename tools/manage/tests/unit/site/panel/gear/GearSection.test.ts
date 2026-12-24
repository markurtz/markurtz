// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A section of Toolkit gear on the first screen: its rows at Panel, one table past it.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { PageView } from "../../../../../src/site/panel/api.ts";
import {
  GearSection,
  gearLinesOf,
  takesGear,
} from "../../../../../src/site/panel/gear/GearSection.tsx";
import { type Dock, DockContext } from "../../../../../src/site/panel/kit/dock.ts";
import type { Screen } from "../../../../../src/site/panel/state.ts";

const PAGE: PageView = {
  address: "/toolkit/",
  folder: "toolkit",
  file: "toolkit/page.yaml",
  stamp: "s1",
  title: "Toolkit",
  summary: "",
  kind: "toolkit",
  doc: {
    title: "Toolkit",
    body: [
      { section: "Photography" },
      {
        gear: "Cameras",
        summary: "Canon bodies.",
        groups: { Canon: ["EOS R5", { "EOS R8": "Light." }], Action: ["X4"] },
        past: ["EOS 5D"],
      },
      { gear: "Kitchen", summary: "What I cook with.", hidden: true, groups: {} },
      { section: "Words" },
      { text: "Not gear." },
      { gear: "Late", summary: "", groups: {} },
    ],
  },
  rows: [],
};

const draw = (dock: Dock, n = 0) => {
  const go = vi.fn<(screen: Screen) => void>();
  render(
    createElement(DockContext, { value: dock }, createElement(GearSection, { page: PAGE, n, go })),
  );
  return go;
};

afterEach(cleanup);

describe("a section of gear", { tags: ["smoke"] }, () => {
  test("reads each gear row up to the next section, and only a section that's all gear", () => {
    expect(gearLinesOf(PAGE, 0)).toEqual([
      { n: 1, name: "Cameras", summary: "Canon bodies.", hidden: false, inUse: 3, past: 1 },
      { n: 2, name: "Kitchen", summary: "What I cook with.", hidden: true, inUse: 0, past: 0 },
    ]);
    expect(takesGear(PAGE, 0)).toBe(true);
    expect(takesGear(PAGE, 3)).toBe(false);
    expect(takesGear({ ...PAGE, doc: {} }, 0)).toBe(false);
  });

  test("past Panel it's one table whose names open their rows; at Panel the rows stay", () => {
    const go = draw("wide");
    const table = screen.getByRole("table");
    const cameras = within(table).getByRole("row", { name: /Cameras/ });
    expect(cameras.textContent).toBe("CamerasCanon bodies.31");
    expect(within(table).getByRole("row", { name: /Kitchen/ }).textContent).toContain("Hidden");
    fireEvent.click(within(cameras).getByRole("button", { name: "Cameras" }));
    expect(go).toHaveBeenCalledWith({ name: "row", row: "body.1" });
    cleanup();
    draw("panel");
    expect(screen.queryByRole("table")).toBeNull();
    cleanup();
    draw("full", 3);
    expect(screen.queryByRole("table")).toBeNull();
  });
});
