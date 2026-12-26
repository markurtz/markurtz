// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The cooking aids on a recipe's page, run on the page as the build renders it: scale, servings,
// units, swaps, crossing off, the shopping list, print and the saved choices.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { resetCook } from "../../../src/scripts/cook";
import { choicesOf } from "../../../src/scripts/cook-store";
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
  // A timer still counting down would tick on after this file, once its document is gone.
  resetCook();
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

  test("a guide has no servings, so a scale says only the scale", () => {
    document.body.innerHTML = pages["weeknight-chili"] ?? "";
    // A project's Guide is a recipe's page without servings (its section has no data-servings).
    document.querySelector("[data-recipe]")?.removeAttribute("data-servings");
    initRecipe();
    el<HTMLButtonElement>('[data-rc-scale="2"]').click();
    expect(amount(0)).toBe("4 lb");
    expect(live()).toBe("Scaled to 2×");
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

describe("weights", { tags: ["sanity"] }, () => {
  test("the page holds its grams in a cup and swaps once, in Cook's data", () => {
    for (const slug of Object.keys(pages)) {
      const root = open(slug);
      expect([root.dataset["weights"], root.dataset["swaps"]]).toEqual([undefined, undefined]);
      expect(root.querySelector("[data-cook-recipe]")?.textContent).toContain('"weights"');
    }
  });

  test("unreadable Cook data leaves the page in its own units, without weights or swaps", () => {
    document.body.innerHTML = pages["weeknight-chili"] ?? "";
    el("[data-cook-recipe]").textContent = "{not json";
    expect(() => initRecipe()).not.toThrow();
    expect(amount(0)).toBe("2 lb");
    el<HTMLButtonElement>('[data-rc-units="metric"]').click();
    expect(amount(0)).not.toBe("");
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
    expect(saved()).toEqual(expect.objectContaining({ swaps: {} }));
    expect(sel.value).toBe("");
    expect(sel.selectedIndex).toBe(0);
  });

  test("a swap with its own amount shows that amount, scaled", () => {
    open();
    const sel = el<HTMLSelectElement>('[data-rc-swap="2"]');
    sel.value = "0";
    sel.dispatchEvent(new Event("change"));
    expect(amount(2)).toBe("1 tsp");
    expect(el('[data-rc-ing="2"] .ing-name').textContent).toBe("garlic powder");
    el<HTMLButtonElement>('[data-rc-scale="2"]').click();
    expect(amount(2)).toBe("2 tsp");
  });

  test("a swap that leaves the ingredient out strikes it, hides its amount and keeps its note", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    open();
    const sel = el<HTMLSelectElement>('[data-rc-swap="7"]');
    expect([...sel.options].map((o) => o.textContent)).toEqual(["beef broth", "Leave it out"]);
    sel.value = "0";
    sel.dispatchEvent(new Event("change"));
    expect(amount(7)).toBe("");
    const name = el('[data-rc-ing="7"] .ing-name');
    expect(name.textContent).toBe("beef broth");
    expect(name).toHaveClass("ing-out");
    expect(el('[data-rc-note="7"]').textContent).toContain("thicker without it");
    // The shopping list leaves it out too.
    el<HTMLButtonElement>("[data-rc-copy]").click();
    await Promise.resolve();
    const copied = writeText.mock.calls[0]?.[0] ?? "";
    expect(copied).toContain("crushed tomatoes");
    expect(copied).not.toContain("beef broth");

    sel.value = "";
    sel.dispatchEvent(new Event("change"));
    expect(amount(7)).toBe("1 cup");
    expect(name).not.toHaveClass("ing-out");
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

  test("picking out a step's words with the pointer doesn't cross it off; its number still does", () => {
    open();
    const step = el('[data-rc-step="1"]');
    const picked = vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "simmer",
    } as Selection);
    el("p", step).click();
    expect(step).not.toHaveClass("rc-done");
    el<HTMLButtonElement>(".rc-n", step).click();
    expect(step).toHaveClass("rc-done");
    picked.mockRestore();
  });

  test("a step's number is a button that crosses it off and says so", () => {
    open();
    const step = el('[data-rc-step="2"]');
    const n = el<HTMLButtonElement>(".rc-n", step);
    expect(n).toHaveAccessibleName("Mark step 2 done");
    expect(n).toHaveAttribute("aria-pressed", "false");
    n.click();
    expect(step).toHaveClass("rc-done");
    expect(n).toHaveAttribute("aria-pressed", "true");
    n.click();
    expect(n).toHaveAttribute("aria-pressed", "false");
  });
});

describe("ticking off ingredients", { tags: ["sanity"] }, () => {
  test("an ingredient that links to a recipe keeps its link out of any label, and its box is still named", () => {
    open("sheet-pan-chicken");
    const link = el<HTMLAnchorElement>(".rc-list .ing-name a");
    expect(link.closest("label")).toBeNull();
    const li = link.closest<HTMLElement>("[data-rc-ing]");
    if (!li) throw new Error("no ingredient");
    expect(el<HTMLInputElement>(".rc-tick", li)).toHaveAccessibleName(/Chimichurri/);
    const plain = [...document.querySelectorAll<HTMLElement>("[data-rc-ing]")].find(
      (x) => !x.querySelector("a"),
    );
    expect(plain?.querySelector(".rc-tick")?.closest("label")).not.toBeNull();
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
    const button = el<HTMLButtonElement>("[data-rc-copy]");
    await vi.waitFor(() => {
      expect(button.textContent).toBe("Copied");
    });
    expect(el("[data-copy-live]").textContent).toBe("Copied");
  });

  test("a refused copy says so on the button, then the button's own label comes back", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open();
    const button = el<HTMLButtonElement>("[data-rc-copy]");
    const before = button.innerHTML;
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toBe("Copy failed");
    expect(el("[data-copy-live]").textContent).toBe("Copy failed");
    await vi.advanceTimersByTimeAsync(1500);
    expect(button.innerHTML).toBe(before);
    // The line read out is taken away too, so the next copy is read again.
    expect(el("[data-copy-live]").textContent).toBe("");
    vi.useRealTimers();
  });

  test("where the browser has no clipboard the button says the copy failed", async () => {
    open();
    const button = el<HTMLButtonElement>("[data-rc-copy]");
    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("Copy failed");
    });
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

  test("a swap saved as reset by an older visit shows the recipe's own ingredient", () => {
    localStorage.setItem("recipe.weeknight-chili", JSON.stringify({ swaps: { 0: -1 } }));
    open();
    const sel = el<HTMLSelectElement>('[data-rc-swap="0"]');
    expect(sel.value).toBe("");
    expect(sel.selectedIndex).toBe(0);
    expect(el('[data-rc-ing="0"] .ing-name').textContent).toBe("ground beef");
  });

  test.each(["{not json", '"foo"', '{"swaps":null}', '{"swaps":"x"}', "[3]"])(
    "a bad saved value, %s, starts over at 1×",
    (value) => {
      localStorage.setItem("recipe.weeknight-chili", value);
      open();
      expect(amount(0)).toBe("2 lb");
      expect(el('[data-rc-units="us"]').getAttribute("aria-pressed")).toBe("true");
      expect(
        el<HTMLButtonElement>("[data-rc-copy]").closest<HTMLElement>("[data-rc-aids]")?.hidden,
      ).toBe(false);
    },
  );

  test.each([
    [{ scale: "lots" }, "1"],
    [{ scale: 1000 }, String(20)],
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
    // The dock still sees the choice, kept for this visit.
    expect(choicesOf("weeknight-chili").scale).toBe(2);
    vi.restoreAllMocks();
    // A later save that the store takes goes back to the store.
    el<HTMLButtonElement>('[data-rc-scale="1"]').click();
    expect(saved("weeknight-chili")).toMatchObject({ scale: 1 });
  });
});
