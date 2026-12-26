// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Step timers that keep running wherever you are: started from a step's time, kept in this
 * browser, counted down on every page that shows them and rung when they end. Also keeps the
 * screen on while cooking.
 *
 * @module
 */

import { $, $$, closest } from "./dom";
import { uiText } from "./strings";
import {
  AT_KEY,
  DATA_KEY,
  SET_KEY,
  TICKS_KEY,
  TIMERS_KEY,
  readTimers,
  store,
  type Timer,
} from "./cook-store";
import { amountText, type Amount } from "../lib/recipe-units";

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

/** Timers whose end this page has already announced, or that had ended before it opened. */
const rang = new Set<string>();
let ticking = 0;
/** Nothing to do, or nothing to undo. */
const noop = (): void => {};
/**
 * What the page that shows the timers gives them: where a finished timer is announced, and how
 * the dock is drawn again when another tab changed what it shows.
 */
export const timerHooks: { announce: (text: string) => void; redraw: () => void } = {
  announce: noop,
  redraw: noop,
};

/** Whatever else shows the timers: the dock. */
export const painters = new Set<(now: number, timers: Record<string, Timer>) => void>();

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
    timerHooks.announce(ended.join(" "));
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
export const paint = (timers: Record<string, Timer> = readTimers()): void => {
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
export const prepTimer = (b: HTMLButtonElement, id: string, what: string): void => {
  b.dataset["base"] ??= amountText(amountFrom(b));
  b.dataset["timer"] ??= id;
  b.dataset["what"] ??= what;
};

/** What a recipe's timer times, for the dock and the announcement. */
export const timerWhat = (title: string, n: number | string): string =>
  `${title}, ${uiText("recipe.stepShort", { n }).toLowerCase()}`;

let wired = false;

/** Starts and stops timers from any button on the page, and follows other tabs: once. */
export const wire = (): void => {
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
    if (e.key === null || shown.includes(e.key) || e.key.startsWith("recipe.")) timerHooks.redraw();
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

/** Forgets the page's timers: who shows them, which have rung and the clock (for tests). */
export const resetTimers = (): void => {
  painters.clear();
  rang.clear();
  clearInterval(ticking);
  ticking = 0;
  timerHooks.announce = noop;
};
