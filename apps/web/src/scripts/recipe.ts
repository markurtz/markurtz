// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The cooking aids on a recipe page, and on a project's Guide: scale, US or metric, swaps, crossing
 * off, timers, Cook or Build (the dock), the shopping list and print. A guide has no servings, so
 * its scale is said on its own. Every amount on the page is rewritten from its own
 * data, so the list, the steps and the shopping list always agree. The choices are remembered in
 * this browser, per recipe.
 *
 * @module
 */

import { $, $$, copyText } from "./dom";
import { initRecipeCook } from "./cook";
import { choicesOf, store } from "./cook-store";
import { amountFrom } from "./cook-timers";
import { uiText } from "./strings";
import type { Swap } from "../lib/cook-data";
import {
  amountText,
  celsius,
  convert,
  swapAmount,
  type Amount,
  type System,
} from "../lib/recipe-units";
import { clampScale, parseScale, plain, scaleCount, scaleForServings } from "../lib/recipe-scale";

interface State {
  scale: number;
  system: System;
  /** The chosen swap for each ingredient, by its number; -1 for none. */
  swaps: Record<string, number>;
}

/** The grams in a cup and the swaps from the page's Cook data, or none when it can't be read. */
const cookData = (root: HTMLElement): { weights?: Record<string, number>; swaps?: Swap[][] } => {
  try {
    return JSON.parse($("[data-cook-recipe]", root)?.textContent ?? "{}") as {
      weights?: Record<string, number>;
      swaps?: Swap[][];
    };
  } catch {
    return {};
  }
};

/** Wires one recipe page. */
const initOne = (root: HTMLElement): void => {
  const slug = root.dataset["recipe"] ?? "";
  const key = `recipe.${slug}`;
  // Cook's copy of the recipe carries the grams in a cup and the swaps: the page holds them once.
  const { weights = {}, swaps = [] } = cookData(root);
  const live = $<HTMLElement>("[data-rc-live]", root);
  const names = new Map(
    $$<HTMLElement>(".rc-list .ing-name", root).map((el) => [
      el.dataset["name"] ?? "",
      el.textContent ?? "",
    ]),
  );
  const links = new Map(
    $$<HTMLElement>(".ing-name", root).flatMap((el) => {
      const a = $<HTMLAnchorElement>("a", el);
      return a ? [[el, a] as const] : [];
    }),
  );
  const servings = Number(root.dataset["servings"]) || 0;
  const scaleIn = $<HTMLInputElement>("[data-rc-scale-in]", root);
  const servingsIn = $<HTMLInputElement>("[data-rc-servings-in]", root);
  // The servings fact in the header's line; it scales when it starts with a number.
  const servingsFact = $<HTMLElement>("[data-rc-serves]", root);
  const servingsText = servingsFact?.textContent?.trim() ?? "";
  // What the page saved last time, with anything unreadable back at 1×, US units and no swaps.
  const saved = choicesOf(slug);
  const state: State = { ...saved, scale: clampScale(saved.scale), swaps: { ...saved.swaps } };
  // Where the browser won't store them (a private window), the choices stay for this visit, and
  // the dock still reads them.
  const save = (): void => store(key, state);
  const say = (text: string): void => {
    if (live) live.textContent = text;
  };

  /** The swap chosen for an ingredient, if any. */
  const swapOf = (i: string): Swap | undefined => {
    const n = state.swaps[i] ?? -1;
    return n >= 0 ? swaps[Number(i)]?.[n] : undefined;
  };

  /** One ingredient's amount as shown now. */
  const shown = (el: HTMLElement): string => {
    const i = el.dataset["ing"] ?? "";
    const sw = swapOf(i);
    const base = amountFrom(el);
    const a: Amount | undefined = sw ? swapAmount(base, sw) : base;
    // A swap that leaves the ingredient out shows no amount.
    if (!a) return "";
    const name = sw?.use ?? names.get(i) ?? "";
    const out = convert(a, state.scale, state.system, weights[name]);
    return amountText(out, out.metric);
  };

  /** The scale boxes and the servings fact, except the box being typed in. */
  const renderScale = (typing?: HTMLInputElement): void => {
    if (scaleIn && scaleIn !== typing) {
      scaleIn.value = plain(state.scale);
      scaleIn.removeAttribute("aria-invalid");
    }
    if (servingsIn && servingsIn !== typing) {
      servingsIn.value = plain(servings * state.scale);
      servingsIn.removeAttribute("aria-invalid");
    }
    if (servingsFact && servingsText)
      servingsFact.textContent = scaleCount(servingsText, state.scale);
  };

  const render = (typing?: HTMLInputElement): void => {
    renderScale(typing);
    for (const el of $$<HTMLElement>(".amt", root)) el.textContent = shown(el);
    for (const el of $$<HTMLElement>(".ing-name", root)) {
      const i = el.dataset["name"] ?? "";
      const sw = swapOf(i);
      // Left out, it keeps its own name, struck through.
      const use = sw?.out ? undefined : sw?.use;
      el.classList.toggle("ing-out", Boolean(sw?.out));
      // An ingredient that is another recipe keeps its link, unless a swap replaces it.
      const link = links.get(el);
      if (link && use === undefined) {
        link.textContent = names.get(i) ?? "";
        el.replaceChildren(link);
      } else el.textContent = use ?? names.get(i) ?? "";
    }
    for (const el of $$<HTMLElement>("[data-rc-note]", root)) {
      const note = swapOf(el.dataset["rcNote"] ?? "")?.note;
      el.hidden = !note;
      el.textContent = note ?? "";
    }
    for (const el of $$<HTMLElement>(".rc-words", root)) {
      el.dataset["us"] ??= el.textContent ?? "";
      el.textContent = state.system === "metric" ? celsius(el.dataset["us"]) : el.dataset["us"];
    }
    for (const b of $$<HTMLButtonElement>("[data-rc-scale]", root))
      b.setAttribute("aria-pressed", String(Number(b.dataset["rcScale"]) === state.scale));
    for (const b of $$<HTMLButtonElement>("[data-rc-units]", root))
      b.setAttribute("aria-pressed", String(b.dataset["rcUnits"] === state.system));
    for (const sel of $$<HTMLSelectElement>("[data-rc-swap]", root)) {
      const n = state.swaps[sel.dataset["rcSwap"] ?? ""] ?? -1;
      sel.value = n >= 0 ? String(n) : "";
    }
  };

  /** Says the scale and servings now, for a screen reader. */
  const announceScale = (): void =>
    say(
      servings
        ? uiText("recipe.scaled", { scale: plain(state.scale), n: plain(servings * state.scale) })
        : uiText("build.scaled", { scale: plain(state.scale) }),
    );
  for (const b of $$<HTMLButtonElement>("[data-rc-scale]", root))
    b.addEventListener("click", () => {
      state.scale = Number(b.dataset["rcScale"]);
      save();
      render();
      announceScale();
    });
  /** A box that sets the scale: the others follow as it's typed, and it tidies up when left. */
  const scaleBox = (
    box: HTMLInputElement | null,
    read: (text: string) => number | undefined,
  ): void => {
    if (!box) return;
    box.addEventListener("input", () => {
      const n = read(box.value);
      // An empty box is someone mid-edit, not a mistake.
      box.setAttribute("aria-invalid", String(n === undefined && box.value.trim() !== ""));
      if (n === undefined) return;
      state.scale = n;
      save();
      render(box);
    });
    box.addEventListener("change", () => {
      renderScale();
      announceScale();
    });
  };
  scaleBox(scaleIn, parseScale);
  scaleBox(servingsIn, (text) => scaleForServings(text, servings));
  for (const b of $$<HTMLButtonElement>("[data-rc-units]", root))
    b.addEventListener("click", () => {
      state.system = b.dataset["rcUnits"] === "metric" ? "metric" : "us";
      save();
      render();
    });
  for (const sel of $$<HTMLSelectElement>("[data-rc-swap]", root)) {
    sel.hidden = false;
    sel.addEventListener("change", () => {
      const i = sel.dataset["rcSwap"] ?? "";
      // The recipe's own ingredient is no swap at all, so nothing is kept for it.
      if (sel.value === "") delete state.swaps[i];
      else state.swaps[i] = Number(sel.value);
      save();
      render();
    });
  }

  // Crossing off a step: a tap on it, or its number, which is the button a keyboard reaches.
  for (const li of $$<HTMLElement>(".rc-step", root)) {
    const n = $<HTMLButtonElement>(".rc-n", li);
    li.addEventListener("click", (e) => {
      const hit = (e.target as HTMLElement).closest("button, a");
      if (hit && hit !== n) return;
      // Words picked out with the pointer end in a click too: that is a selection, not a tap.
      if (hit !== n && getSelection()?.toString()) return;
      const done = li.classList.toggle("rc-done");
      n?.setAttribute("aria-pressed", String(done));
    });
  }

  // The shopping list: every ingredient as shown now, one a line.
  const copy = $<HTMLButtonElement>("[data-rc-copy]", root);
  copy?.addEventListener("click", () => {
    // An ingredient a swap leaves out is nothing to shop for.
    const kept = $$<HTMLElement>("[data-rc-ing]", root).filter(
      (li) => !swapOf(li.dataset["rcIng"] ?? "")?.out,
    );
    const lines = kept.map((li) =>
      [
        $<HTMLElement>(".amt", li)?.textContent,
        $<HTMLElement>(".amt-words", li)?.textContent,
        $<HTMLElement>(".ing-name", li)?.textContent,
      ]
        .filter(Boolean)
        .join(" "),
    );
    void copyText(copy, lines.join("\n"));
  });

  // Timers, and Cook, which adds the recipe to the dock (src/scripts/cook.ts).
  initRecipeCook(root, say);

  const print = $<HTMLButtonElement>("[data-rc-print]", root);
  if (print) {
    print.hidden = false;
    print.addEventListener("click", () => window.print());
  }
  // The actions in the header, the scale and units over the ingredients, the shopping list.
  for (const aids of $$<HTMLElement>("[data-rc-aids]", root)) aids.hidden = false;
  render();
};

/** Wires the recipe on this page, if there is one. */
export const initRecipe = (): void => {
  for (const root of $$<HTMLElement>("[data-recipe]")) initOne(root);
};
