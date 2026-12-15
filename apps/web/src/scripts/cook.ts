// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Cooking: step timers that keep running wherever you are, cook mode on a recipe page (one large
 * step at a time, full screen, the screen kept on), and cooking several recipes at once. Recipes
 * join a cooking set with their Add to cook buttons; the set lives in this browser and a small tray
 * opens it at /lab/recipes/cook/, where each recipe has its own panel and current step, every timer
 * shares one strip and the shopping lists merge into one.
 *
 * @module
 */

import { $, $$, closest } from "./dom";
import { uiText } from "./strings";
import { amountText, celsius, convert, type Amount, type System } from "../lib/recipe-units";

/* ---------- the cooking set and each recipe's saved choices ---------- */

/** Where the cooking set is kept: the recipes' slugs, in the order they were added. */
export const SET_KEY = "cook.set";
/** Where each recipe's current step in the combined view is kept, by slug. */
const AT_KEY = "cook.at";

const read = <T>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return v === null ? fallback : (v as T);
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows may refuse; the page still works for this visit.
  }
};

/** The cooking set's slugs. */
export const readSet = (): string[] => {
  const v = read<unknown>(SET_KEY, []);
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
};

/** Puts a recipe in the set, or takes it out. */
const toggleInSet = (slug: string, on: boolean): string[] => {
  const set = readSet().filter((s) => s !== slug);
  if (on) set.push(slug);
  write(SET_KEY, set);
  return set;
};

/** A swap a recipe offers for one ingredient. */
export interface Swap {
  readonly use: string;
  readonly ratio: number;
  readonly unit?: string | undefined;
  readonly note?: string | undefined;
}

/** A recipe's choices as its page saved them: scale, units and swaps. */
export interface Choices {
  readonly scale: number;
  readonly system: System;
  readonly swaps: Readonly<Record<string, number>>;
}

/**
 * A recipe's saved choices, from the `recipe.<slug>` key its page writes, with anything missing or
 * unreadable at 1×, US units and no swaps.
 */
export const choicesOf = (slug: string): Choices => {
  const v = read<Partial<Record<keyof Choices, unknown>>>(`recipe.${slug}`, {});
  const scale = Number(v.scale);
  return {
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    system: v.system === "metric" ? "metric" : "us",
    swaps: v.swaps && typeof v.swaps === "object" ? (v.swaps as Record<string, number>) : {},
  };
};

/* ---------- timers ---------- */

/** An amount from an element's data. */
const amountFrom = (el: HTMLElement): Amount => ({
  from: Number(el.dataset["from"]),
  to: el.dataset["to"] ? Number(el.dataset["to"]) : undefined,
  unit: el.dataset["unit"] ?? "",
  fixed: "fixed" in el.dataset,
});

/** Milliseconds in a timer's amount, from the end of its range. */
export const timerMs = (a: Amount): number => {
  const n = a.to ?? a.from;
  const minutes = /^h/i.test(a.unit) ? n * 60 : /^s/i.test(a.unit) ? n / 60 : n;
  return Math.round(minutes * 60_000);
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
    // No sound; the announcement and the strip still say it.
  }
};

/** One running or finished timer. */
interface Run {
  readonly id: string;
  /** What it times, such as "Step 3" or "Chili, step 3". */
  readonly what: string;
  readonly end: number;
  done: boolean;
}

/** Every timer started on this page, by id. They count to an end time, so a hidden tab can't slow them. */
const runs = new Map<string, Run>();
let ticking = 0;
/** Nothing to do, or nothing to undo. */
const noop = (): void => {};

/** Where the page announces a finished timer: set by whichever view starts the timers. */
let announce: (text: string) => void = noop;
/** The strips that show the timers. */
const strips = new Set<HTMLElement>();

const tick = (): void => {
  const now = Date.now();
  for (const run of runs.values())
    if (!run.done && run.end <= now) {
      run.done = true;
      beep();
      navigator.vibrate?.([200, 100, 200]);
      announce(uiText("recipe.timeUp", { step: run.what }));
    }
  if (![...runs.values()].some((r) => !r.done)) {
    clearInterval(ticking);
    ticking = 0;
  }
  paint();
};

const startTimer = (id: string, what: string, ms: number): void => {
  runs.set(id, { id, what, end: Date.now() + ms, done: false });
  if (!ticking) ticking = window.setInterval(tick, 250);
  paint();
};

const stopTimer = (id: string): void => {
  runs.delete(id);
  paint();
};

/** Brings every timer button and strip up to date. */
const paint = (): void => {
  const now = Date.now();
  for (const b of $$<HTMLButtonElement>(".rc-timer[data-timer]")) {
    const run = runs.get(b.dataset["timer"] ?? "");
    const label = $<HTMLElement>("span", b);
    const base = b.dataset["base"] ?? "";
    const on = Boolean(run && !run.done);
    b.classList.toggle("rc-timer--on", on);
    b.classList.toggle("rc-timer--done", Boolean(run?.done));
    const shown = run && on ? uiText("recipe.timerLeft", { time: clock(run.end - now) }) : base;
    if (label) label.textContent = shown;
    // The name starts with the words on the button, as speech input expects.
    b.setAttribute(
      "aria-label",
      on
        ? `${shown}. ${uiText("recipe.timerStop", { what: base })}`
        : uiText("recipe.timer", { time: base }),
    );
  }
  for (const strip of strips) paintStrip(strip, now);
};

/** One strip: a button for each timer, which stops it (or, once done, clears it). */
const paintStrip = (strip: HTMLElement, now: number): void => {
  const list = $<HTMLElement>("[data-ck-runs]", strip) ?? strip;
  const have = new Map(
    $$<HTMLButtonElement>("[data-ck-run]", list).map((b) => [b.dataset["ckRun"], b]),
  );
  for (const [id, b] of have) if (!runs.has(id ?? "")) b.closest("li")?.remove();
  for (const run of runs.values()) {
    let b = have.get(run.id);
    if (!b) {
      const li = document.createElement("li");
      b = document.createElement("button");
      b.type = "button";
      b.className = "ck-run";
      b.dataset["ckRun"] = run.id;
      const what = document.createElement("span");
      what.className = "ck-run-what";
      what.textContent = run.what;
      const left = document.createElement("b");
      left.className = "ck-run-left";
      const stop = document.createElement("span");
      stop.className = "vh";
      stop.textContent = `. ${uiText("recipe.timerStop", { what: run.what })}`;
      b.append(what, left, stop);
      li.append(b);
      list.append(li);
    }
    b.classList.toggle("ck-run--done", run.done);
    const left = $<HTMLElement>(".ck-run-left", b);
    if (left) left.textContent = run.done ? uiText("recipe.timerDone") : clock(run.end - now);
  }
  strip.hidden = runs.size === 0;
};

/** Shows the page's timers in a strip. */
const mountStrip = (strip: HTMLElement): void => {
  strips.add(strip);
  strip.addEventListener("click", (e) => {
    const b = closest<HTMLButtonElement>(e, "[data-ck-run]");
    if (b) stopTimer(b.dataset["ckRun"] ?? "");
  });
  paint();
};

/** Readies one timer button: its words at rest, and its id. */
const prepTimer = (b: HTMLButtonElement, id: string): void => {
  b.dataset["base"] ??= amountText(amountFrom(b));
  b.dataset["timer"] ??= id;
};

/**
 * Starts or stops a timer when one of its buttons in `scope` is pressed.
 *
 * @param what What a button's timer times, for the strip and the announcement.
 */
const wireTimers = (scope: HTMLElement, what: (b: HTMLButtonElement) => string): void => {
  scope.addEventListener("click", (e) => {
    const b = closest<HTMLButtonElement>(e, ".rc-timer[data-timer]");
    if (!b) return;
    const id = b.dataset["timer"] ?? "";
    if (runs.get(id)?.done === false) stopTimer(id);
    else startTimer(id, what(b), timerMs(amountFrom(b)));
  });
};

/* ---------- keeping the screen on ---------- */

/**
 * Keeps the screen on where the browser can, asking again whenever the page comes back into view
 * (the browser lets go when it's hidden).
 *
 * @returns A function that lets the screen sleep again.
 */
export const keepAwake = (): (() => void) => {
  if (!("wakeLock" in navigator)) return noop;
  let on = true;
  let lock: WakeLockSentinel | undefined;
  const get = async (): Promise<void> => {
    if (!on || lock || document.visibilityState !== "visible") return;
    const got = await navigator.wakeLock.request("screen").catch(() => undefined);
    if (!on) return void got?.release();
    lock = got;
    lock?.addEventListener("release", () => {
      lock = undefined;
    });
  };
  const seen = (): void => void get();
  document.addEventListener("visibilitychange", seen);
  void get();
  return () => {
    on = false;
    document.removeEventListener("visibilitychange", seen);
    void lock?.release();
    lock = undefined;
  };
};

/* ---------- moving through steps ---------- */

/** Whether a key press belongs to a form field rather than to the steps. */
const typing = (e: KeyboardEvent): boolean =>
  e.altKey ||
  e.ctrlKey ||
  e.metaKey ||
  (e.target instanceof HTMLElement && Boolean(e.target.closest("input, select, textarea")));

/** A step's words alone, without the amounts beside its ingredients, for the step list. */
const wordsOf = (p: Element | null | undefined): string => {
  if (!p) return "";
  const copy = p.cloneNode(true) as Element;
  for (const amt of copy.querySelectorAll(".amt")) amt.remove();
  return copy.textContent ?? "";
};

/** The overview's jump buttons: a number and the step's first words. */
const fillOverview = (ol: HTMLElement, texts: readonly string[], go: (i: number) => void): void => {
  ol.replaceChildren(
    ...texts.map((text, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ck-jump";
      b.dataset["ckJump"] = String(i);
      const n = document.createElement("span");
      n.className = "ck-jump-n";
      n.textContent = String(i + 1);
      const words = document.createElement("span");
      words.className = "ck-jump-text";
      words.textContent = text.replace(/\s+/g, " ").trim();
      b.append(n, words);
      b.addEventListener("click", () => go(i));
      li.append(b);
      return li;
    }),
  );
};

/** Marks the overview's current step and keeps it in view. */
const markOverview = (ol: HTMLElement, at: number): void => {
  for (const b of $$<HTMLButtonElement>("[data-ck-jump]", ol)) {
    const here = Number(b.dataset["ckJump"]) === at;
    if (here) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
    if (here && ol.offsetParent) b.scrollIntoView({ block: "nearest" });
  }
};

/* ---------- cook mode on a recipe page ---------- */

/** Cook mode: the recipe full screen, one large step at a time. */
const initCookMode = (root: HTMLElement, say: (text: string) => void): void => {
  const dialog = $<HTMLDialogElement>("[data-ck-dialog]", root);
  const open = $<HTMLButtonElement>("[data-rc-cook]", root);
  if (!dialog || !open) return;
  const steps = $$<HTMLElement>(".rc-step", root);
  const main = $<HTMLElement>("[data-ck-main]", dialog);
  const body = $<HTMLElement>("[data-ck-step]", dialog);
  const ings = $<HTMLElement>("[data-ck-ings]", dialog);
  const count = $<HTMLElement>("[data-ck-count]", dialog);
  const ov = $<HTMLElement>("[data-ck-ov]", dialog);
  const prev = $<HTMLButtonElement>("[data-ck-prev]", dialog);
  const next = $<HTMLButtonElement>("[data-ck-next]", dialog);
  const toggle = $<HTMLButtonElement>("[data-ck-toggle]", dialog);
  const live = $<HTMLElement>("[data-ck-live]", dialog);
  const strip = $<HTMLElement>("[data-ck-timers]", dialog);
  if (strip) mountStrip(strip);
  announce = (text) => (dialog.open && live ? (live.textContent = text) : say(text));
  let at = 0;
  let sleep = noop;

  /** Shows or hides the step list, on screens too narrow to show it beside the step. */
  const showList = (on: boolean): void => {
    dialog.classList.toggle("ck--ov", on);
    toggle?.setAttribute("aria-expanded", String(on));
  };

  const show = (): void => {
    const st = steps[at];
    if (!st) return;
    if (count) count.textContent = uiText("recipe.step", { n: at + 1, total: steps.length });
    const p = $<HTMLElement>("p", st)?.cloneNode(true) as HTMLElement | undefined;
    if (body && p) {
      p.className = "ck-big";
      body.replaceChildren(p);
    }
    if (ings)
      ings.replaceChildren(
        ...(st.dataset["uses"] ?? "")
          .split(" ")
          .filter(Boolean)
          .map((i) => {
            const row = $<HTMLElement>(`[data-rc-ing="${i}"]`, root);
            const li = document.createElement("li");
            const amt = [".amt", ".amt-words"]
              .map((s) => (row ? $<HTMLElement>(s, row)?.textContent : "") ?? "")
              .filter(Boolean)
              .join(" ");
            if (amt) {
              const b = document.createElement("b");
              b.className = "amt";
              b.textContent = amt;
              li.append(b, " ");
            }
            li.append(row ? ($<HTMLElement>(".ing-name", row)?.textContent ?? "") : "");
            return li;
          }),
      );
    $<HTMLElement>("[data-ck-ings-h]", dialog)?.toggleAttribute(
      "hidden",
      !(st.dataset["uses"] ?? "").trim(),
    );
    if (prev) prev.disabled = at === 0;
    if (next) next.disabled = at === steps.length - 1;
    if (ov) markOverview(ov, at);
    if (main) main.scrollTop = 0;
    paint();
  };
  const go = (i: number): void => {
    // Moving on crosses off the step you leave, as a tap on it does on the page.
    if (i > at) steps[at]?.classList.add("rc-done");
    at = Math.max(0, Math.min(steps.length - 1, i));
    showList(false);
    show();
  };

  open.addEventListener("click", () => {
    // Pick up at the first step not yet crossed off.
    const first = steps.findIndex((s) => !s.classList.contains("rc-done"));
    at = first < 0 ? 0 : first;
    if (ov)
      fillOverview(
        ov,
        steps.map((s) => wordsOf($<HTMLElement>("p", s))),
        go,
      );
    showList(false);
    show();
    dialog.showModal();
    document.documentElement.classList.add("ck-open");
    sleep = keepAwake();
    next?.focus();
  });
  dialog.addEventListener("close", () => {
    sleep();
    document.documentElement.classList.remove("ck-open");
  });
  dialog.addEventListener("keydown", (e) => {
    if (typing(e)) return;
    if (e.key === "ArrowRight") go(at + 1);
    else if (e.key === "ArrowLeft") go(at - 1);
    else return;
    e.preventDefault();
  });
  prev?.addEventListener("click", () => go(at - 1));
  next?.addEventListener("click", () => go(at + 1));
  toggle?.addEventListener("click", () => showList(!dialog.classList.contains("ck--ov")));
  $<HTMLButtonElement>("[data-ck-close]", dialog)?.addEventListener("click", () => dialog.close());
};

/* ---------- the Add to cook buttons and the tray ---------- */

let setWired = false;

/** Brings every Add to cook button and the tray up to date with the set. */
const paintSet = (): void => {
  const set = readSet();
  for (const b of $$<HTMLButtonElement>("[data-ck-add]")) {
    b.hidden = false;
    b.setAttribute("aria-pressed", String(set.includes(b.dataset["ckAdd"] ?? "")));
  }
  for (const tray of $$<HTMLElement>("[data-ck-tray]")) {
    const known = JSON.parse(tray.dataset["recipes"] ?? "{}") as Record<string, [string, string]>;
    const mine = set.filter((s) => known[s]);
    tray.hidden = mine.length === 0;
    const n = $<HTMLElement>("[data-ck-count]", tray);
    if (n) n.textContent = String(mine.length);
    $<HTMLElement>("[data-ck-tray-list]", tray)?.replaceChildren(
      ...mine.map((slug) => {
        const [title, href] = known[slug] ?? ["", ""];
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = href;
        a.textContent = title;
        const x = document.createElement("button");
        x.type = "button";
        x.className = "ck-drop";
        x.dataset["ckDrop"] = slug;
        x.setAttribute("aria-label", uiText("recipe.cookRemove", { title }));
        x.textContent = "×";
        li.append(a, x);
        return li;
      }),
    );
  }
};

/** Wires the Add to cook buttons and the tray on this page: once, whoever asks. */
export const initCookSet = (): void => {
  if (setWired) {
    // A page brought in by the tab band: the listeners are there, the page is new.
    paintSet();
    return;
  }
  setWired = true;
  document.addEventListener("click", (e) => {
    const add = closest<HTMLButtonElement>(e, "[data-ck-add]");
    const drop = closest<HTMLButtonElement>(e, "[data-ck-drop]");
    const clear = closest<HTMLButtonElement>(e, "[data-ck-clear]");
    if (add) {
      e.preventDefault();
      toggleInSet(add.dataset["ckAdd"] ?? "", add.getAttribute("aria-pressed") !== "true");
    } else if (drop) toggleInSet(drop.dataset["ckDrop"] ?? "", false);
    else if (clear) write(SET_KEY, []);
    else return;
    paintSet();
  });
  // Another tab changed the set.
  window.addEventListener("storage", (e) => {
    if (e.key === SET_KEY) paintSet();
  });
  paintSet();
};

/* ---------- a recipe page ---------- */

/**
 * Everything cooking on one recipe page: its timers, cook mode and its Add to cook button.
 *
 * @param root The recipe's element.
 * @param say Announces a line to screen readers on the page.
 */
export const initRecipeCook = (root: HTMLElement, say: (text: string) => void): void => {
  const slug = root.dataset["recipe"] ?? "";
  $$<HTMLButtonElement>(".rc-timer", root).forEach((b, i) => prepTimer(b, `${slug}-${i}`));
  wireTimers(root, (b) => uiText("recipe.stepShort", { n: b.dataset["step"] ?? "" }));
  announce = say;
  initCookMode(root, say);
  initCookSet();
  paint();
};

/* ---------- cooking several at once ---------- */

/** One ingredient as the combined view's data carries it. */
export interface CookIngredient {
  readonly name: string;
  readonly amount?: Amount | undefined;
  readonly words?: string | undefined;
}

/** One piece of a step, as on the recipe's page. */
export type CookPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "ingredient"; readonly index: number }
  | { readonly kind: "tool"; readonly name: string }
  | { readonly kind: "timer"; readonly amount: Amount };

/** One recipe, as the combined view's data carries it. */
export interface CookRecipe {
  readonly slug: string;
  readonly title: string;
  /** Grams in a cup, by ingredient (and by each swap's ingredient). */
  readonly weights: Readonly<Record<string, number>>;
  /** Each ingredient's swaps, by its number. */
  readonly swaps: readonly (readonly Swap[])[];
  readonly ingredients: readonly CookIngredient[];
  readonly steps: readonly {
    readonly n: number;
    readonly parts: readonly CookPart[];
    readonly uses: readonly number[];
  }[];
}

/** An ingredient's name and amount with a recipe's choices applied. */
export const ingredientAs = (
  r: CookRecipe,
  i: number,
  c: Choices,
): {
  name: string;
  amount?: (Amount & { metric: boolean }) | undefined;
  words?: string | undefined;
} => {
  const ing = r.ingredients[i];
  if (!ing) return { name: "" };
  const pick = c.swaps[String(i)] ?? -1;
  const sw = pick >= 0 ? r.swaps[i]?.[pick] : undefined;
  const name = sw?.use ?? ing.name;
  const base = ing.amount;
  if (!base) return { name, words: ing.words };
  const a: Amount = sw
    ? {
        ...base,
        from: base.from * sw.ratio,
        to: base.to && base.to * sw.ratio,
        unit: sw.unit ?? base.unit,
      }
    : base;
  return { name, amount: convert(a, c.scale, c.system, r.weights[name]), words: ing.words };
};

/** One line of the merged shopping list. */
export interface ShopLine {
  readonly name: string;
  /** The amounts, added up where they share a unit. */
  readonly amount: string;
  /** The recipes that use it. */
  readonly recipes: readonly string[];
}

/** One shopping line while it's being added up: a running sum for each unit. */
interface Tally {
  readonly name: string;
  readonly sums: Map<string, { from: number; to: number; ranged: boolean; metric: boolean }>;
  readonly words: string[];
  readonly recipes: string[];
}

/**
 * The shopping list for several recipes: one line an ingredient, amounts in the same unit added
 * together (grams with kilograms, milliliters with liters), others joined with a plus.
 */
export const shoppingList = (
  items: readonly {
    readonly name: string;
    readonly amount?: (Amount & { metric: boolean }) | undefined;
    readonly words?: string | undefined;
    readonly recipe: string;
  }[],
): ShopLine[] => {
  const BIG: Record<string, [string, number]> = { kg: ["g", 1000], l: ["ml", 1000] };
  const lines = new Map<string, Tally>();
  for (const it of items) {
    const key = it.name.toLowerCase();
    const line: Tally = lines.get(key) ?? {
      name: it.name,
      sums: new Map(),
      words: [],
      recipes: [],
    };
    lines.set(key, line);
    if (!line.recipes.includes(it.recipe)) line.recipes.push(it.recipe);
    if (it.words) line.words.push(it.words);
    if (!it.amount) continue;
    const [unit, k] = BIG[it.amount.unit] ?? [it.amount.unit, 1];
    const sum = line.sums.get(unit) ?? { from: 0, to: 0, ranged: false, metric: it.amount.metric };
    sum.from += it.amount.from * k;
    sum.to += (it.amount.to ?? it.amount.from) * k;
    sum.ranged ||= it.amount.to !== undefined;
    line.sums.set(unit, sum);
  }
  return [...lines.values()].map((line) => ({
    name: line.name,
    recipes: line.recipes,
    amount: [
      ...[...line.sums].map(([unit, s]) => {
        const up = (unit === "g" || unit === "ml") && s.from >= 1000;
        const f = up ? 1000 : 1;
        return amountText(
          {
            from: s.from / f,
            to: s.ranged ? s.to / f : undefined,
            unit: up ? (unit === "g" ? "kg" : "l") : unit,
          },
          s.metric,
        );
      }),
      ...line.words,
    ].join(" + "),
  }));
};

/** The combined view at /lab/recipes/cook/. */
export const initCookTogether = (): void => {
  const root = $<HTMLElement>("[data-ck-together]");
  const data = $<HTMLScriptElement>("[data-ck-data]");
  if (!root || !data) return;
  const all = JSON.parse(data.textContent || "[]") as CookRecipe[];
  const bySlug = new Map(all.map((r) => [r.slug, r]));
  const tpl = $<HTMLTemplateElement>("[data-ck-panel-tpl]", root);
  const clockTpl = $<HTMLTemplateElement>("[data-ck-clock-tpl]", root);
  const panels = $<HTMLElement>("[data-ck-panels]", root);
  const tabs = $<HTMLElement>("[data-ck-tabs]", root);
  const live = $<HTMLElement>("[data-ck-live]", root);
  const say = (text: string): void => {
    if (live) live.textContent = text;
  };
  announce = say;
  for (const el of $$<HTMLElement>("[data-ck-nojs]", root)) el.hidden = true;
  const strip = $<HTMLElement>("[data-ck-timers]", root);
  if (strip) mountStrip(strip);
  wireTimers(root, (b) => b.dataset["what"] ?? "");

  // Keeping the screen on: on by default here, where you came to cook.
  const awake = $<HTMLInputElement>("[data-ck-awake]", root);
  let sleep = noop;
  if (awake && "wakeLock" in navigator) {
    const row = $<HTMLElement>("[data-ck-awake-row]", root);
    if (row) row.hidden = false;
    awake.checked = true;
    sleep = keepAwake();
    awake.addEventListener("change", () => {
      sleep();
      sleep = awake.checked ? keepAwake() : noop;
    });
  }

  const at = read<Record<string, number>>(AT_KEY, {});
  let active = 0;
  /** Each shown recipe's own step mover, in panel order. */
  let movers: ((by: number) => void)[] = [];
  /** The shopping list as text, for the copy button. */
  let shopping = "";

  /** One step's words, with each ingredient's name and amount, its tools and its timers. */
  const stepNode = (r: CookRecipe, c: Choices, s: CookRecipe["steps"][number]): HTMLElement => {
    const p = document.createElement("p");
    p.className = "ck-big";
    let k = 0;
    for (const part of s.parts) {
      if (part.kind === "text") {
        const span = document.createElement("span");
        span.className = "rc-words";
        span.textContent = c.system === "metric" ? celsius(part.text) : part.text;
        p.append(span);
      } else if (part.kind === "tool") p.append(part.name);
      else if (part.kind === "timer") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "rc-timer";
        b.dataset["from"] = String(part.amount.from);
        if (part.amount.to !== undefined) b.dataset["to"] = String(part.amount.to);
        b.dataset["unit"] = part.amount.unit;
        b.dataset["what"] = `${r.title}, ${uiText("recipe.stepShort", { n: s.n }).toLowerCase()}`;
        const label = document.createElement("span");
        if (clockTpl) b.append(clockTpl.content.cloneNode(true));
        b.append(label);
        prepTimer(b, `${r.slug}-${s.n}-${k++}`);
        label.textContent = b.dataset["base"] ?? "";
        p.append(b);
      } else {
        const ing = ingredientAs(r, part.index, c);
        const span = document.createElement("span");
        span.className = "ing";
        const name = document.createElement("b");
        name.className = "ing-name";
        name.textContent = ing.name;
        span.append(name);
        if (ing.amount) {
          const amt = document.createElement("span");
          amt.className = "amt amt--step";
          amt.textContent = amountText(ing.amount, ing.amount.metric);
          span.append(amt);
        }
        p.append(span);
      }
    }
    return p;
  };

  /** Shows one panel and its tab, on screens too narrow to show them all. */
  const choose = (i: number): void => {
    active = i;
    $$<HTMLElement>("[data-ck-panel]", root).forEach((p, n) =>
      p.classList.toggle("ck-panel--on", n === i),
    );
    $$<HTMLButtonElement>("[data-ck-tab]", root).forEach((b, n) =>
      b.setAttribute("aria-pressed", String(n === i)),
    );
  };

  const build = (): void => {
    const set = readSet().filter((s) => bySlug.has(s));
    const chosen = set.map((s) => bySlug.get(s) as CookRecipe);
    const empty = $<HTMLElement>("[data-ck-empty]", root);
    const multi = $<HTMLElement>("[data-ck-multi]", root);
    if (empty) empty.hidden = chosen.length > 0;
    if (multi) multi.hidden = chosen.length === 0;
    root.style.setProperty("--ck-panels", String(Math.max(1, chosen.length)));
    movers = [];
    tabs?.replaceChildren(
      ...chosen.map((r, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset["ckTab"] = String(i);
        b.textContent = r.title;
        b.addEventListener("click", () => choose(i));
        return b;
      }),
    );
    if (tabs) tabs.hidden = chosen.length < 2;
    panels?.replaceChildren(
      ...chosen.map((r) => {
        const c = choicesOf(r.slug);
        const panel = (tpl?.content.firstElementChild?.cloneNode(true) ??
          document.createElement("section")) as HTMLElement;
        // The page draws each recipe's link itself, so no address is built here from data.
        const title = $<HTMLElement>("[data-ck-title]", panel);
        const link = $$<HTMLAnchorElement>("[data-ck-link]").find(
          (a) => a.dataset["ckLink"] === r.slug,
        );
        if (title && link) title.replaceWith(link.cloneNode(true));
        else if (title) title.textContent = r.title;
        const ov = $<HTMLElement>("[data-ck-ov]", panel);
        let n = Math.min(Math.max(0, at[r.slug] ?? 0), r.steps.length - 1);
        const show = (): void => {
          const s = r.steps[n];
          if (!s) return;
          const count = $<HTMLElement>("[data-ck-count]", panel);
          if (count) count.textContent = uiText("recipe.step", { n: n + 1, total: r.steps.length });
          $<HTMLElement>("[data-ck-step]", panel)?.replaceChildren(stepNode(r, c, s));
          $<HTMLElement>("[data-ck-ings-h]", panel)?.toggleAttribute("hidden", s.uses.length === 0);
          $<HTMLElement>("[data-ck-ings]", panel)?.replaceChildren(
            ...s.uses.map((i) => {
              const ing = ingredientAs(r, i, c);
              const li = document.createElement("li");
              const amt = [ing.amount && amountText(ing.amount, ing.amount.metric), ing.words]
                .filter(Boolean)
                .join(" ");
              if (amt) {
                const b = document.createElement("b");
                b.className = "amt";
                b.textContent = amt;
                li.append(b, " ");
              }
              li.append(ing.name);
              return li;
            }),
          );
          const prev = $<HTMLButtonElement>("[data-ck-prev]", panel);
          const next = $<HTMLButtonElement>("[data-ck-next]", panel);
          if (prev) prev.disabled = n === 0;
          if (next) next.disabled = n === r.steps.length - 1;
          if (ov) markOverview(ov, n);
          paint();
        };
        const go = (i: number): void => {
          n = Math.max(0, Math.min(r.steps.length - 1, i));
          at[r.slug] = n;
          write(AT_KEY, at);
          show();
        };
        if (ov)
          fillOverview(
            ov,
            r.steps.map((s) => wordsOf(stepNode(r, c, s))),
            (i) => {
              go(i);
              const d = ov.closest("details");
              if (d) d.open = false;
            },
          );
        $<HTMLButtonElement>("[data-ck-prev]", panel)?.addEventListener("click", () => go(n - 1));
        $<HTMLButtonElement>("[data-ck-next]", panel)?.addEventListener("click", () => go(n + 1));
        const drop = $<HTMLButtonElement>("[data-ck-remove]", panel);
        if (drop) {
          drop.setAttribute("aria-label", uiText("recipe.cookRemove", { title: r.title }));
          drop.addEventListener("click", () => {
            toggleInSet(r.slug, false);
            build();
          });
        }
        movers.push((by) => go(n + by));
        show();
        return panel;
      }),
    );
    choose(Math.min(active, Math.max(0, chosen.length - 1)));
    // The panels are in the page now, so their timer buttons can be brought up to date.
    paint();

    // One shopping list for all of them.
    const lines = shoppingList(
      chosen.flatMap((r) => {
        const c = choicesOf(r.slug);
        return r.ingredients.map((_, i) => ({ ...ingredientAs(r, i, c), recipe: r.title }));
      }),
    );
    $<HTMLElement>("[data-ck-shop]", root)?.replaceChildren(
      ...lines.map((l) => {
        const li = document.createElement("li");
        if (l.amount) {
          const b = document.createElement("b");
          b.className = "amt";
          b.textContent = l.amount;
          li.append(b, " ");
        }
        li.append(l.name);
        if (l.recipes.length > 1) {
          const who = document.createElement("span");
          who.className = "muted ck-shop-for";
          who.textContent = l.recipes.join(", ");
          li.append(" ", who);
        }
        return li;
      }),
    );
    shopping = lines.map((l) => [l.amount, l.name].filter(Boolean).join(" ")).join("\n");
  };

  $<HTMLButtonElement>("[data-ck-copy]", root)?.addEventListener("click", () => {
    void navigator.clipboard?.writeText(shopping).then(() => say(uiText("recipe.copied")));
  });

  // The arrow keys move the recipe you're in: the one holding focus, else the one shown.
  document.addEventListener("keydown", (e) => {
    if (typing(e) || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    const here = document.activeElement?.closest("[data-ck-panel]");
    const i = here ? $$<HTMLElement>("[data-ck-panel]", root).indexOf(here as HTMLElement) : active;
    const move = movers[i];
    if (!move) return;
    move(e.key === "ArrowRight" ? 1 : -1);
    e.preventDefault();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === SET_KEY) build();
  });
  build();
};
