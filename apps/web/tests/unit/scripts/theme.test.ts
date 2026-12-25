// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The theme button cycles System, Light and Dark from the saved theme, and the header gets its
// border once the page scrolls.
import { afterEach, describe, expect, test, vi } from "vitest";
import SiteHeader from "../../../src/components/SiteHeader.astro";
import { initHeader, initTheme } from "../../../src/scripts/theme";
import { fakeIntersectionObserver } from "../../helpers/observer";
import { mount } from "../../helpers/render";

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
  test("the header has a border once the top 8 px of the page scroll away, and none at the top", async () => {
    const seen = fakeIntersectionObserver();
    await mount(SiteHeader, { current: "" });
    const head = document.querySelector(".site-head") as HTMLElement;
    initHeader();
    const [strip] = seen.observed;
    expect(strip?.getAttribute("aria-hidden")).toBe("true");
    expect((strip as HTMLElement).style.height).toBe("8px");
    seen.show([[strip as Element, false]]);
    expect(head.classList.contains("is-scrolled")).toBe(true);
    seen.show([[strip as Element, true]]);
    expect(head.classList.contains("is-scrolled")).toBe(false);
  });

  test("a page a tab band brings in gets the watched strip back, so the border still follows the scroll", async () => {
    const seen = fakeIntersectionObserver();
    await mount(SiteHeader, { current: "" });
    const head = document.querySelector(".site-head") as HTMLElement;
    initHeader();
    const strip = seen.observed[0] as HTMLElement;
    // The switch replaces the body's own parts and keeps the header.
    document.body.replaceChildren(head, document.createElement("main"));
    expect(strip.isConnected).toBe(false);
    document.dispatchEvent(new Event("astro:after-swap"));
    expect(strip.parentElement).toBe(document.body);
    // The same strip is still the one watched: it reports the scroll as before.
    expect(seen.observed).toEqual([strip]);
    seen.show([[strip, false]]);
    expect(head.classList.contains("is-scrolled")).toBe(true);
    seen.show([[strip, true]]);
    expect(head.classList.contains("is-scrolled")).toBe(false);
  });

  test("a browser with no IntersectionObserver keeps a plain header", async () => {
    await mount(SiteHeader, { current: "" });
    initHeader();
    expect(document.querySelector("[aria-hidden='true'][style]")).toBeNull();
  });

  test("a page with no header is left alone", () => {
    document.body.innerHTML = "";
    expect(() => initHeader()).not.toThrow();
  });
});
