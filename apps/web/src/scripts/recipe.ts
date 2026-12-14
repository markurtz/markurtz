// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The cooking aids on a recipe page: scale, US or metric, swaps, crossing off, timers, cook mode, the
 * shopping list, keeping the screen on and print. Every amount on the page is rewritten from its own
 * data, so the list, the steps and the shopping list always agree. The choices are remembered in
 * this browser, per recipe.
 *
 * @module
 */

import { $, $$ } from "./dom";
import { initRecipeCook } from "./cook";
import { uiText } from "./strings";
import { amountText, celsius, convert, type Amount, type System } from "../lib/recipe-units";
import { clampScale, parseScale, plain, scaleCount, scaleForServings } from "../lib/recipe-scale";

interface Swap {
  readonly use: string;
  readonly ratio: number;
  readonly unit?: string;
  readonly note?: string;
}

interface State {
  scale: number;
  system: System;
  /** The chosen swap for each ingredient, by its number; -1 for none. */
  swaps: Record<string, number>;
}

/** An amount from an element's data. */
const amountOf = (el: HTMLElement): Amount => ({
  from: Number(el.dataset["from"]),
  to: el.dataset["to"] ? Number(el.dataset["to"]) : undefined,
  unit: el.dataset["unit"] ?? "",
  fixed: "fixed" in el.dataset,
});

/** Wires one recipe page. */
const initOne = (root: HTMLElement): void => {
  const slug = root.dataset["recipe"] ?? "";
  const key = `recipe.${slug}`;
  const weights = JSON.parse(root.dataset["weights"] ?? "{}") as Record<string, number>;
  const swaps = JSON.parse(root.dataset["swaps"] ?? "[]") as Swap[][];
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
  let state: State = { scale: 1, system: "us", swaps: {} };
  try {
    state = { ...state, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<State>) };
  } catch {
    // A bad saved value starts over.
  }
  state.scale = clampScale(Number(state.scale) || 1);
  const save = (): void => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // Private windows may refuse; the page still works.
    }
  };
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
    const base = amountOf(el);
    const a: Amount = sw
      ? {
          ...base,
          from: base.from * sw.ratio,
          to: base.to && base.to * sw.ratio,
          unit: sw.unit ?? base.unit,
        }
      : base;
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
      const use = swapOf(i)?.use;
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
    for (const sel of $$<HTMLSelectElement>("[data-rc-swap]", root))
      sel.value = String(state.swaps[sel.dataset["rcSwap"] ?? ""] ?? "");
  };

  /** Says the scale and servings now, for a screen reader. */
  const announceScale = (): void =>
    say(
      uiText("recipe.scaled", {
        scale: plain(state.scale),
        n: plain(servings * state.scale),
      }),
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
      state.swaps[i] = sel.value === "" ? -1 : Number(sel.value);
      save();
      render();
    });
  }

  // Crossing off a step: a tap on it.
  for (const li of $$<HTMLElement>(".rc-step", root))
    li.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return;
      li.classList.toggle("rc-done");
    });

  // The shopping list: every ingredient as shown now, one a line.
  $<HTMLButtonElement>("[data-rc-copy]", root)?.addEventListener("click", () => {
    const lines = $$<HTMLElement>("[data-rc-ing]", root).map((li) =>
      [
        $<HTMLElement>(".amt", li)?.textContent,
        $<HTMLElement>(".amt-words", li)?.textContent,
        $<HTMLElement>(".ing-name", li)?.textContent,
      ]
        .filter(Boolean)
        .join(" "),
    );
    void navigator.clipboard
      ?.writeText(lines.join("\n"))
      .then(() => say(uiText("recipe.copied", {})));
  });

  // Keeping the screen on, where the browser can.
  const awake = $<HTMLInputElement>("[data-rc-awake]", root);
  let lock: WakeLockSentinel | undefined;
  if (awake && "wakeLock" in navigator) {
    const row = $<HTMLElement>("[data-rc-awake-row]", root);
    if (row) row.hidden = false;
    awake.addEventListener("change", async () => {
      if (awake.checked) lock = await navigator.wakeLock.request("screen").catch(() => undefined);
      else await lock?.release();
    });
  }

  // Timers, cook mode and the Add to cook button (src/scripts/cook.ts).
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
