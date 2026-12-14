// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooking: timer arithmetic, a recipe's saved choices, amounts with those choices applied, the
// merged shopping list, the Add to cook buttons with their tray, cook mode on a recipe's page
// (steps, timers and the screen kept on) and the combined view of several recipes at once.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi, type Mock } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { useTranslations } from "../../../src/i18n/utils";
import { fill } from "../../../src/lib/cards";
import {
  SET_KEY,
  choicesOf,
  clock,
  ingredientAs,
  readSet,
  shoppingList,
  timerMs,
  type CookRecipe,
} from "../../../src/scripts/cook";

type Cook = typeof import("../../../src/scripts/cook");

const t = useTranslations();

const RECIPE: CookRecipe = {
  slug: "cake",
  title: "Cake",
  weights: { flour: 120 },
  swaps: [[], [{ use: "honey", ratio: 0.75 }]],
  ingredients: [
    { name: "flour", amount: { from: 2, unit: "cup" } },
    { name: "sugar", amount: { from: 1, unit: "cup" } },
    { name: "salt", words: "a pinch" },
  ],
  steps: [{ n: 1, parts: [{ kind: "text", text: "Mix." }], uses: [0, 1, 2] }],
};

/** A recipe with every kind of step part: words, ingredients, a tool and a timer. */
const BEANS: CookRecipe = {
  slug: "beans",
  title: "Beans",
  weights: {},
  swaps: [[], [{ use: "shallot", ratio: 1 }], [], []],
  ingredients: [
    { name: "butter", amount: { from: 2, unit: "tbsp" } },
    { name: "garlic", amount: { from: 2, unit: "cloves" } },
    { name: "salt", words: "a pinch" },
    { name: "water" },
  ],
  steps: [
    {
      n: 1,
      parts: [
        { kind: "text", text: "Heat " },
        { kind: "ingredient", index: 0 },
        { kind: "text", text: " in a " },
        { kind: "tool", name: "pan" },
        { kind: "text", text: " at 350°F." },
      ],
      uses: [0],
    },
    {
      n: 2,
      parts: [
        { kind: "text", text: "Add " },
        { kind: "ingredient", index: 1 },
        { kind: "text", text: " and " },
        { kind: "ingredient", index: 2 },
        { kind: "text", text: " for " },
        { kind: "timer", amount: { from: 1, to: 2, unit: "minutes" } },
      ],
      uses: [1, 2, 3],
    },
    { n: 3, parts: [{ kind: "text", text: "Serve." }], uses: [] },
  ],
};

/** A recipe whose steps are still to be written. */
const BARE: CookRecipe = {
  slug: "bare",
  title: "Bare",
  weights: {},
  swaps: [],
  ingredients: [],
  steps: [],
};

/* ---------- a fresh script, and what it leaves behind ---------- */

/** Listeners the script put on the document and the window, taken off after each test. */
const added: [EventTarget, string, EventListenerOrEventListenerObject | null][] = [];
const addListener = EventTarget.prototype.addEventListener;

/** A fresh copy of the script: no timers, no strips and the Add to cook buttons not yet wired. */
const load = async (): Promise<Cook> => {
  vi.resetModules();
  return import("../../../src/scripts/cook");
};

/** Lets pending promises settle. */
const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`nothing matches ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => [
  ...root.querySelectorAll<T>(sel),
];
const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const text = (el: Element): string => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** A wake lock that the test can see: every request and every lock it handed out. */
const fakeWakeLock = (fail = false) => {
  const locks: (EventTarget & { release: Mock<() => Promise<void>> })[] = [];
  const request = vi.fn<(type: "screen") => Promise<EventTarget>>(async () => {
    if (fail) throw new Error("not allowed");
    const lock = Object.assign(new EventTarget(), {
      release: vi.fn<() => Promise<void>>(async () => {
        lock.dispatchEvent(new Event("release"));
      }),
    });
    locks.push(lock);
    return lock;
  });
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  return { request, locks };
};

let visibility: DocumentVisibilityState = "visible";
const setVisibility = (v: DocumentVisibilityState): void => {
  visibility = v;
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeAll(() => {
  // jsdom has no modal dialogs: opening and closing just set the open flag.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  localStorage.clear();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (
    this: EventTarget,
    type: string,
    fn: EventListenerOrEventListenerObject | null,
    opts?: boolean | AddEventListenerOptions,
  ) {
    if (this === document || this === window) added.push([this, type, fn]);
    addListener.call(this, type, fn, opts);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [target, type, fn] of added.splice(0)) target.removeEventListener(type, fn);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "wakeLock");
  Reflect.deleteProperty(navigator, "vibrate");
  Reflect.deleteProperty(document, "visibilityState");
  document.documentElement.classList.remove("ck-open");
});

/* ---------- the parts that are only arithmetic ---------- */

describe("timers", { tags: ["sanity"] }, () => {
  test("a timer's length comes from the end of its range, in its unit", () => {
    expect(timerMs({ from: 10, unit: "minutes" })).toBe(600_000);
    expect(timerMs({ from: 1, to: 2, unit: "hours" })).toBe(7_200_000);
    expect(timerMs({ from: 30, unit: "sec" })).toBe(30_000);
  });

  test("time left reads as a clock, with hours past an hour", () => {
    expect(clock(65_000)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(clock(400)).toBe("0:01");
  });
});

describe("a recipe's saved choices", { tags: ["sanity"] }, () => {
  test("come from its page's key, and fall back to 1×, US units and no swaps", () => {
    expect(choicesOf("cake")).toEqual({ scale: 1, system: "us", swaps: {} });
    localStorage.setItem(
      "recipe.cake",
      JSON.stringify({ scale: 2, system: "metric", swaps: { 1: 0 } }),
    );
    expect(choicesOf("cake")).toEqual({ scale: 2, system: "metric", swaps: { 1: 0 } });
    localStorage.setItem("recipe.cake", "{not json");
    expect(choicesOf("cake").scale).toBe(1);
    localStorage.setItem("recipe.cake", JSON.stringify({ scale: -1, swaps: "none" }));
    expect(choicesOf("cake")).toEqual({ scale: 1, system: "us", swaps: {} });
  });

  test("scale, convert and swap an ingredient", () => {
    const c = { scale: 2, system: "metric" as const, swaps: { "1": 0 } };
    expect(ingredientAs(RECIPE, 0, c)).toMatchObject({
      name: "flour",
      amount: { from: 480, unit: "g" },
    });
    const honey = ingredientAs(RECIPE, 1, c);
    expect(honey.name).toBe("honey");
    expect(honey.amount?.unit).toBe("ml");
    expect(ingredientAs(RECIPE, 2, c)).toEqual({ name: "salt", words: "a pinch" });
    expect(ingredientAs(RECIPE, 9, c)).toEqual({ name: "" });
  });
});

describe("the merged shopping list", { tags: ["sanity"] }, () => {
  test("adds amounts in the same unit, joins the rest and names who uses each", () => {
    const list = shoppingList([
      { name: "Flour", amount: { from: 1, unit: "cup", metric: false }, recipe: "A" },
      { name: "flour", amount: { from: 0.5, unit: "cup", metric: false }, recipe: "B" },
      { name: "flour", amount: { from: 100, unit: "g", metric: true }, recipe: "B" },
      { name: "butter", amount: { from: 600, unit: "g", metric: true }, recipe: "A" },
      { name: "butter", amount: { from: 0.5, unit: "kg", metric: true }, recipe: "B" },
      { name: "salt", words: "a pinch", recipe: "A" },
    ]);
    expect(list).toEqual([
      { name: "Flour", amount: "1 ½ cups + 100 g", recipes: ["A", "B"] },
      { name: "butter", amount: "1.1 kg", recipes: ["A", "B"] },
      { name: "salt", amount: "a pinch", recipes: ["A"] },
    ]);
  });
});

/* ---------- the cooking set ---------- */

const TRAY = `
  <button data-ck-add="cake" aria-pressed="false" hidden>Add</button>
  <aside data-ck-tray data-recipes='{"cake":["Cake","../cake/"],"pie":["Pie","../pie/"]}' hidden>
    <span data-ck-count></span><ul data-ck-tray-list></ul><button data-ck-clear>Clear</button>
  </aside>
  <aside data-ck-tray hidden><ul data-ck-tray-list></ul></aside>
  <p>Elsewhere</p>`;

describe("Add to cook and the tray", { tags: ["sanity"] }, () => {
  test("a button puts its recipe in the set and the tray lists it; the tray takes it out again", async () => {
    document.body.innerHTML = TRAY;
    const { initCookSet } = await load();
    initCookSet();
    const add = $<HTMLButtonElement>("[data-ck-add]");
    const tray = $("[data-ck-tray]");
    expect(add.hidden).toBe(false);
    expect(tray.hidden).toBe(true);
    add.click();
    expect(readSet()).toEqual(["cake"]);
    expect(localStorage.getItem(SET_KEY)).toBe('["cake"]');
    expect(add.getAttribute("aria-pressed")).toBe("true");
    expect(tray.hidden).toBe(false);
    expect($("[data-ck-count]", tray).textContent).toBe("1");
    expect($("a", tray).textContent).toBe("Cake");
    expect($("[data-ck-drop]", tray).getAttribute("aria-label")).toBe(
      fill("recipe.cookRemove", { title: "Cake" }),
    );
    // A tray that knows no recipes stays hidden.
    expect($$("[data-ck-tray]")[1]?.hidden).toBe(true);
    $<HTMLButtonElement>("[data-ck-drop]", tray).click();
    expect(readSet()).toEqual([]);
    expect(tray.hidden).toBe(true);
    expect(add.getAttribute("aria-pressed")).toBe("false");
  });

  test("a second press takes the recipe out, and Clear empties the set", async () => {
    document.body.innerHTML = TRAY;
    localStorage.setItem(SET_KEY, JSON.stringify(["pie", "cake", "gone"]));
    const { initCookSet } = await load();
    initCookSet();
    initCookSet();
    const add = $<HTMLButtonElement>("[data-ck-add]");
    expect($$("[data-ck-tray] li").map(text)).toEqual(["Pie×", "Cake×"]);
    add.click();
    expect(readSet()).toEqual(["pie", "gone"]);
    $<HTMLButtonElement>("[data-ck-clear]").click();
    expect(readSet()).toEqual([]);
    expect($("[data-ck-tray]").hidden).toBe(true);
  });

  test("a click elsewhere changes nothing", async () => {
    document.body.innerHTML = TRAY;
    localStorage.setItem(SET_KEY, '["cake"]');
    const { initCookSet } = await load();
    initCookSet();
    const paint = vi.spyOn(Storage.prototype, "getItem");
    $("p").click();
    expect(paint).not.toHaveBeenCalled();
    expect(readSet()).toEqual(["cake"]);
  });

  test("follows the set when another tab changes it", async () => {
    document.body.innerHTML = TRAY;
    const { initCookSet } = await load();
    initCookSet();
    localStorage.setItem(SET_KEY, '["pie"]');
    window.dispatchEvent(new StorageEvent("storage", { key: "recipe.pie" }));
    expect($("[data-ck-tray]").hidden).toBe(true);
    window.dispatchEvent(new StorageEvent("storage", { key: SET_KEY }));
    expect($("[data-ck-tray]").hidden).toBe(false);
    expect(text($("[data-ck-tray-list]"))).toBe("Pie×");
  });
});

describe("a missing or broken store", { tags: ["regression"] }, () => {
  test("reads as an empty set, and only strings count as recipes", () => {
    localStorage.setItem(SET_KEY, '{"cake":true}');
    expect(readSet()).toEqual([]);
    localStorage.setItem(SET_KEY, '["cake", 2, null]');
    expect(readSet()).toEqual(["cake"]);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readSet()).toEqual([]);
  });

  test("a store that refuses to save leaves the button as it was, without an error", async () => {
    document.body.innerHTML = TRAY;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { initCookSet } = await load();
    initCookSet();
    const add = $<HTMLButtonElement>("[data-ck-add]");
    add.click();
    expect(add.getAttribute("aria-pressed")).toBe("false");
    expect($("[data-ck-tray]").hidden).toBe(true);
  });
});

/* ---------- keeping the screen on ---------- */

describe("keepAwake", { tags: ["sanity"] }, () => {
  test("does nothing where the browser can't keep the screen on", async () => {
    const { keepAwake } = await load();
    expect(() => keepAwake()()).not.toThrow();
  });

  test("asks again each time the page comes back, and lets go when told", async () => {
    const { request, locks } = fakeWakeLock();
    const { keepAwake } = await load();
    const sleep = keepAwake();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("screen");
    // Still held: coming back asks for nothing.
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    // Hidden, the browser lets go; it asks again only once the page is back in view.
    await locks[0]?.release();
    setVisibility("hidden");
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    sleep();
    expect(locks[1]?.release).toHaveBeenCalled();
    await locks[1]?.release();
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("lets go of a lock that arrives after it was told to stop", async () => {
    const { locks } = fakeWakeLock();
    const { keepAwake } = await load();
    keepAwake()();
    await flush();
    expect(locks[0]?.release).toHaveBeenCalled();
  });

  test("carries on when the browser refuses", async () => {
    const { request } = fakeWakeLock(true);
    const { keepAwake } = await load();
    const sleep = keepAwake();
    await flush();
    expect(request).toHaveBeenCalled();
    expect(() => sleep()).not.toThrow();
  });
});

/* ---------- cook mode on a recipe's page ---------- */

/** The green beans: three steps, the second and third with a timer (4 and 2 minutes). */
const BEANS_PAGE = { slug: "garlic-green-beans" };
let recipePage = "";

/** The recipe's page in the document, with cook mode wired. */
const openRecipe = async () => {
  document.body.innerHTML = recipePage;
  const cook = await load();
  const root = $("[data-recipe]");
  const say = vi.fn<(text: string) => void>();
  cook.initRecipeCook(root, say);
  const dialog = $<HTMLDialogElement>("[data-ck-dialog]");
  return {
    root,
    say,
    dialog,
    open: () => $<HTMLButtonElement>("[data-rc-cook]").click(),
    next: () => $<HTMLButtonElement>("[data-ck-next]", dialog).click(),
    prev: () => $<HTMLButtonElement>("[data-ck-prev]", dialog).click(),
    count: () => text($("[data-ck-count]", dialog)),
    step: () => text($("[data-ck-step]", dialog)),
    steps: () => $$(".rc-step", root),
    strip: () => $("[data-ck-timers]", dialog),
  };
};

describe("cook mode", { tags: ["sanity"] }, () => {
  beforeAll(async () => {
    recipePage = (await renderRoute("lab/recipes/[slug].astro", BEANS_PAGE)).doc.body.innerHTML;
  });

  test("opens full screen at the first step, with its ingredients and the step list", async () => {
    const page = await openRecipe();
    page.open();
    expect(page.dialog.open).toBe(true);
    expect(document.documentElement).toHaveClass("ck-open");
    expect(page.count()).toBe(fill("recipe.step", { n: 1, total: 3 }));
    expect(page.step()).toContain("Heat olive oil");
    expect($("[data-ck-step] p", page.dialog)).toHaveClass("ck-big");
    expect($$("[data-ck-ings] li", page.dialog).map(text)).toEqual(["2 tbsp olive oil"]);
    expect($("[data-ck-ings-h]", page.dialog).hidden).toBe(false);
    expect($<HTMLButtonElement>("[data-ck-prev]", page.dialog).disabled).toBe(true);
    expect(document.activeElement).toBe($("[data-ck-next]", page.dialog));
    const jumps = $$<HTMLButtonElement>("[data-ck-jump]", page.dialog);
    expect(jumps.map((b) => $(".ck-jump-n", b).textContent)).toEqual(["1", "2", "3"]);
    // The step list reads the words alone, without the amounts.
    expect($(".ck-jump-text", jumps[0]).textContent).toBe(
      "Heat olive oil in a cast-iron pan until it shimmers.",
    );
    expect(jumps[0]?.getAttribute("aria-current")).toBe("step");
  });

  test("moves with Next and Back, the arrow keys and the step list, crossing off what it leaves", async () => {
    const page = await openRecipe();
    page.open();
    page.next();
    expect(page.count()).toBe(fill("recipe.step", { n: 2, total: 3 }));
    expect(page.steps()[0]).toHaveClass("rc-done");
    expect(key(page.dialog, "ArrowRight").defaultPrevented).toBe(true);
    expect(page.count()).toBe(fill("recipe.step", { n: 3, total: 3 }));
    expect($$("[data-ck-ings] li", page.dialog).map(text)).toEqual([
      "3 cloves garlic",
      "½ tsp salt",
    ]);
    expect($<HTMLButtonElement>("[data-ck-next]", page.dialog).disabled).toBe(true);
    // Going back crosses nothing off.
    key(page.dialog, "ArrowLeft");
    expect(page.steps()[2]).not.toHaveClass("rc-done");
    key(page.dialog, "ArrowRight");
    // Moving on from the last step crosses it off and stays there.
    key(page.dialog, "ArrowRight");
    expect(page.count()).toBe(fill("recipe.step", { n: 3, total: 3 }));
    expect(page.steps()[2]).toHaveClass("rc-done");
    key(page.dialog, "ArrowLeft");
    page.prev();
    expect(page.count()).toBe(fill("recipe.step", { n: 1, total: 3 }));
    // Other keys, keys with a modifier and keys typed in a field are not the steps'.
    expect(key(page.dialog, "Enter").defaultPrevented).toBe(false);
    expect(key(page.dialog, "ArrowRight", { ctrlKey: true }).defaultPrevented).toBe(false);
    const field = document.createElement("input");
    $("[data-ck-main]", page.dialog).append(field);
    expect(key(field, "ArrowRight").defaultPrevented).toBe(false);
    expect(page.count()).toBe(fill("recipe.step", { n: 1, total: 3 }));
    // The step list opens on narrow screens; a jump goes there and closes it.
    const toggle = $<HTMLButtonElement>("[data-ck-toggle]", page.dialog);
    toggle.click();
    expect(page.dialog).toHaveClass("ck--ov");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    $<HTMLButtonElement>('[data-ck-jump="2"]', page.dialog).click();
    expect(page.count()).toBe(fill("recipe.step", { n: 3, total: 3 }));
    expect(page.dialog).not.toHaveClass("ck--ov");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect($('[data-ck-jump="2"]', page.dialog).getAttribute("aria-current")).toBe("step");
    expect($('[data-ck-jump="0"]', page.dialog).hasAttribute("aria-current")).toBe(false);
  });

  test("keeps the current step in view in the step list where the list is shown", async () => {
    const into = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Element.prototype.scrollIntoView = into;
    vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
    const page = await openRecipe();
    page.open();
    page.next();
    expect(into).toHaveBeenLastCalledWith({ block: "nearest" });
    expect(into.mock.contexts.at(-1)).toBe($('[data-ck-jump="1"]', page.dialog));
  });

  test("closes with its button or Esc, and picks up again at the first step not crossed off", async () => {
    const page = await openRecipe();
    page.open();
    page.next();
    page.next();
    $<HTMLButtonElement>("[data-ck-close]", page.dialog).click();
    expect(page.dialog.open).toBe(false);
    expect(document.documentElement).not.toHaveClass("ck-open");
    page.open();
    expect(page.count()).toBe(fill("recipe.step", { n: 3, total: 3 }));
    // Esc closes a modal dialog in the browser, which fires the same close event.
    page.dialog.close();
    expect(document.documentElement).not.toHaveClass("ck-open");
    // Everything crossed off: it starts again at the top.
    page.steps()[2]?.classList.add("rc-done");
    page.open();
    expect(page.count()).toBe(fill("recipe.step", { n: 1, total: 3 }));
  });

  test("keeps the screen on while open, and asks again when the page comes back", async () => {
    const { request, locks } = fakeWakeLock();
    const page = await openRecipe();
    page.open();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    await locks[0]?.release();
    setVisibility("hidden");
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    page.dialog.close();
    expect(locks[1]?.release).toHaveBeenCalled();
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("timers keep running across steps, ring when done and clear from the strip", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const oscillator = {
      frequency: { value: 0 },
      connect: vi.fn<(to: object) => void>(),
      start: vi.fn<() => void>(),
      stop: vi.fn<(at: number) => void>(),
    };
    vi.stubGlobal(
      "AudioContext",
      class {
        currentTime = 1;
        destination = {};
        createOscillator = () => oscillator;
      },
    );
    const vibrate = vi.fn<(pattern: number[]) => boolean>(() => true);
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
    const page = await openRecipe();
    page.open();
    page.next();
    const timer = $<HTMLButtonElement>("[data-ck-step] .rc-timer", page.dialog);
    expect(timer.getAttribute("aria-label")).toBe(fill("recipe.timer", { time: "4 minutes" }));
    timer.click();
    const runs = (): string[] => $$("[data-ck-run]", page.strip()).map(text);
    expect(page.strip().hidden).toBe(false);
    expect(timer).toHaveClass("rc-timer--on");
    expect(text(timer)).toBe(fill("recipe.timerLeft", { time: "4:00" }));
    expect(timer.getAttribute("aria-label")).toBe(
      `${fill("recipe.timerLeft", { time: "4:00" })}. ${fill("recipe.timerStop", { what: "4 minutes" })}`,
    );
    // The same timer on the page shows it running too.
    const onPage = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-0"]');
    expect(onPage).toHaveClass("rc-timer--on");
    page.next();
    vi.advanceTimersByTime(60_000);
    expect(runs()).toEqual([`Step 2${"3:00"}. ${fill("recipe.timerStop", { what: "Step 2" })}`]);
    $<HTMLButtonElement>("[data-ck-step] .rc-timer", page.dialog).click();
    expect(runs()).toHaveLength(2);
    vi.advanceTimersByTime(119_000);
    expect(oscillator.start).not.toHaveBeenCalled();
    // The third step's timer is done: it rings, buzzes and says so in the dialog.
    vi.advanceTimersByTime(1_000);
    expect(oscillator.start).toHaveBeenCalledTimes(1);
    expect(oscillator.stop).toHaveBeenCalledWith(1.6);
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200]);
    expect($("[data-ck-live]", page.dialog).textContent).toBe(
      fill("recipe.timeUp", { step: "Step 3" }),
    );
    expect(page.say).not.toHaveBeenCalled();
    const done = $<HTMLButtonElement>('[data-ck-run="garlic-green-beans-1"]', page.strip());
    expect(done).toHaveClass("ck-run--done");
    expect($(".ck-run-left", done).textContent).toBe(t("recipe.timerDone"));
    expect($('.rc-step .rc-timer[data-timer="garlic-green-beans-1"]')).toHaveClass(
      "rc-timer--done",
    );
    // Pressing a finished timer in the strip clears it; a press beside the buttons does nothing.
    done.click();
    expect(runs()).toHaveLength(1);
    $("[data-ck-runs]", page.strip()).click();
    expect(runs()).toHaveLength(1);
    // With the dialog closed, the page announces the second step's.
    page.dialog.close();
    vi.advanceTimersByTime(60_000);
    expect(page.say).toHaveBeenCalledWith(fill("recipe.timeUp", { step: "Step 2" }));
    expect(onPage).toHaveClass("rc-timer--done");
    expect(vi.getTimerCount()).toBe(0);
    $<HTMLButtonElement>("[data-ck-run]", page.strip()).click();
    expect(page.strip().hidden).toBe(true);
  });

  test("a running timer stops when pressed again, and one done rings without sound where there's none", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const page = await openRecipe();
    const timer = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-1"]');
    timer.click();
    expect(timer).toHaveClass("rc-timer--on");
    timer.click();
    expect(timer).not.toHaveClass("rc-timer--on");
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(250);
    expect(vi.getTimerCount()).toBe(0);
    // A press beside the timers starts nothing.
    $(".rc-step p").click();
    expect(vi.getTimerCount()).toBe(0);
    timer.click();
    vi.advanceTimersByTime(120_000);
    expect(page.say).toHaveBeenCalledWith(fill("recipe.timeUp", { step: "Step 3" }));
    expect(timer).toHaveClass("rc-timer--done");
    // Pressed once done, it starts again.
    timer.click();
    expect(timer).toHaveClass("rc-timer--on");
  });

  test("a page without cook mode, or without steps, still wires what it has", async () => {
    document.body.innerHTML = `<article data-recipe="x"></article>`;
    const cook = await load();
    expect(() => cook.initRecipeCook($("[data-recipe]"), () => {})).not.toThrow();
    document.body.innerHTML = `<article data-recipe="y">
        <button data-rc-cook>Cook</button>
        <dialog data-ck-dialog><p data-ck-count></p></dialog>
      </article>`;
    const again = await load();
    again.initRecipeCook($("[data-recipe]"), () => {});
    $<HTMLButtonElement>("[data-rc-cook]").click();
    expect($<HTMLDialogElement>("[data-ck-dialog]").open).toBe(true);
    expect($("[data-ck-count]").textContent).toBe("");
    // A step with no words yet: its place in the list is there, empty.
    document.body.innerHTML = `<article data-recipe="z">
        <button data-rc-cook>Cook</button><ol><li class="rc-step"></li></ol>
        <dialog data-ck-dialog><ol data-ck-ov></ol><div data-ck-step></div></dialog>
      </article>`;
    const third = await load();
    third.initRecipeCook($("[data-recipe]"), () => {});
    $<HTMLButtonElement>("[data-rc-cook]").click();
    expect($(".ck-jump-text").textContent).toBe("");
    expect($("[data-ck-step]").textContent).toBe("");
  });
});

/* ---------- cooking several recipes at once ---------- */

let togetherPage = "";

/** The combined view in the document, with these recipes as its data. */
const together = async (data: readonly CookRecipe[] = [BEANS, RECIPE, BARE]) => {
  document.body.innerHTML = togetherPage;
  $("[data-ck-data]").textContent = JSON.stringify(data);
  // The page's own links, one for each recipe but the last.
  $("[data-ck-links]").innerHTML = data
    .slice(0, -1)
    .map((r) => `<a data-ck-title data-ck-link="${r.slug}" href="../${r.slug}/">${r.title}</a>`)
    .join("");
  const cook = await load();
  cook.initCookTogether();
  const root = $("[data-ck-together]");
  return {
    root,
    panels: () => $$("[data-ck-panel]", root),
    count: (panel?: Element) => text($("[data-ck-count]", panel)),
    step: (panel?: Element) => text($("[data-ck-step]", panel)),
    live: () => $("[data-ck-live]", root).textContent,
    shop: () => $$("[data-ck-shop] li", root).map(text),
  };
};

describe("cooking together", { tags: ["sanity"] }, () => {
  beforeAll(async () => {
    togetherPage = (await renderRoute("lab/recipes/cook.astro")).doc.body.innerHTML;
  });

  test("hides the no-script note, and with nothing picked shows the way to pick", async () => {
    const view = await together();
    expect($("[data-ck-nojs]").hidden).toBe(true);
    expect($("[data-ck-empty]").hidden).toBe(false);
    expect($("[data-ck-multi]").hidden).toBe(true);
    expect(view.panels()).toHaveLength(0);
    expect(view.root.style.getPropertyValue("--ck-panels")).toBe("1");
    // No wake lock: the switch stays hidden.
    expect($("[data-ck-awake-row]").hidden).toBe(true);
    // No panels: the arrow keys have nothing to move.
    expect(key(document.body, "ArrowRight").defaultPrevented).toBe(false);
  });

  test("shows each picked recipe side by side, at its own saved scale, units and swaps", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["beans", "gone", "cake"]));
    localStorage.setItem("recipe.beans", JSON.stringify({ swaps: { 1: 0 } }));
    localStorage.setItem("recipe.cake", JSON.stringify({ scale: 2, system: "metric" }));
    const view = await together();
    expect($("[data-ck-empty]").hidden).toBe(true);
    expect($("[data-ck-multi]").hidden).toBe(false);
    expect(view.root.style.getPropertyValue("--ck-panels")).toBe("2");
    const [beans, cake] = view.panels();
    const title = $<HTMLAnchorElement>("[data-ck-title]", beans);
    expect(title.textContent).toBe("Beans");
    expect(title.getAttribute("href")).toBe("../beans/");
    expect($("[data-ck-remove]", cake).getAttribute("aria-label")).toBe(
      fill("recipe.cookRemove", { title: "Cake" }),
    );
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 1, total: 3 }));
    expect(view.step(beans)).toBe("Heat butter2 tbsp in a pan at 350°F.");
    expect($$("[data-ck-ings] li", beans).map(text)).toEqual(["2 tbsp butter"]);
    // The cake at twice the size, in metric.
    expect($$("[data-ck-ings] li", cake).map(text)).toEqual([
      "480 g flour",
      "475 ml sugar",
      "a pinch salt",
    ]);
    // The step list reads each step's words alone.
    expect($$(".ck-jump-text", beans).map((s) => s.textContent)).toEqual([
      "Heat butter in a pan at 350°F.",
      "Add shallot and salt for 1–2 minutes",
      "Serve.",
    ]);
  });

  test("each panel moves on its own, remembers its step and resumes there", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["beans", "cake"]));
    localStorage.setItem("cook.at", JSON.stringify({ beans: 99 }));
    let view = await together();
    let [beans, cake] = view.panels();
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 3, total: 3 }));
    expect($<HTMLButtonElement>("[data-ck-next]", beans).disabled).toBe(true);
    expect($("[data-ck-ings-h]", beans).hidden).toBe(true);
    $<HTMLButtonElement>("[data-ck-prev]", beans).click();
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 2, total: 3 }));
    expect(view.step(beans)).toContain("Add garlic2 cloves and salt for");
    expect($$("[data-ck-ings] li", beans).map(text)).toEqual([
      "2 cloves garlic",
      "a pinch salt",
      "water",
    ]);
    expect(view.count(cake)).toBe(fill("recipe.step", { n: 1, total: 1 }));
    expect(JSON.parse(localStorage.getItem("cook.at") ?? "")).toEqual({ beans: 1 });
    // A jump in the step list goes there and folds the list away.
    const details = $<HTMLDetailsElement>("details", beans);
    details.open = true;
    $<HTMLButtonElement>('[data-ck-jump="0"]', beans).click();
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 1, total: 3 }));
    expect(details.open).toBe(false);
    $<HTMLButtonElement>("[data-ck-next]", beans).click();
    // Back again later: each panel picks up where it was.
    view = await together();
    [beans, cake] = view.panels();
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 2, total: 3 }));
  });

  test("on a phone, buttons switch between panels and the arrow keys move the one shown", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["beans", "cake"]));
    const view = await together([BEANS, { ...RECIPE, steps: [...RECIPE.steps, ...RECIPE.steps] }]);
    const tabs = $$<HTMLButtonElement>("[data-ck-tab]");
    expect($("[data-ck-tabs]").hidden).toBe(false);
    expect(tabs.map((b) => b.textContent)).toEqual(["Beans", "Cake"]);
    const [beans, cake] = view.panels();
    expect(beans).toHaveClass("ck-panel--on");
    expect(tabs[0]?.getAttribute("aria-pressed")).toBe("true");
    tabs[1]?.click();
    expect(cake).toHaveClass("ck-panel--on");
    expect(beans).not.toHaveClass("ck-panel--on");
    expect(tabs[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(key(document.body, "ArrowRight").defaultPrevented).toBe(true);
    expect(view.count(cake)).toBe(fill("recipe.step", { n: 2, total: 2 }));
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 1, total: 3 }));
    // Focus in a panel: the keys move that one.
    $<HTMLButtonElement>("[data-ck-next]", beans).focus();
    key(document.activeElement ?? document.body, "ArrowRight");
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 2, total: 3 }));
    key(document.activeElement ?? document.body, "ArrowLeft");
    expect(view.count(beans)).toBe(fill("recipe.step", { n: 1, total: 3 }));
    // Other keys, and keys typed in a field, move nothing.
    expect(key(document.body, "Enter").defaultPrevented).toBe(false);
    const awake = $("[data-ck-awake]");
    expect(key(awake, "ArrowLeft").defaultPrevented).toBe(false);
    expect(view.count(cake)).toBe(fill("recipe.step", { n: 2, total: 2 }));
  });

  test("one recipe needs no buttons to switch, and a recipe without steps shows no step", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["bare"]));
    const view = await together();
    expect($("[data-ck-tabs]").hidden).toBe(true);
    expect(view.panels()).toHaveLength(1);
    expect(view.count()).toBe("");
    expect(view.step()).toBe("");
  });

  test("timers from every panel share one strip and say which recipe is done", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    localStorage.setItem(SET_KEY, JSON.stringify(["beans"]));
    localStorage.setItem("cook.at", JSON.stringify({ beans: 1 }));
    const view = await together();
    const timer = $<HTMLButtonElement>("[data-ck-step] .rc-timer");
    expect(timer.querySelector("svg")).not.toBeNull();
    expect(text(timer)).toBe("1–2 minutes");
    timer.click();
    const strip = $("[data-ck-timers]");
    expect(strip.hidden).toBe(false);
    expect(text($("[data-ck-run]", strip))).toContain("Beans, step 2");
    vi.advanceTimersByTime(120_000);
    expect(view.live()).toBe(fill("recipe.timeUp", { step: "Beans, step 2" }));
  });

  test("merges the shopping lists and copies the list", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["beans", "cake"]));
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const view = await together();
    expect(view.shop()).toEqual([
      "2 tbsp butter",
      "2 cloves garlic",
      "a pinch + a pinch salt Beans, Cake",
      "water",
      "2 cups flour",
      "1 cup sugar",
    ]);
    $<HTMLButtonElement>("[data-ck-copy]").click();
    await flush();
    expect(writeText).toHaveBeenCalledWith(
      "2 tbsp butter\n2 cloves garlic\na pinch + a pinch salt\nwater\n2 cups flour\n1 cup sugar",
    );
    expect(view.live()).toBe(t("recipe.copied"));
    Reflect.deleteProperty(navigator, "clipboard");
  });

  test("a recipe can be taken out here, and another tab's changes show up", async () => {
    localStorage.setItem(SET_KEY, JSON.stringify(["beans", "cake"]));
    const view = await together();
    $<HTMLButtonElement>("[data-ck-remove]", view.panels()[0]).click();
    expect(readSet()).toEqual(["cake"]);
    expect(view.panels().map((p) => text($("[data-ck-title]", p)))).toEqual(["Cake"]);
    localStorage.setItem(SET_KEY, JSON.stringify(["bare", "beans"]));
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.at" }));
    expect(view.panels()).toHaveLength(1);
    window.dispatchEvent(new StorageEvent("storage", { key: SET_KEY }));
    expect(view.panels().map((p) => text($("[data-ck-title]", p)))).toEqual(["Bare", "Beans"]);
  });

  test("keeps the screen on by default, with a switch to let it sleep", async () => {
    const { request, locks } = fakeWakeLock();
    localStorage.setItem(SET_KEY, JSON.stringify(["beans"]));
    await together();
    await flush();
    const awake = $<HTMLInputElement>("[data-ck-awake]");
    expect($("[data-ck-awake-row]").hidden).toBe(false);
    expect(awake.checked).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    awake.click();
    expect(locks[0]?.release).toHaveBeenCalled();
    await flush();
    awake.click();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("does nothing on a page without its data", async () => {
    document.body.innerHTML = togetherPage;
    $("[data-ck-data]").remove();
    const cook = await load();
    cook.initCookTogether();
    expect($("[data-ck-nojs]").hidden).toBe(false);
  });

  test("still shows the recipes where the page's parts are missing", async () => {
    document.body.innerHTML = `<div data-ck-together></div><script type="application/json" data-ck-data></script>`;
    localStorage.setItem(SET_KEY, JSON.stringify(["beans"]));
    const cook = await load();
    expect(() => cook.initCookTogether()).not.toThrow();
  });
});
