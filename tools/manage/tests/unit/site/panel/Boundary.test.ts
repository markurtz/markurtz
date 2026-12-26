// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's guard: a screen that throws while drawing leaves the panel saying why, with Start
// again and Close, instead of a blank drawer.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Boundary } from "../../../../src/site/panel/Boundary.tsx";
import { dockWidth } from "../../../../src/site/panel/kit/dock.ts";
import { WORDS } from "../../../../src/site/panel/words.ts";

/** A screen that throws something other than an Error. */
const Lost = (): never => {
  throw "lost";
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the panel's guard", { tags: ["smoke"] }, () => {
  test("draws the panel while it draws, and says why when it throws; Start again draws it anew", () => {
    // React reports what it caught: here it is expected.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let broken = true;
    const Screen = (): ReturnType<typeof createElement> => {
      if (broken) throw new Error("no rows");
      return createElement("p", null, "Rows");
    };
    const onClose = vi.fn<() => void>();
    render(createElement(Boundary, { onClose }, createElement(Screen)));
    expect(screen.getByRole("alert").textContent).toBe(WORDS.broke("no rows"));
    // It is the panel's own width, not its words'.
    const panel = screen.getByRole("region", { name: WORDS.name });
    expect(panel.style.width).toBe(`${dockWidth("panel", window.innerWidth)}px`);
    expect(panel.dataset["dock"]).toBe("panel");
    fireEvent.click(screen.getByRole("button", { name: WORDS.close }));
    expect(onClose).toHaveBeenCalledOnce();
    broken = false;
    // Started again, it opens on the page's own screen, not the one that broke.
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: "/a/", screen: { name: "tool" } }),
    );
    fireEvent.click(screen.getByRole("button", { name: WORDS.restart }));
    expect(sessionStorage.getItem("manage:place")).toBeNull();
    expect(screen.getByText("Rows")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a throw that isn't an Error is said in words too", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(createElement(Boundary, { onClose: () => undefined }, createElement(Lost)));
    expect(screen.getByRole("alert").textContent).toBe(WORDS.broke("lost"));
  });
});
