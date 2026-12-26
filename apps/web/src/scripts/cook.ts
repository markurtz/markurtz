// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Cooking and building: step timers that keep running wherever you are, and the dock. Cook on a
 * recipe, or Build on a project's guide, adds it to the dock and opens it. The dock holds one
 * recipe or guide or several and keeps them, their steps, their timers and a guide's ticked
 * materials in this browser, so it is still there on a list, on another page or after a reload.
 * Closed, it is a bar at the foot of the window with where each one is and its next timer; open,
 * it covers the page with each one's current step, every timer and one shopping or materials list
 * for all of them.
 *
 * @module
 */

import { $, $$, closest, copyText } from "./dom";
import { uiText } from "./strings";
import type { ClientKey } from "../i18n/ui";
import type { CookRecipe, Swap } from "../lib/cook-data";
import {
  amountText,
  celsius,
  convert,
  swapAmount,
  type Amount,
  type System,
} from "../lib/recipe-units";

/**
 * A path from the site's root as an address on this page, wherever the page sits. A link the dock
 * kept from an earlier version, written from its guide's own page, lands at the same place.
 */
const fromRoot = (path: string): string =>
  new URL(
    path.replace(/^(?:\.\.\/)+/, ""),
    new URL(document.body.dataset["root"] ?? "/", location.href),
  ).href;

export type { CookIngredient, CookPart, CookRecipe, Swap } from "../lib/cook-data";

/* ---------- what the dock keeps ---------- */

/** The recipes in the dock: their slugs, in the order they were added. */
const SET_KEY = "cook.set";
/** Each recipe in the dock, as its page carried it, by slug. */
const DATA_KEY = "cook.recipes";
/** Each recipe's current step in the dock, by slug. */
const AT_KEY = "cook.at";
/** Every timer started, by id: what it times and when it ends. */
const TIMERS_KEY = "cook.timers";
/** What each guide's checklists have ticked, by slug: `<step>:m<material>`. Tools are not ticked. */
const TICKS_KEY = "cook.ticks";

/**
 * What this visit wrote, for when the browser won't store it (a private window, a full store): the
 * dock and its timers then still work until the page is left. Only the keys it couldn't save are
 * read from here; the rest still come from the store, as saved or as another tab changed them.
 */
const kept = new Map<string, string>();
const unsaved = new Set<string>();

/**
 * A saved value's text, from the store, or from this visit's own writes where the store wouldn't
 * keep it. The recipe page keeps its choices through this too, so the dock sees them either way.
 */
const storedText = (key: string): string | null => {
  if (!unsaved.has(key))
    try {
      return localStorage.getItem(key);
    } catch {
      // A store that won't even read: only this visit's own writes are left.
    }
  return kept.get(key) ?? null;
};
const read = <T>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(storedText(key) ?? "null") as unknown;
    // A list where a table belongs, or a table where a list does, is as unreadable as no value.
    return v === null ||
      typeof v !== typeof fallback ||
      Array.isArray(v) !== Array.isArray(fallback)
      ? fallback
      : (v as T);
  } catch {
    return fallback;
  }
};
/** Saves a value as JSON: in the store, or for this visit where the store won't keep it. */
export const store = (key: string, value: unknown): void => {
  const text = JSON.stringify(value);
  kept.set(key, text);
  try {
    localStorage.setItem(key, text);
    unsaved.delete(key);
  } catch {
    unsaved.add(key);
  }
};

/** The dock's slugs. */
export const readSet = (): string[] => {
  const v = read<unknown>(SET_KEY, []);
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
};

/** A kept recipe the dock can show: one an older or broken copy left half-made is dropped. */
const isCookRecipe = (r: unknown): r is CookRecipe => {
  const v = r as Partial<Record<keyof CookRecipe, unknown>> | null;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof v.slug === "string" &&
    typeof v.title === "string" &&
    Array.isArray(v.steps) &&
    Array.isArray(v.ingredients) &&
    Array.isArray(v.swaps) &&
    typeof v.weights === "object" &&
    v.weights !== null
  );
};

const readData = (): Record<string, CookRecipe> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(DATA_KEY, {})).filter(([, r]) => isCookRecipe(r)),
  ) as Record<string, CookRecipe>;
const readAt = (): Record<string, number> => read<Record<string, number>>(AT_KEY, {});
const readTicks = (): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(TICKS_KEY, {})).flatMap(([k, v]) =>
      Array.isArray(v) ? [[k, v.filter((x): x is string => typeof x === "string")]] : [],
    ),
  );

/** The recipes in the dock, in the order they were added. */
export const dockRecipes = (): CookRecipe[] => {
  const data = readData();
  return readSet().flatMap((s) => (data[s] ? [data[s]] : []));
};

/** Keeps a recipe's latest copy, so the dock shows it as its page is now. */
const remember = (r: CookRecipe): void => store(DATA_KEY, { ...readData(), [r.slug]: r });

/** Puts a recipe in the dock, last, unless it is already there. */
export const addToDock = (r: CookRecipe): void => {
  remember(r);
  const set = readSet();
  if (!set.includes(r.slug)) store(SET_KEY, [...set, r.slug]);
};

/** Takes a recipe out of the dock, with its step and its timers. */
export const removeFromDock = (slug: string): void => {
  store(
    SET_KEY,
    readSet().filter((s) => s !== slug),
  );
  const data = readData();
  delete data[slug];
  store(DATA_KEY, data);
  const at = readAt();
  delete at[slug];
  store(AT_KEY, at);
  const ticks = readTicks();
  delete ticks[slug];
  store(TICKS_KEY, ticks);
  store(
    TIMERS_KEY,
    Object.fromEntries(Object.entries(readTimers()).filter(([id]) => !timerOf(slug, id))),
  );
};

/** Empties the dock: every recipe, step, timer and checklist. */
export const clearDock = (): void => {
  for (const key of [SET_KEY, DATA_KEY, AT_KEY, TIMERS_KEY, TICKS_KEY])
    store(key, key === SET_KEY ? [] : {});
};

/** A recipe's choices as its page saved them: scale, units and swaps. */
interface Choices {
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
    swaps:
      v.swaps && typeof v.swaps === "object" && !Array.isArray(v.swaps)
        ? Object.fromEntries(
            Object.entries(v.swaps).filter(([, n]) => typeof n === "number" && Number.isInteger(n)),
          )
        : {},
  };
};

/* ---------- timers ---------- */

/** An amount from an element's data. */
export const amountFrom = (el: HTMLElement): Amount => ({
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
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};

/** The one sound player the page keeps; browsers allow only a few. */
let audio: AudioContext | undefined;

/**
 * Makes the sound player ready during a press. Browsers let a page play sound only once a press
 * has woken its player, and a timer ends minutes after the press that started it.
 */
const wakeSound = (): AudioContext | undefined => {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    // No sound here; the announcement and the dock still say it.
  }
  return audio;
};

/** Plays the beep now; the player must be awake, or its clock stands still. */
const play = (ac: AudioContext): void => {
  try {
    const o = ac.createOscillator();
    const gain = ac.createGain();
    const end = ac.currentTime + 0.6;
    o.frequency.value = 880;
    // Fades out rather than stopping at full volume, which clicks.
    gain.gain.setValueAtTime(1, ac.currentTime);
    gain.gain.linearRampToValueAtTime(0, end);
    o.connect(gain).connect(ac.destination);
    o.start();
    o.stop(end);
    o.addEventListener("ended", () => {
      o.disconnect();
      gain.disconnect();
    });
  } catch {
    // No sound; the announcement and the dock still say it.
  }
};

/** A short beep for a timer that's done, where the browser allows sound. */
const beep = (): void => {
  try {
    audio ??= new AudioContext();
  } catch {
    return;
  }
  const ac = audio;
  if (ac.state === "suspended")
    void ac.resume().then(
      () => play(ac),
      () => undefined,
    );
  else play(ac);
};

/** One timer: what it times, such as "Chili, step 3", and when it ends. */
interface Timer {
  readonly what: string;
  readonly end: number;
}

/** Every timer, by id, with anything unreadable left out. */
export const readTimers = (): Record<string, Timer> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(TIMERS_KEY, {})).filter(
      ([, t]) =>
        typeof t === "object" &&
        t !== null &&
        typeof (t as Timer).what === "string" &&
        typeof (t as Timer).end === "number",
    ),
  ) as Record<string, Timer>;

/** How long the dock's live line stays empty before it says the same words again. */
const SAY_AGAIN_MS = 60;

/** Timers whose end this page has already announced, or that had ended before it opened. */
const rang = new Set<string>();
let ticking = 0;
/** Nothing to do, or nothing to undo. */
const noop = (): void => {};
/** Where the page announces a finished timer. */
let announce: (text: string) => void = noop;
/** Whatever else shows the timers: the dock. */
const painters = new Set<(now: number, timers: Record<string, Timer>) => void>();

const tick = (): void => {
  const now = Date.now();
  const timers = readTimers();
  // Timers that end together are said together, so none is lost under the next.
  const ended: string[] = [];
  for (const [id, t] of Object.entries(timers))
    if (t.end <= now && !rang.has(id)) {
      rang.add(id);
      ended.push(uiText("recipe.timeUp", { step: t.what }));
    }
  if (ended.length > 0) {
    beep();
    navigator.vibrate?.([200, 100, 200]);
    announce(ended.join(" "));
  }
  if (!Object.values(timers).some((t) => t.end > now)) {
    clearInterval(ticking);
    ticking = 0;
  }
  paint(timers);
};

/** Counts down while any timer runs. */
const keepTicking = (): void => {
  const now = Date.now();
  if (!ticking && Object.values(readTimers()).some((t) => t.end > now))
    ticking = window.setInterval(tick, 250);
};

const startTimer = (id: string, what: string, ms: number): void => {
  rang.delete(id);
  store(TIMERS_KEY, { ...readTimers(), [id]: { what, end: Date.now() + ms } });
  keepTicking();
  paint();
};

const stopTimer = (id: string): void => {
  const timers = readTimers();
  delete timers[id];
  store(TIMERS_KEY, timers);
  paint();
};

/** Brings every timer button, and the dock, up to date. */
const paint = (timers: Record<string, Timer> = readTimers()): void => {
  const now = Date.now();
  for (const b of $$<HTMLButtonElement>(".rc-timer[data-timer]")) {
    const t = timers[b.dataset["timer"] as string];
    const label = $<HTMLElement>("span", b);
    const base = b.dataset["base"] as string;
    const on = Boolean(t && t.end > now);
    b.classList.toggle("rc-timer--on", on);
    b.classList.toggle("rc-timer--done", Boolean(t && !on));
    const shown = t && on ? uiText("recipe.timerLeft", { time: clock(t.end - now) }) : base;
    if (label) label.textContent = shown;
    // The name starts with the words on the button, as speech input expects.
    b.setAttribute(
      "aria-label",
      on
        ? `${shown}. ${uiText("recipe.timerStop", { what: base })}`
        : uiText("recipe.timer", { time: base }),
    );
  }
  for (const p of painters) p(now, timers);
};

/** Readies one timer button: its words at rest, its id and what it times. */
const prepTimer = (b: HTMLButtonElement, id: string, what: string): void => {
  b.dataset["base"] ??= amountText(amountFrom(b));
  b.dataset["timer"] ??= id;
  b.dataset["what"] ??= what;
};

/** What a recipe's timer times, for the dock and the announcement. */
const timerWhat = (title: string, n: number | string): string =>
  `${title}, ${uiText("recipe.stepShort", { n }).toLowerCase()}`;

let wired = false;

/** Starts and stops timers from any button on the page, and follows other tabs: once. */
const wire = (): void => {
  if (wired) return;
  wired = true;
  // Timers that ended before this page opened show as done, without a beep.
  const now = Date.now();
  for (const [id, t] of Object.entries(readTimers())) if (t.end <= now) rang.add(id);
  document.addEventListener("click", (e) => {
    const b = closest<HTMLButtonElement>(e, ".rc-timer[data-timer]");
    const run = closest<HTMLButtonElement>(e, "[data-dock-run]");
    if (b) {
      const id = b.dataset["timer"] as string;
      if ((readTimers()[id]?.end ?? 0) > Date.now()) stopTimer(id);
      else {
        wakeSound();
        startTimer(id, b.dataset["what"] ?? "", timerMs(amountFrom(b)));
      }
    } else if (run) stopTimer(run.dataset["dockRun"] as string);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === TIMERS_KEY) {
      // A timer another tab started again rings here again when it ends.
      const at = Date.now();
      for (const [id, t] of Object.entries(readTimers())) if (t.end > at) rang.delete(id);
      keepTicking();
    }
    // Another tab changed what the dock shows: its recipes, a step, a tick or a choice, or it
    // cleared everything (no key).
    const shown = [SET_KEY, DATA_KEY, AT_KEY, TICKS_KEY];
    if (e.key === null || shown.includes(e.key) || e.key.startsWith("recipe.")) dock?.render();
    paint();
  });
  keepTicking();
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

/* ---------- amounts and the shopping list ---------- */

/** An ingredient's name and amount with a recipe's choices applied. */
export const ingredientAs = (
  r: CookRecipe,
  i: number,
  c: Choices,
): {
  name: string;
  amount?: (Amount & { metric: boolean }) | undefined;
  words?: string | undefined;
  /** The swap chosen leaves it out: it keeps its name, with no amount. */
  out?: true | undefined;
} => {
  const ing = r.ingredients[i];
  if (!ing) return { name: "" };
  const pick = c.swaps[String(i)] ?? -1;
  const sw: Swap | undefined = pick >= 0 ? r.swaps[i]?.[pick] : undefined;
  if (sw?.out) return { name: ing.name, out: true };
  const name = sw?.use ?? ing.name;
  const base = ing.amount;
  if (!base) return { name, words: ing.words };
  const a = sw ? swapAmount(base, sw) : base;
  if (!a) return { name, words: ing.words };
  return { name, amount: convert(a, c.scale, c.system, r.weights[name]), words: ing.words };
};

/** An ingredient's amount as words: "2 cups", "a pinch", or both. */
const amountOf = (ing: ReturnType<typeof ingredientAs>): string =>
  [ing.amount && amountText(ing.amount, ing.amount.metric), ing.words].filter(Boolean).join(" ");

/** One line of the merged shopping list. */
interface ShopLine {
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

/* ---------- the dock ---------- */

/** The dock on this page. */
interface Dock {
  /** Shows what is in it now; hides it when it's empty. */
  render(): void;
  open(): void;
  close(): void;
}

let dock: Dock | undefined;
/** The element the dock was readied on, and how to let it go. */
let dockRoot: HTMLElement | undefined;
let dropDock = noop;

/** Where a recipe is in the dock: its step's index, kept in range. */
const stepAt = (r: CookRecipe, at: Record<string, number>): number =>
  Math.min(Math.max(0, Math.trunc(at[r.slug] ?? 0)), Math.max(0, r.steps.length - 1));

/** The id of a recipe's timer, counted across all its steps as its page counts them. */
const timerId = (slug: string, k: number): string => `${slug}-t${k}`;

/**
 * Whether a timer is one of a recipe's: its id is the slug, "-t" and a number, so "chili" doesn't
 * claim "chili-tacos"'s timers.
 *
 * @param slug The recipe's slug.
 * @param id The timer's id.
 */
const timerOf = (slug: string, id: string): boolean =>
  id.startsWith(`${slug}-t`) && /^\d+$/.test(id.slice(slug.length + 2));

/**
 * One step's words, with each ingredient's name and amount, its tools and its timers.
 *
 * @param first The number of the step's first timer among the recipe's timers.
 * @param clockTpl The clock icon, for the timer buttons.
 */
const stepNode = (
  r: CookRecipe,
  c: Choices,
  s: CookRecipe["steps"][number],
  first: number,
  clockTpl: HTMLTemplateElement | null,
): HTMLElement => {
  const p = document.createElement("p");
  p.className = "dock-big";
  let k = first;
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
      const label = document.createElement("span");
      if (clockTpl) b.append(clockTpl.content.cloneNode(true));
      b.append(label);
      prepTimer(b, timerId(r.slug, k++), timerWhat(r.title, s.n));
      label.textContent = b.dataset["base"] as string;
      p.append(b);
    } else {
      const ing = ingredientAs(r, part.index, c);
      const span = document.createElement("span");
      span.className = "ing";
      const name = document.createElement("b");
      name.className = ing.out ? "ing-name ing-out" : "ing-name";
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

/** How many timers a recipe's steps before step `i` hold. */
const timersBefore = (r: CookRecipe, i: number): number =>
  r.steps.slice(0, i).reduce((n, s) => n + s.parts.filter((p) => p.kind === "timer").length, 0);

/**
 * Makes everything on the page but `el` and the site header inert while `el` covers it, so focus
 * can't move behind it.
 *
 * @returns A function that gives the page back.
 */
const coverAround = (el: HTMLElement): (() => void) => {
  const made: HTMLElement[] = [];
  for (let at: HTMLElement | null = el; at && at !== document.body; at = at.parentElement)
    for (const sib of at.parentElement?.children ?? [])
      if (
        sib !== at &&
        sib instanceof HTMLElement &&
        !sib.inert &&
        !sib.matches(".site-head, script, template, [aria-live]") &&
        !sib.querySelector(".site-head")
      ) {
        sib.inert = true;
        made.push(sib);
      }
  return () => {
    for (const m of made) m.inert = false;
  };
};

/** A timer's row: a button that stops it, or clears it once done. */
const rowFor = (id: string, t: Timer): HTMLLIElement => {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.className = "dock-run";
  b.dataset["dockRun"] = id;
  const left = document.createElement("b");
  left.className = "dock-run-left";
  const what = document.createElement("span");
  what.textContent = t.what;
  const stop = document.createElement("span");
  stop.className = "vh";
  stop.textContent = `. ${uiText("recipe.timerStop", { what: t.what })}`;
  b.append(left, what, stop);
  li.append(b);
  return li;
};

/**
 * The dock's own words: "Cooking Chili", or "Cooking 2 recipes"; "Building Bench" for a guide, and
 * a count of both when it holds recipes and guides.
 */
export const dockTitle = (list: readonly CookRecipe[]): string => {
  const guides = list.filter((r) => r.kind === "guide").length;
  const one = list.length === 1 ? (list[0] as CookRecipe) : undefined;
  if (one) return uiText(guides ? "build.dockOne" : "recipe.dockOne", { title: one.title });
  if (guides === 0) return uiText("recipe.dockMany", { n: list.length });
  return uiText(guides === list.length ? "build.dockMany" : "build.dockMixed", { n: list.length });
};

/** One line of a guide step's checklist: a box and what it ticks off. */
const tickRow = (
  id: string,
  text: string,
  on: boolean,
  flip: (on: boolean) => void,
): HTMLLIElement => {
  const li = document.createElement("li");
  const label = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = on;
  box.dataset["tick"] = id;
  box.addEventListener("change", () => flip(box.checked));
  label.append(box, " ", text);
  li.append(label);
  return li;
};

/**
 * Readies the dock on this page, if it has one: once for each dock, so a page a tab band brings in
 * gets its own and the one it replaced lets go of its timers' painters and the screen.
 */
export const initDock = (): Dock | undefined => {
  const root = $<HTMLElement>("[data-dock='cook']") ?? undefined;
  if (dock && root === dockRoot) return dock;
  dropDock();
  dock = undefined;
  dockRoot = root;
  if (!root) return undefined;
  wire();
  const sheet = $<HTMLElement>("[data-dock-sheet]", root);
  const openBtn = $<HTMLButtonElement>("[data-dock-open]", root);
  const heading = $<HTMLElement>("[data-dock-heading]", root);
  const status = $<HTMLElement>("[data-dock-status]", root);
  const panels = $<HTMLElement>("[data-dock-panels]", root);
  const runs = $<HTMLElement>("[data-dock-runs]", root);
  const quiet = $<HTMLElement>("[data-dock-quiet]", root);
  const tpl = $<HTMLTemplateElement>("[data-dock-panel-tpl]", root);
  const clockTpl = $<HTMLTemplateElement>("[data-dock-clock-tpl]", root);
  const live = $<HTMLElement>("[data-dock-live]", root);
  let saying = 0;
  announce = (text) => {
    if (!live) return;
    clearTimeout(saying);
    // The same words twice are read once, so they are taken away first and put back.
    if (live.textContent === text) {
      live.textContent = "";
      saying = window.setTimeout(() => (live.textContent = text), SAY_AGAIN_MS);
    } else live.textContent = text;
  };
  let list: CookRecipe[] = [];
  let shopping = "";
  let sleep = noop;
  /** Puts the focus back on the page when the dock empties under it: its Cook button, or main. */
  const backToPage = (): void => {
    $<HTMLElement>("[data-rc-cook]")?.focus();
    if (sheet?.contains(document.activeElement) || document.activeElement === document.body) {
      const main = $<HTMLElement>("main");
      if (main && !main.hasAttribute("tabindex")) main.tabIndex = -1;
      main?.focus();
    }
  };
  /** Lets the page under the open sheet be used again. */
  let wake = noop;
  /**
   * Esc closes the open sheet wherever focus is, unless it closes something over it first: the
   * search box, or a header list that takes the key for itself.
   */
  const onEscape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || e.defaultPrevented || $("dialog[open]")) return;
    e.preventDefault();
    api.close();
  };

  /** The bar's line for each recipe: its next timer, or its step. */
  const paintStatus = (now: number, timers: Record<string, Timer>): void => {
    if (!status) return;
    const at = readAt();
    const lines = list.map((r) => {
      const ends = Object.entries(timers)
        .filter(([id, t]) => timerOf(r.slug, id) && t.end > now)
        .map(([, t]) => t.end);
      const next = ends.length ? Math.min(...ends) : undefined;
      return `${r.title} · ${
        next === undefined
          ? uiText("recipe.step", {
              n: stepAt(r, at) + 1,
              total: r.steps.length,
            }).toLowerCase()
          : uiText("recipe.dockTimer", { time: clock(next - now) })
      }`;
    });
    // It is asked four times a second: the lines are written again only when one has changed.
    const shown = [...status.children].map((li) => li.textContent);
    if (shown.length === lines.length && lines.every((line, i) => line === shown[i])) return;
    status.replaceChildren(
      ...lines.map((line) => {
        const li = document.createElement("li");
        li.textContent = line;
        return li;
      }),
    );
  };

  /** Each timer's row in the timers card, by id, kept from tick to tick so focus stays on it. */
  const rows = new Map<string, HTMLLIElement>();
  /** The timers card: a button for each timer, soonest first, which stops or clears it. */
  const paintRuns = (now: number, timers: Record<string, Timer>): void => {
    const all = Object.entries(timers).toSorted(([, a], [, b]) => a.end - b.end);
    for (const id of rows.keys()) if (!(id in timers)) rows.delete(id);
    const order = all.map(([id, t]) => {
      const li = rows.get(id) ?? rowFor(id, t);
      rows.set(id, li);
      const b = li.firstElementChild as HTMLButtonElement;
      const done = t.end <= now;
      b.classList.toggle("dock-run--done", done);
      (b.firstElementChild as HTMLElement).textContent = done
        ? uiText("recipe.timerDone")
        : clock(t.end - now);
      return li;
    });
    // Rows move only when the timers change, not on every tick; a row with focus keeps it.
    if (
      runs &&
      (runs.children.length !== order.length || order.some((li, i) => runs.children[i] !== li))
    ) {
      const focused = document.activeElement;
      runs.replaceChildren(...order);
      if (focused instanceof HTMLElement && runs.contains(focused)) focused.focus();
    }
    if (quiet) quiet.hidden = all.length > 0;
  };
  const painter = (now: number, timers: Record<string, Timer>): void => {
    paintStatus(now, timers);
    paintRuns(now, timers);
  };
  painters.add(painter);

  /** One recipe's card: where it is, the step in large type, what it uses, Back and Next. */
  const panelFor = (r: CookRecipe): HTMLElement => {
    const c = choicesOf(r.slug);
    const guide = r.kind === "guide";
    /**
     * Build mode's part of a guide's card: the step's photo, its tools (each a link to Toolkit) and
     * a checklist of its materials, which this browser keeps ticked.
     */
    const showBuild = (
      panel: HTMLElement,
      s: CookRecipe["steps"][number],
      materials: readonly string[],
    ): void => {
      // The photo is made here: an image with no address isn't valid in the page.
      const fig = $<HTMLElement>("[data-dock-photo]", panel);
      if (fig) {
        fig.hidden = !s.photo;
        fig.replaceChildren(
          ...(s.photo
            ? [
                Object.assign(document.createElement("img"), {
                  src: s.photo.src,
                  ...(s.photo.srcset && { srcset: s.photo.srcset }),
                  sizes: "(min-width: 700px) 40rem, 100vw",
                  width: s.photo.width,
                  height: s.photo.height,
                  alt: s.photo.alt,
                  decoding: "async",
                }),
              ]
            : []),
        );
      }
      const tools = s.tools ?? [];
      const line = $<HTMLElement>("[data-dock-tools]", panel);
      if (line) {
        line.hidden = tools.length === 0;
        line.replaceChildren(
          `${uiText("build.tools")} `,
          ...tools.flatMap((t, i) => {
            const name: Node = t.href
              ? Object.assign(document.createElement("a"), {
                  href: fromRoot(t.href),
                  textContent: t.name,
                })
              : document.createTextNode(t.name);
            return i === 0 ? [name] : [", ", name];
          }),
        );
      }
      const checklist = $<HTMLElement>("[data-dock-check]", panel);
      if (!checklist) return;
      const mine = new Set(readTicks()[r.slug] ?? []);
      const flip =
        (id: string) =>
        (on: boolean): void => {
          const all = readTicks();
          const now = new Set(all[r.slug] ?? []);
          if (on) now.add(id);
          else now.delete(id);
          store(TICKS_KEY, { ...all, [r.slug]: [...now] });
        };
      // Materials only: the tools line above already names the tools.
      const items = s.uses.map((i, k) => [`${s.n}:m${i}`, materials[k] as string] as const);
      checklist.hidden = items.length === 0;
      checklist.replaceChildren(
        ...items.map(([id, text]) => tickRow(id, text, mine.has(id), flip(id))),
      );
    };
    const panel = (tpl?.content.firstElementChild?.cloneNode(true) ??
      document.createElement("article")) as HTMLElement;
    const prev = $<HTMLButtonElement>("[data-dock-prev]", panel);
    const next = $<HTMLButtonElement>("[data-dock-next]", panel);
    const show = (n: number): void => {
      const s = r.steps[n];
      const count = $<HTMLElement>("[data-dock-count]", panel);
      if (count)
        count.textContent = `${r.title} · ${uiText("recipe.step", { n: n + 1, total: r.steps.length })}`;
      $<HTMLElement>("[data-dock-step]", panel)?.replaceChildren(
        ...(s ? [stepNode(r, c, s, timersBefore(r, n), clockTpl)] : []),
      );
      const uses = $<HTMLElement>("[data-dock-uses]", panel);
      const words = (s?.uses ?? []).flatMap((i) => {
        const ing = ingredientAs(r, i, c);
        return ing.out ? [] : [[ing.name, amountOf(ing)].filter(Boolean).join(" ")];
      });
      if (uses) {
        // A guide's step lists what it uses in its checklist instead.
        uses.textContent = words.length ? uiText("recipe.uses", { list: words.join(", ") }) : "";
        uses.hidden = words.length === 0 || guide;
      }
      if (guide && s)
        showBuild(
          panel,
          s,
          // Amount first, as the guide's materials list reads.
          s.uses.map((i) => {
            const ing = ingredientAs(r, i, c);
            return [amountOf(ing), ing.name].filter(Boolean).join(" ");
          }),
        );
      if (prev) prev.disabled = n === 0;
      if (next) next.disabled = n >= r.steps.length - 1;
      paint();
    };
    const go = (by: number): void => {
      const at = readAt();
      at[r.slug] = Math.min(Math.max(0, stepAt(r, at) + by), Math.max(0, r.steps.length - 1));
      store(AT_KEY, at);
      show(at[r.slug] as number);
    };
    prev?.addEventListener("click", () => go(-1));
    next?.addEventListener("click", () => go(1));
    const drop = $<HTMLButtonElement>("[data-dock-remove]", panel);
    if (drop) {
      drop.setAttribute("aria-label", uiText("recipe.cookRemove", { title: r.title }));
      drop.addEventListener("click", () => {
        removeFromDock(r.slug);
        api.render();
        // The last recipe out closes the dock, which puts the focus back on the page.
        if (!root.hidden) heading?.focus();
      });
    }
    show(stepAt(r, readAt()));
    return panel;
  };

  const api: Dock = {
    render() {
      list = dockRecipes();
      root.hidden = list.length === 0;
      document.documentElement.classList.toggle("has-dock", list.length > 0);
      if (!list.length) api.close();
      for (const el of $$<HTMLElement>("[data-dock-title]", root)) el.textContent = dockTitle(list);
      panels?.replaceChildren(...list.map(panelFor));
      panels?.classList.toggle("dock-panels--one", list.length === 1);
      const lines = shoppingList(
        list.flatMap((r) => {
          const c = choicesOf(r.slug);
          // An ingredient a swap leaves out is nothing to shop for.
          return r.ingredients.flatMap((_, i) => {
            const ing = ingredientAs(r, i, c);
            return ing.out ? [] : [{ ...ing, recipe: r.title }];
          });
        }),
      );
      // A dock of project guides alone speaks of projects and materials, and adds another from
      // Projects; with a recipe in it, it speaks of recipes and shopping.
      const building = list.length > 0 && list.every((r) => r.kind === "guide");
      const add = $<HTMLAnchorElement>("[data-dock-add]", root);
      const to = add?.dataset[building ? "projects" : "recipes"];
      if (add && to !== undefined) add.setAttribute("href", to);
      const shopH = $<HTMLElement>("[data-dock-shop-h]", root);
      if (shopH)
        shopH.textContent = uiText(shopCountKey(building, lines.length === 1), {
          n: lines.length,
        });
      const note = $<HTMLElement>("[data-dock-shop-note]", root);
      if (note) {
        note.textContent = uiText(building ? "build.shopAll" : "recipe.shopAll", {
          n: list.length,
        });
        note.hidden = list.length < 2;
      }
      $<HTMLElement>("[data-dock-shop]", root)?.replaceChildren(
        ...lines.map((l) => {
          const li = document.createElement("li");
          if (l.amount) {
            const b = document.createElement("b");
            b.className = "amt";
            b.textContent = l.amount;
            li.append(b, " ");
          }
          li.append(l.name);
          return li;
        }),
      );
      shopping = lines.map((l) => [l.amount, l.name].filter(Boolean).join(" ")).join("\n");
      paint();
    },
    open() {
      // The recipe's page may have changed its scale, units or swaps since the dock last drew.
      api.render();
      if (!sheet || !list.length) return;
      sheet.hidden = false;
      root.classList.add("dock--open");
      document.documentElement.classList.add("dock-shown");
      openBtn?.setAttribute("aria-expanded", "true");
      sleep();
      sleep = keepAwake();
      wake();
      wake = coverAround(sheet);
      document.addEventListener("keydown", onEscape);
      heading?.focus();
    },
    close() {
      if (!sheet || sheet.hidden) return;
      const inside = sheet.contains(document.activeElement);
      sheet.hidden = true;
      root.classList.remove("dock--open");
      document.documentElement.classList.remove("dock-shown");
      openBtn?.setAttribute("aria-expanded", "false");
      sleep();
      sleep = noop;
      wake();
      wake = noop;
      document.removeEventListener("keydown", onEscape);
      if (inside && root.hidden) backToPage();
      else if (inside) openBtn?.focus();
    },
  };

  openBtn?.addEventListener("click", () => (sheet?.hidden === false ? api.close() : api.open()));
  $<HTMLButtonElement>("[data-dock-close]", root)?.addEventListener("click", () => api.close());
  $<HTMLButtonElement>("[data-dock-clear]", root)?.addEventListener("click", () => {
    clearDock();
    api.render();
  });
  const copy = $<HTMLButtonElement>("[data-dock-copy]", root);
  copy?.addEventListener("click", () => void copyText(copy, shopping));
  dock = api;
  dropDock = () => {
    painters.delete(painter);
    sleep();
    sleep = noop;
    wake();
    wake = noop;
    document.removeEventListener("keydown", onEscape);
    // The page that follows may have no dock: nothing of this one is left on it. A running timer
    // still rings there.
    clearTimeout(saying);
    announce = noop;
    document.documentElement.classList.remove("has-dock", "dock-shown");
    dropDock = noop;
  };
  api.render();
  return api;
};

/* ---------- a recipe page ---------- */

/**
 * Cooking on one recipe page, or building on one project's guide: its timers, and Cook or Build,
 * which adds it to the dock and opens it.
 *
 * @param root The recipe's or guide's element.
 * @param say Announces a line to screen readers on the page.
 */
export const initRecipeCook = (root: HTMLElement, say: (text: string) => void): void => {
  const slug = root.dataset["recipe"] ?? "";
  let data: CookRecipe | undefined;
  try {
    data = JSON.parse($<HTMLScriptElement>("[data-cook-recipe]", root)?.textContent ?? "") as
      | CookRecipe
      | undefined;
  } catch {
    data = undefined;
  }
  const title = data?.title ?? "";
  $$<HTMLButtonElement>(".rc-timer", root).forEach((b, i) =>
    prepTimer(b, timerId(slug, i), timerWhat(title, b.dataset["step"] ?? "")),
  );
  // The page may have changed since it went in the dock.
  if (data && readSet().includes(slug)) remember(data);
  announce = say;
  wire();
  const d = initDock();
  const cook = $<HTMLButtonElement>("[data-rc-cook]", root);
  if (cook && data) {
    const r = data;
    cook.addEventListener("click", () => {
      addToDock(r);
      d?.render();
      d?.open();
    });
    // A timer started on the page means you're cooking it: the dock shows it, so the timer can be
    // found again from any recipe page (the dock is on Recipes and each recipe's page).
    root.addEventListener("click", (e) => {
      if (!closest(e, ".rc-timer") || readSet().includes(r.slug)) return;
      addToDock(r);
      d?.render();
    });
  } else if (cook) cook.hidden = true;
  paint();
};

/** The words that count the list's lines: materials for guides alone, and one line as one item. */
const shopCountKey = (building: boolean, one: boolean): ClientKey => {
  if (building) return one ? "build.shopCountOne" : "build.shopCount";
  return one ? "recipe.shopCountOne" : "recipe.shopCount";
};

/** The dock on a page with no recipe or guide of its own, such as the recipes list. */
export const initCookDock = (): void => {
  initDock();
};

/** Forgets the page's dock and timers (for tests). */
export const resetCook = (): void => {
  dock = undefined;
  dockRoot = undefined;
  dropDock = noop;
  kept.clear();
  unsaved.clear();
  painters.clear();
  rang.clear();
  clearInterval(ticking);
  ticking = 0;
  announce = noop;
};
