// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The theme button cycles System, Light and Dark from the saved theme (client-scripts map rows 2
// and 3), and the header gets its border once the page scrolls (row 4).
import { afterEach, describe, expect, test, vi } from "vitest";
import SiteHeader from "../../../src/components/SiteHeader.astro";
import { initHeader, initTheme } from "../../../src/scripts/theme";
import { mount } from "../../support/render";

const root = document.documentElement;
const button = (): HTMLElement => document.querySelector("[data-theme-toggle]") as HTMLElement;

afterEach(() => {
  delete root.dataset["theme"];
  localStorage.clear();
});

describe("initTheme", { tags: ["sanity"] }, () => {
  test.each([
    [undefined, ["system", "light", "dark", "system"]],
    ["light", ["light", "dark", "system", "light"]],
    ["dark", ["dark", "system", "light", "dark"]],
  ])("from %j the button goes %j", async (saved, modes) => {
    if (saved) root.dataset["theme"] = saved;
    await mount(SiteHeader, { current: "" });
    initTheme();
    const seen = [button().dataset["mode"]];
    for (let i = 1; i < modes.length; i++) {
      button().click();
      seen.push(button().dataset["mode"]);
      const mode = modes[i];
      expect(root.dataset["theme"]).toBe(mode === "system" ? undefined : mode);
      expect(localStorage.getItem("theme")).toBe(mode);
    }
    expect(seen).toEqual(modes);
  });

  test("the button names the mode it is in", async () => {
    await mount(SiteHeader, { current: "" });
    initTheme();
    expect(button().getAttribute("aria-label")).toMatch(/System/);
    expect(button().title).toMatch(/System/);
  });

  test("with storage blocked, the choice lasts for the page", async () => {
    await mount(SiteHeader, { current: "" });
    initTheme();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    button().click();
    expect(root.dataset["theme"]).toBe("light");
    vi.restoreAllMocks();
  });

  test("a page with no button is left alone", () => {
    document.body.innerHTML = "";
    expect(() => initTheme()).not.toThrow();
  });
});

describe("initHeader", { tags: ["sanity"] }, () => {
  test("the header has a border past 8 px of scroll and none at the top", async () => {
    await mount(SiteHeader, { current: "" });
    const head = document.querySelector(".site-head") as HTMLElement;
    vi.stubGlobal("scrollY", 20);
    initHeader();
    expect(head.classList.contains("is-scrolled")).toBe(true);
    vi.stubGlobal("scrollY", 0);
    dispatchEvent(new Event("scroll"));
    expect(head.classList.contains("is-scrolled")).toBe(false);
    vi.unstubAllGlobals();
  });

  test("a page with no header is left alone", () => {
    document.body.innerHTML = "";
    expect(() => initHeader()).not.toThrow();
  });
});
