// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The cooking aids on a recipe's page, run on the page as the build renders it: scale, servings,
// units, swaps, crossing off, the shopping list, keeping the screen on, print and the saved choices.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi, type Mock } from "vitest";
import { SCALE_MAX } from "../../../src/lib/recipe-scale";
import { initRecipe } from "../../../src/scripts/recipe";
import { renderRoute } from "../../helpers/pages";

const FILE = "lab/recipes/[slug].astro";
const pages: Record<string, string> = {};

beforeAll(async () => {
  const slugs = ["weeknight-chili", "brown-butter-cookies", "sheet-pan-chicken"];
  const rendered = await Promise.all(slugs.map((slug) => renderRoute(FILE, { slug })));
  rendered.forEach(({ doc }, i) => {
    pages[slugs[i] ?? ""] = doc.querySelector("article")?.outerHTML ?? "";
  });
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "wakeLock");
  Reflect.deleteProperty(navigator, "clipboard");
});

/** Puts a recipe's page in the document and runs the script on it. */
const open = (slug = "weeknight-chili"): HTMLElement => {
  document.body.innerHTML = pages[slug] ?? "";
  initRecipe();
  const root = document.querySelector<HTMLElement>("[data-recipe]");
  if (!root) throw new Error(`no page for ${slug}`);
  return root;
};

const el = <T extends HTMLElement = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};

/** The amount shown in the list for an ingredient, by its number. */
const amount = (i: number): string => el(`[data-rc-ing="${i}"] .amt`).textContent ?? "";
const live = (): string => el("[data-rc-live]").textContent ?? "";
const saved = (slug = "weeknight-chili"): unknown =>
  JSON.parse(localStorage.getItem(`recipe.${slug}`) ?? "null");

/** Types into a box, as each key does. */
const type = (box: HTMLInputElement, text: string): void => {
  box.value = text;
  box.dispatchEvent(new Event("input"));
};

describe("the cooking aids", { tags: ["sanity"] }, () => {
  test("show once the script runs, at 1× in US units", () => {
    const root = open();
    const aids = [...root.querySelectorAll<HTMLElement>("[data-rc-aids]")];
    expect(aids.length).toBeGreaterThan(1);
    expect(aids.every((a) => !a.hidden)).toBe(true);
    expect(el("[data-rc-print]", root).hidden).toBe(false);
    expect(el("[data-rc-swap]", root).hidden).toBe(false);
    expect(amount(0)).toBe("2 lb");
    expect(amount(2)).toBe("2–3 cloves");
    expect(el<HTMLInputElement>("[data-rc-scale-in]").value).toBe("1");
    expect(el<HTMLInputElement>("[data-rc-servings-in]").value).toBe("6");
    expect(el('[data-rc-scale="1"]').getAttribute("aria-pressed")).toBe("true");
    expect(el('[data-rc-units="us"]').getAttribute("aria-pressed")).toBe("true");
  });

  test("a page without any of them still runs", () => {
    document.body.innerHTML = `<article data-recipe="bare"></article>`;
    expect(() => {
      initRecipe();
    }).not.toThrow();
  });
});

describe("scaling", { tags: ["sanity"] }, () => {
  test("a scale button rewrites every amount and the servings, keeps fixed ones and says so", () => {
    open();
    el<HTMLButtonElement>('[data-rc-scale="2"]').click();
    expect(amount(0)).toBe("4 lb");
    expect(amount(2)).toBe("4–6 cloves");
    expect(amount(5)).toBe("1 tsp");
    expect(el('[data-rc-step="1"] .amt').textContent).toBe("4 lb");
    expect(el("[data-rc-serves]").textContent).toBe("12");
    expect(el<HTMLInputElement>("[data-rc-scale-in]").value).toBe("2");
    expect(el<HTMLInputElement>("[data-rc-servings-in]").value).toBe("12");
    expect(el('[data-rc-scale="2"]').getAttribute("aria-pressed")).toBe("true");
    expect(el('[data-rc-scale="1"]').getAttribute("aria-pressed")).toBe("false");
    expect(live()).toBe("Scaled to 2×, 12 servings");
    expect(saved()).toEqual({ scale: 2, system: "us", swaps: {} });
  });

  test("the scale box scales as it's typed and tidies up when left", () => {
    open();
    const box = el<HTMLInputElement>("[data-rc-scale-in]");
    type(box, "1 1/2");
    expect(box.getAttribute("aria-invalid")).toBe("false");
    expect(box.value).toBe("1 1/2");
    expect(amount(0)).toBe("3 lb");
    expect(el<HTMLInputElement>("[data-rc-servings-in]").value).toBe("9");
    box.dispatchEvent(new Event("change"));
    expect(box.value).toBe("1.5");
    expect(live()).toBe("Scaled to 1.5×, 9 servings");
  });

  test("the scale box marks what it can't read, but not an empty box, and keeps the scale", () => {
    open();
    const box = el<HTMLInputElement>("[data-rc-scale-in]");
    type(box, "lots");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(amount(0)).toBe("2 lb");
    type(box, " ");
    expect(box.getAttribute("aria-invalid")).toBe("false");
    type(box, "lots");
    box.dispatchEvent(new Event("change"));
    expect(box.value).toBe("1");
    expect(box.hasAttribute("aria-invalid")).toBe(false);
  });

  test("the servings box sets the scale from the servings asked for", () => {
    open();
    type(el<HTMLInputElement>("[data-rc-servings-in]"), "3");
    expect(amount(0)).toBe("1 lb");
    expect(el<HTMLInputElement>("[data-rc-scale-in]").value).toBe("0.5");
    expect(el("[data-rc-serves]").textContent).toBe("3");
    expect(saved()).toMatchObject({ scale: 0.5 });
  });
});

describe("units", { tags: ["sanity"] }, () => {
  test("metric turns weights, volumes and cups with a known weight into grams and milliliters", () => {
    open("brown-butter-cookies");
    el<HTMLButtonElement>('[data-rc-units="metric"]').click();
    expect(el('[data-rc-units="metric"]').getAttribute("aria-pressed")).toBe("true");
    // Butter has a weight per cup; vanilla stays in teaspoons.
    expect(amount(0)).toBe("225 g");
    expect(amount(4)).toBe("2 tsp");
    expect(saved("brown-butter-cookies")).toMatchObject({ system: "metric" });
  });

  test("metric switches oven temperatures in the steps, and US switches them back", () => {
    const root = open("brown-butter-cookies");
    const words = (): string =>
      [...root.querySelectorAll(".rc-words")].map((w) => w.textContent).join("");
    expect(words()).toContain("350°F");
    el<HTMLButtonElement>('[data-rc-units="metric"]').click();
    expect(words()).toContain("175°C");
    expect(words()).not.toContain("°F");
    el<HTMLButtonElement>('[data-rc-units="us"]').click();
    expect(words()).toContain("350°F");
  });
});

describe("swaps", { tags: ["sanity"] }, () => {
  test("a swap renames the ingredient everywhere, changes its amount and shows its note", () => {
    open();
    const sel = el<HTMLSelectElement>('[data-rc-swap="0"]');
    sel.value = "1";
    sel.dispatchEvent(new Event("change"));
    expect(amount(0)).toBe("4 cups");
    expect(el('[data-rc-ing="0"] .ing-name').textContent).toBe("cooked black beans");
    expect(el('[data-rc-step="1"] .ing-name').textContent).toBe("cooked black beans");
    const note = el('[data-rc-note="0"]');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain("Skip the browning");
    expect(saved()).toMatchObject({ swaps: { 0: 1 } });

    sel.value = "";
    sel.dispatchEvent(new Event("change"));
    expect(amount(0)).toBe("2 lb");
    expect(el('[data-rc-ing="0"] .ing-name').textContent).toBe("ground beef");
    expect(note.hidden).toBe(true);
    expect(saved()).toMatchObject({ swaps: { 0: -1 } });
  });

  test("an ingredient that is another recipe loses its link while swapped, and gets it back", () => {
    const root = open("sheet-pan-chicken");
    const k = el(".rc-list .ing-name a", root)
      .closest("[data-rc-ing]")
      ?.getAttribute("data-rc-ing");
    const sel = el<HTMLSelectElement>(`[data-rc-swap="${k}"]`);
    sel.value = "0";
    sel.dispatchEvent(new Event("change"));
    expect(root.querySelectorAll(".ing-name a")).toHaveLength(0);
    expect(el(`[data-rc-ing="${k}"] .ing-name`).textContent).toBe("pesto");
    sel.value = "";
    sel.dispatchEvent(new Event("change"));
    const links = [...root.querySelectorAll(".ing-name a")].map((a) => a.textContent);
    expect(links).toEqual(["Chimichurri", "Chimichurri"]);
  });
});

describe("crossing off steps", { tags: ["sanity"] }, () => {
  test("a tap on a step crosses it off and another brings it back; its timer doesn't", () => {
    open();
    const step = el('[data-rc-step="1"]');
    el("p", step).click();
    expect(step).toHaveClass("rc-done");
    const timer = el<HTMLButtonElement>(".rc-timer", step);
    timer.click();
    timer.click();
    expect(step).toHaveClass("rc-done");
    step.click();
    expect(step).not.toHaveClass("rc-done");
  });
});

describe("the shopping list", { tags: ["sanity"] }, () => {
  test("copies every ingredient as shown now, one a line, and says so", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open();
    el<HTMLButtonElement>('[data-rc-scale="2"]').click();
    el<HTMLButtonElement>("[data-rc-copy]").click();
    const lines = String(writeText.mock.calls[0]?.[0]).split("\n");
    expect(lines[0]).toBe("4 lb ground beef");
    expect(lines[2]).toBe("4–6 cloves garlic");
    expect(lines.at(-1)).toBe("green onions");
    await vi.waitFor(() => {
      expect(live()).toBe("Shopping list copied");
    });
  });

  test("does nothing where the browser has no clipboard", () => {
    open();
    expect(() => {
      el<HTMLButtonElement>("[data-rc-copy]").click();
    }).not.toThrow();
  });
});

/** Lets the page's pending promises finish. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** A browser with the screen wake lock; `got` is what it gives. */
const withWakeLock = (got: Promise<unknown>): Mock<(type: string) => Promise<unknown>> => {
  const request = vi.fn<(type: string) => Promise<unknown>>(() => got);
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  return request;
};

describe("keeping the screen on", { tags: ["sanity"] }, () => {
  test("stays hidden where the browser can't", () => {
    open();
    expect(el("[data-rc-awake-row]").hidden).toBe(true);
  });

  test("asks for the lock when ticked and lets it go when unticked", async () => {
    const release = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const request = withWakeLock(Promise.resolve({ release }));
    open();
    expect(el("[data-rc-awake-row]").hidden).toBe(false);
    const box = el<HTMLInputElement>("[data-rc-awake]");
    box.click();
    expect(request).toHaveBeenCalledWith("screen");
    await settle();
    box.click();
    expect(release).toHaveBeenCalledOnce();
  });

  test("carries on when the browser refuses the lock", async () => {
    const request = withWakeLock(Promise.reject(new Error("refused")));
    open();
    const box = el<HTMLInputElement>("[data-rc-awake]");
    box.click();
    expect(request).toHaveBeenCalled();
    await settle();
    box.click();
    await settle();
    expect(box.checked).toBe(false);
  });
});

describe("print", { tags: ["sanity"] }, () => {
  test("the print button prints the page", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    open();
    el<HTMLButtonElement>("[data-rc-print]").click();
    expect(print).toHaveBeenCalledOnce();
  });
});

describe("saved choices", { tags: ["sanity"] }, () => {
  test("a recipe opens as it was left: scale, units and swaps", () => {
    localStorage.setItem(
      "recipe.weeknight-chili",
      JSON.stringify({ scale: 2, system: "metric", swaps: { 0: 0 } }),
    );
    open();
    expect(el('[data-rc-ing="0"] .ing-name').textContent).toBe("ground turkey");
    expect(amount(0)).toBe("1.8 kg");
    expect(el<HTMLSelectElement>('[data-rc-swap="0"]').value).toBe("0");
    expect(el('[data-rc-note="0"]').hidden).toBe(false);
    expect(el('[data-rc-units="metric"]').getAttribute("aria-pressed")).toBe("true");
    expect(el<HTMLInputElement>("[data-rc-servings-in]").value).toBe("12");
  });

  test("a bad saved value starts over at 1×", () => {
    localStorage.setItem("recipe.weeknight-chili", "{not json");
    open();
    expect(amount(0)).toBe("2 lb");
    expect(el('[data-rc-units="us"]').getAttribute("aria-pressed")).toBe("true");
  });

  test.each([
    [{ scale: "lots" }, "1"],
    [{ scale: 1000 }, String(SCALE_MAX)],
  ])("a saved scale out of reach, %j, comes back as %s", (value, scale) => {
    localStorage.setItem("recipe.weeknight-chili", JSON.stringify(value));
    open();
    expect(el<HTMLInputElement>("[data-rc-scale-in]").value).toBe(scale);
  });

  test("a browser that refuses to save still scales", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    open();
    el<HTMLButtonElement>('[data-rc-scale="2"]').click();
    expect(amount(0)).toBe("4 lb");
    expect(localStorage.getItem("recipe.weeknight-chili")).toBeNull();
  });
});
