// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The making aids on a Lab project page: build N (materials, cut counts, filament, cost and what it
 * makes all follow; sizes never do), imperial or metric, ticking off materials, cuts and steps,
 * tap-to-start timers on the waits, and copying the cut list as CSV. Every number is rewritten from
 * its own data, so the lists, the steps and the table agree. The count and units are remembered in
 * this browser, per project.
 *
 * @module
 */

import { $, $$, copyText } from "./dom";
import { uiText } from "./strings";
import {
  csv,
  lengthIn,
  makesText,
  materialText,
  money,
  waitMs,
  type UnitSystem,
} from "../lib/project-units";
import { scaleCount } from "../lib/recipe-scale";
import type { Amount } from "../lib/recipe-units";

/** The most a project can be built at once. */
export const BUILDS_MAX = 50;

interface State {
  builds: number;
  system: UnitSystem;
}

/** An amount from an element's data. */
const amountOf = (el: HTMLElement): Amount => ({
  from: Number(el.dataset["from"]),
  to: el.dataset["to"] ? Number(el.dataset["to"]) : undefined,
  unit: el.dataset["unit"] as string,
  fixed: "fixed" in el.dataset,
});

/** A count of builds held to the range, or undefined for text that isn't a whole number. */
export const parseBuilds = (text: string): number | undefined => {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 1 ? Math.min(n, BUILDS_MAX) : undefined;
};

/** A number as two digits. */
const two = (n: number): string => String(n).padStart(2, "0");

/** Time left as a clock: 4:05, or 1:04:05 past an hour. */
export const clock = (ms: number): string => {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};

/** Wires one project page. */
const initOne = (root: HTMLElement): void => {
  const key = `project.${root.dataset["project"] as string}`;
  const record: UnitSystem = root.dataset["units"] === "metric" ? "metric" : "imperial";
  const live = $<HTMLElement>("[data-pj-live]", root);
  const box = $<HTMLInputElement>("[data-pj-builds]", root);
  let state: State = { builds: 1, system: record };
  try {
    state = { ...state, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<State>) };
  } catch {
    // A bad saved value starts over.
  }
  state.builds = parseBuilds(String(state.builds)) ?? 1;
  state.system = state.system === "metric" ? "metric" : "imperial";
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

  const render = (typing = false): void => {
    const n = state.builds;
    if (box && !typing) {
      box.value = String(n);
      box.removeAttribute("aria-invalid");
    }
    for (const el of $$<HTMLElement>(".pj-amt", root))
      el.textContent = materialText(amountOf(el), n, state.system);
    for (const el of $$<HTMLElement>("[data-pj-count]", root))
      el.textContent = String(Number(el.dataset["pjCount"]) * n);
    for (const el of $$<HTMLElement>("[data-pj-len]", root))
      el.textContent = lengthIn(el.dataset["pjLen"] as string, state.system);
    for (const el of $$<HTMLElement>("[data-pj-makes]", root))
      el.textContent = makesText(el.dataset["pjMakes"] as string, n);
    for (const el of $$<HTMLElement>("[data-pj-filament]", root))
      el.textContent = scaleCount(el.dataset["pjFilament"] as string, n);
    for (const el of $$<HTMLElement>("[data-pj-cost]", root))
      el.textContent = money(Number(el.dataset["pjCost"]) * n, el.dataset["currency"] ?? "USD");
    for (const b of $$<HTMLButtonElement>("[data-pj-units]", root))
      b.setAttribute("aria-pressed", String(b.dataset["pjUnits"] === state.system));
  };

  const setBuilds = (n: number): void => {
    state.builds = n;
    save();
    render();
    say(uiText("project.built", { n }));
  };
  for (const b of $$<HTMLButtonElement>("[data-pj-step]", root))
    b.addEventListener("click", () =>
      setBuilds(parseBuilds(String(state.builds + Number(b.dataset["pjStep"]))) ?? 1),
    );
  box?.addEventListener("input", () => {
    const n = parseBuilds(box.value);
    // An empty box is someone mid-edit, not a mistake.
    box.setAttribute("aria-invalid", String(n === undefined && box.value.trim() !== ""));
    if (n === undefined) return;
    state.builds = n;
    save();
    render(true);
  });
  box?.addEventListener("change", () => setBuilds(state.builds));
  for (const b of $$<HTMLButtonElement>("[data-pj-units]", root))
    b.addEventListener("click", () => {
      state.system = b.dataset["pjUnits"] === "metric" ? "metric" : "imperial";
      save();
      render();
    });

  // Ticking off a step: a tap on it.
  for (const li of $$<HTMLElement>(".rc-step", root))
    li.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return;
      li.classList.toggle("rc-done");
    });

  // Timers: a tap starts one, another stops it; each counts to an end time.
  for (const b of $$<HTMLButtonElement>(".pj-timer", root)) {
    // The words beside the clock icon; a bare button is its own label.
    const label = $<HTMLElement>("span", b) ?? b;
    const rest = label.textContent as string;
    let tick: ReturnType<typeof setInterval> | undefined;
    const stop = (): void => {
      clearInterval(tick);
      tick = undefined;
      b.classList.remove("rc-timer--on");
      label.textContent = rest;
    };
    b.setAttribute("aria-label", uiText("recipe.timer", { time: rest }));
    b.addEventListener("click", () => {
      if (tick !== undefined || b.classList.contains("rc-timer--done")) {
        b.classList.remove("rc-timer--done");
        stop();
        return;
      }
      const end = Date.now() + waitMs(amountOf(b));
      b.classList.add("rc-timer--on");
      const paint = (): void => {
        const left = end - Date.now();
        if (left > 0) {
          label.textContent = uiText("recipe.timerLeft", { time: clock(left) });
          return;
        }
        stop();
        b.classList.add("rc-timer--done");
        label.textContent = uiText("recipe.timerDone");
        say(uiText("recipe.timeUp", { step: rest }));
      };
      paint();
      tick = setInterval(paint, 1000);
    });
  }

  // The cut list as CSV, as shown now: the counts built N times, in the units on screen.
  const copy = $<HTMLButtonElement>("[data-pj-copy]", root);
  const table = $<HTMLTableElement>("[data-pj-cuts]", root);
  if (copy && table) {
    copy.hidden = false;
    copy.addEventListener("click", () => {
      const rows = $$<HTMLTableRowElement>("tr", table).map((tr) =>
        $$<HTMLElement>("th, td", tr).map((c) => (c.textContent as string).trim()),
      );
      void copyText(copy, csv(rows)).then((ok) => {
        if (ok) say(uiText("project.cutsCopied"));
        return ok;
      });
    });
  }

  const aids = $<HTMLElement>("[data-pj-aids]", root);
  if (aids) aids.hidden = false;
  render();
};

/** Wires the project on this page, if it says how to make it. */
export const initProject = (): void => {
  for (const root of $$<HTMLElement>("[data-project]")) if ($(".pj-make", root)) initOne(root);
};
