// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Jump bars (client-scripts map rows 5 and 6): a stop fades when its part is filtered away or
// missing, and the stop for the part in view is current.
import { describe, expect, test } from "vitest";
import JumpBar from "../../../src/components/JumpBar.astro";
import { initJumps, syncJumps } from "../../../src/scripts/jumps";
import { fakeIntersectionObserver } from "../../helpers/observer";
import { mount } from "../../helpers/render";

const MARKS = [
  { id: "y-2024", label: "2024", at: 0 },
  { id: "y-2022", label: "2022", at: 0.5 },
  { id: "y-2020", label: "2020", at: 1 },
];

/** A jump bar and the parts it points at; the last part is missing. */
const page = async (): Promise<HTMLElement> => {
  const body = await mount(JumpBar, { marks: MARKS, label: "Years" });
  body.insertAdjacentHTML(
    "beforeend",
    `<section id="y-2024"></section><div hidden><section id="y-2022"></section></div>`,
  );
  return body;
};

const stop = (id: string): HTMLElement | null => document.querySelector(`[data-jump="${id}"]`);

describe("syncJumps", { tags: ["sanity"] }, () => {
  test("a stop fades when its part is hidden or missing", async () => {
    await page();
    syncJumps();
    expect(
      ["y-2024", "y-2022", "y-2020"].map((id) => stop(id)?.classList.contains("is-off")),
    ).toEqual([false, true, true]);
  });

  test("a faded stop leaves the tab order and says it is unavailable; it comes back with its part", async () => {
    await page();
    syncJumps();
    expect(stop("y-2022")?.getAttribute("tabindex")).toBe("-1");
    expect(stop("y-2022")?.getAttribute("aria-disabled")).toBe("true");
    expect(stop("y-2024")?.hasAttribute("tabindex")).toBe(false);
    expect(stop("y-2024")?.hasAttribute("aria-disabled")).toBe(false);
    document.querySelector("div[hidden]")?.toggleAttribute("hidden", false);
    syncJumps();
    expect(stop("y-2022")?.hasAttribute("tabindex")).toBe(false);
    expect(stop("y-2022")?.hasAttribute("aria-disabled")).toBe(false);
  });
});

describe("initJumps", { tags: ["sanity"] }, () => {
  test("the stop for the part in view is current, and only that one", async () => {
    const view = fakeIntersectionObserver();
    await page();
    initJumps();
    expect(view.observed.map((el) => el.id)).toEqual(["y-2024", "y-2022"]);
    const [a, b] = view.observed as [Element, Element];
    view.show([[a, true]]);
    expect(stop("y-2024")?.getAttribute("aria-current")).toBe("true");
    view.show([
      [a, false],
      [b, true],
    ]);
    expect(stop("y-2024")?.hasAttribute("aria-current")).toBe(false);
    expect(stop("y-2022")?.getAttribute("aria-current")).toBe("true");
  });

  test("without IntersectionObserver, or without stops, nothing happens", async () => {
    await page();
    expect(() => initJumps()).not.toThrow();
    expect(stop("y-2022")?.classList.contains("is-off")).toBe(false);
    document.body.innerHTML = "";
    fakeIntersectionObserver();
    expect(() => initJumps()).not.toThrow();
  });
});
