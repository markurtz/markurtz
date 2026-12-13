// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The making aids on a Lab project's page, run on the sample's page as the build renders it: build N,
// imperial or metric, ticking off steps, timers, copying the cut list and the saved choices.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { BUILDS_MAX, clock, initProject, parseBuilds } from "../../../src/scripts/project";
import { renderRoute } from "../../helpers/pages";

const FILE = "lab/projects/[slug].astro";
let page = "";
let story = "";

beforeAll(async () => {
  page =
    (await renderRoute(FILE, { slug: "pegboard-holders" })).doc.querySelector("article")
      ?.outerHTML ?? "";
  story =
    (await renderRoute(FILE, { slug: "couches" })).doc.querySelector("article")?.outerHTML ?? "";
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "clipboard");
});

/** Puts the sample's page in the document and runs the script on it. */
const open = (html = page): HTMLElement => {
  document.body.innerHTML = html;
  initProject();
  return document.querySelector<HTMLElement>("[data-project]") as HTMLElement;
};

const el = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const all = (selector: string): string[] =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent?.trim() ?? "");
const live = (): string => el("[data-pj-live]").textContent ?? "";
const saved = (): unknown => JSON.parse(localStorage.getItem("project.pegboard-holders") ?? "null");

describe("the making aids", { tags: ["sanity"] }, () => {
  test("show once the script runs, at one build in the project's own units", () => {
    open();
    expect(el("[data-pj-aids]").hidden).toBe(false);
    expect(el("[data-pj-copy]").hidden).toBe(false);
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("1");
    expect(all(".rc-list .pj-amt")).toEqual(["180 g", "0.24 m²", "1.2 m", "30 ml", "8"]);
    expect(el('[data-pj-units="metric"]').getAttribute("aria-pressed")).toBe("true");
  });

  test("a page that says nothing about making it is left alone", () => {
    open(story);
    expect(document.querySelector("[data-pj-live]")).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  test("building more scales materials, cut counts, filament, cost and what it makes", () => {
    open();
    el('[data-pj-step="1"]').click();
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("2");
    expect(all(".rc-list .pj-amt")).toEqual(["360 g", "0.48 m²", "2.4 m", "60 ml", "8"]);
    expect(all("[data-pj-count]")).toEqual(["2", "4"]);
    expect(el("[data-pj-filament]").textContent).toBe("360 g");
    expect(el("[data-pj-cost]").textContent).toBe("$70");
    expect(el("[data-pj-makes]").textContent).toBe("2 × 1 set (12 holders)");
    expect(all("[data-pj-len]").slice(0, 3)).toEqual(["600 mm", "60 mm", "400 mm"]);
    expect(live()).toBe("Building 2");
    expect(saved()).toEqual({ builds: 2, system: "metric" });
    el('[data-pj-step="-1"]').click();
    el('[data-pj-step="-1"]').click();
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("1");
  });

  test("a count typed in scales as it's typed, and a mistake is marked", () => {
    open();
    const box = el<HTMLInputElement>("[data-pj-builds]");
    box.value = "3";
    box.dispatchEvent(new Event("input"));
    expect(all("[data-pj-count]")).toEqual(["3", "6"]);
    box.value = "x";
    box.dispatchEvent(new Event("input"));
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(all("[data-pj-count]")).toEqual(["3", "6"]);
    box.dispatchEvent(new Event("change"));
    expect(box.value).toBe("3");
    expect(box.hasAttribute("aria-invalid")).toBe(false);
    expect(live()).toBe("Building 3");
  });

  test("imperial converts lengths, materials and sizes, and comes back", () => {
    open();
    el('[data-pj-units="imperial"]').click();
    expect(all("[data-pj-len]").slice(0, 3)).toEqual(["23-5/8 in", "2-3/8 in", "15-3/4 in"]);
    expect(all(".rc-list .pj-amt")).toEqual(["6 ⅓ oz", "2 ⅝ sq ft", "47-1/4 in", "1 fl oz", "8"]);
    expect(el('[data-pj-units="imperial"]').getAttribute("aria-pressed")).toBe("true");
    el('[data-pj-units="metric"]').click();
    expect(all("[data-pj-len]")[0]).toBe("600 mm");
  });

  test("the saved count and units come back, and a bad saved value starts over", () => {
    localStorage.setItem(
      "project.pegboard-holders",
      JSON.stringify({ builds: 4, system: "imperial" }),
    );
    open();
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("4");
    expect(el('[data-pj-units="imperial"]').getAttribute("aria-pressed")).toBe("true");
    localStorage.setItem("project.pegboard-holders", "{not json");
    open();
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("1");
    localStorage.setItem("project.pegboard-holders", JSON.stringify({ builds: -2, system: 5 }));
    open();
    expect(el<HTMLInputElement>("[data-pj-builds]").value).toBe("1");
    expect(el('[data-pj-units="metric"]').getAttribute("aria-pressed")).toBe("false");
  });

  test("a browser that refuses to save still works", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    open();
    el('[data-pj-step="1"]').click();
    expect(all("[data-pj-count]")).toEqual(["2", "4"]);
  });

  test("a tap ticks a step off, but not a tap on its timer", () => {
    open();
    const step = el(".rc-step");
    step.click();
    expect(step.classList.contains("rc-done")).toBe(true);
    el(".rc-step .pj-timer").click();
    expect(step.classList.contains("rc-done")).toBe(true);
    step.click();
    expect(step.classList.contains("rc-done")).toBe(false);
  });
});

describe("timers", { tags: ["sanity"] }, () => {
  test("a tap starts one, it counts down, says when it's done, and a tap clears it", () => {
    vi.useFakeTimers();
    open();
    const b = el<HTMLButtonElement>(".pj-timer");
    expect(b.getAttribute("aria-label")).toBe("Start 3 hr timer");
    b.click();
    expect(b.classList.contains("rc-timer--on")).toBe(true);
    expect(b.textContent?.trim()).toBe("3:00:00 left");
    vi.advanceTimersByTime(60_000);
    expect(b.textContent?.trim()).toBe("2:59:00 left");
    vi.advanceTimersByTime(3 * 3_600_000);
    expect(b.classList.contains("rc-timer--done")).toBe(true);
    expect(b.textContent?.trim()).toBe("Done");
    expect(live()).toBe("Time's up: 3 hr");
    b.click();
    expect(b.classList.contains("rc-timer--done")).toBe(false);
    expect(b.textContent?.trim()).toBe("3 hr");
  });

  test("a second tap stops a running one", () => {
    vi.useFakeTimers();
    open();
    const b = el<HTMLButtonElement>(".pj-timer");
    b.click();
    b.click();
    expect(b.classList.contains("rc-timer--on")).toBe(false);
    expect(b.textContent?.trim()).toBe("3 hr");
  });

  test("the clock shows minutes, and hours past an hour", () => {
    expect([clock(65_000), clock(3_725_000)]).toEqual(["1:05", "1:02:05"]);
  });
});

describe("the cut list", { tags: ["sanity"] }, () => {
  test("copies as CSV, as shown now", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open();
    el('[data-pj-step="1"]').click();
    el('[data-pj-units="imperial"]').click();
    el("[data-pj-copy]").click();
    await vi.waitFor(() => {
      expect(live()).toBe("Cut list copied");
    });
    expect(writeText).toHaveBeenCalledWith(
      [
        "Part,Count,Length,Width,Thickness,Material,Note",
        "panel,2,23-5/8 in,15-3/4 in,1/4 in,plywood,",
        "cleat,4,23-5/8 in,1-3/4 in,11/16 in,pine,45° bevel on one edge",
      ].join("\n"),
    );
  });

  test("says nothing when the copy fails", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("no")),
      },
      configurable: true,
    });
    open();
    el("[data-pj-copy]").click();
    await vi.waitFor(() => {
      expect(el("[data-pj-copy]").textContent).toBe("Copy failed");
    });
    expect(live()).toBe("");
  });
});

describe("build counts", { tags: ["sanity"] }, () => {
  test.each([
    ["2", 2],
    [" 3 ", 3],
    ["999", BUILDS_MAX],
    ["0", undefined],
    ["1.5", undefined],
    ["two", undefined],
    ["", undefined],
  ])("%j is %s", (text, n) => {
    expect(parseBuilds(text)).toBe(n);
  });
});

describe("a bare page", { tags: ["sanity"] }, () => {
  test("with only a Make it block and no aids still runs", () => {
    document.body.innerHTML = `<article data-project="bare"><section class="pj-make"></section></article>`;
    expect(() => {
      initProject();
    }).not.toThrow();
  });

  test("with no project name or units starts imperial", () => {
    document.body.innerHTML = `<article data-project><section class="pj-make"><button data-pj-units="imperial"></button><span class="pj-timer"></span><td data-pj-len></td><dd data-pj-makes></dd><dd data-pj-filament></dd><dd data-pj-cost="2"></dd></section></article>`;
    initProject();
    expect(el("[data-pj-units]").getAttribute("aria-pressed")).toBe("true");
    expect(el("[data-pj-cost]").textContent).toBe("$2");
  });
});
