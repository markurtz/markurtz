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

/** Minutes in a timer's amount, from the end of its range. */
const minutesOf = (a: Amount): number => {
  const n = a.to ?? a.from;
  return /^h/i.test(a.unit) ? n * 60 : /^s/i.test(a.unit) ? n / 60 : n;
};

/** A short beep for a timer that's done, where the browser allows sound. */
const beep = (): void => {
  try {
    const ac = new AudioContext();
    const o = ac.createOscillator();
    o.frequency.value = 880;
    o.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + 0.6);
  } catch {
    // No sound; the announcement and the button still say it.
  }
};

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
  const servings = Number(root.dataset["servings"]) || 0;
  const scaleIn = $<HTMLInputElement>("[data-rc-scale-in]", root);
  const servingsIn = $<HTMLInputElement>("[data-rc-servings-in]", root);
  // The servings fact is the first in the row; it scales when it starts with a number.
  const servingsFact = $<HTMLElement>(".rc-facts .facts > div:first-child dd", root);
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
      el.textContent = swapOf(i)?.use ?? names.get(i) ?? "";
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

  // Timers count to an end time, so a hidden tab doesn't slow them.
  for (const b of $$<HTMLButtonElement>(".rc-timer", root)) {
    const a = amountOf(b);
    const label = $<HTMLElement>("span", b);
    b.setAttribute("aria-label", uiText("recipe.timer", { time: amountText(a) }));
    let tick = 0;
    b.addEventListener("click", () => {
      if (tick) {
        clearInterval(tick);
        tick = 0;
        if (label) label.textContent = amountText(a);
        b.classList.remove("rc-timer--on");
        return;
      }
      const end = Date.now() + minutesOf(a) * 60_000;
      b.classList.add("rc-timer--on");
      const step = (): void => {
        const left = Math.max(0, end - Date.now());
        const m = Math.floor(left / 60_000);
        const s = Math.floor((left % 60_000) / 1000);
        if (label)
          label.textContent = uiText("recipe.timerLeft", {
            time: `${m}:${String(s).padStart(2, "0")}`,
          });
        if (left === 0) {
          clearInterval(tick);
          tick = 0;
          b.classList.remove("rc-timer--on");
          b.classList.add("rc-timer--done");
          if (label) label.textContent = amountText(a);
          beep();
          navigator.vibrate?.([200, 100, 200]);
          say(uiText("recipe.timeUp", { step: b.dataset["step"] ?? "" }));
        }
      };
      step();
      tick = window.setInterval(step, 1000);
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

  // Cook mode: one large step at a time, with its own ingredients.
  const dialog = $<HTMLDialogElement>("[data-rc-dialog]", root);
  const steps = $$<HTMLElement>(".rc-step", root);
  let at = 0;
  const show = (): void => {
    if (!dialog) return;
    const st = steps[at];
    const count = $<HTMLElement>("[data-rc-count]", dialog);
    if (count) count.textContent = uiText("recipe.step", { n: at + 1, total: steps.length });
    const body = $<HTMLElement>("[data-rc-cook-step]", dialog);
    if (body && st)
      body.innerHTML = ($<HTMLElement>("p", st)?.outerHTML ?? "").replace(
        "<p",
        '<p class="rc-big"',
      );
    const ings = $<HTMLElement>("[data-rc-cook-ings]", dialog);
    if (ings && st)
      ings.replaceChildren(
        ...(st.dataset["uses"] ?? "")
          .split(" ")
          .filter(Boolean)
          .map((i) => {
            const li = document.createElement("li");
            const amt = $<HTMLElement>(`[data-rc-ing="${i}"] .amt`, root)?.textContent ?? "";
            li.textContent = `${amt} ${swapOf(i)?.use ?? names.get(i) ?? ""}`.trim();
            return li;
          }),
      );
    $<HTMLButtonElement>("[data-rc-prev]", dialog)?.toggleAttribute("disabled", at === 0);
    $<HTMLButtonElement>("[data-rc-next]", dialog)?.toggleAttribute(
      "disabled",
      at === steps.length - 1,
    );
  };
  $<HTMLButtonElement>("[data-rc-cook]", root)?.addEventListener("click", () => {
    at = 0;
    show();
    dialog?.showModal();
  });
  if (dialog) {
    $<HTMLButtonElement>("[data-rc-prev]", dialog)?.addEventListener("click", () => {
      at = Math.max(0, at - 1);
      show();
    });
    $<HTMLButtonElement>("[data-rc-next]", dialog)?.addEventListener("click", () => {
      at = Math.min(steps.length - 1, at + 1);
      show();
    });
    $<HTMLButtonElement>("[data-rc-close]", dialog)?.addEventListener("click", () =>
      dialog.close(),
    );
  }

  const print = $<HTMLButtonElement>("[data-rc-print]", root);
  if (print) {
    print.hidden = false;
    print.addEventListener("click", () => window.print());
  }
  const aids = $<HTMLElement>("[data-rc-aids]", root);
  if (aids) aids.hidden = false;
  render();
};

/** Wires the recipe on this page, if there is one. */
export const initRecipe = (): void => {
  for (const root of $$<HTMLElement>("[data-recipe]")) initOne(root);
};
