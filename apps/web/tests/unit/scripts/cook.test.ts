// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooking: timer arithmetic, a recipe's saved choices, amounts with those choices applied, the
// merged shopping list, what the dock keeps in this browser, and the dock itself on a recipe's page
// (Cook, each recipe's step, timers that ring wherever you are, the shopping list, the screen kept
// on while it's open), and Build mode for a project's guide (a step's photo, its tools, a checklist).
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type Mock,
  onTestFinished,
} from "vitest";
import { fakeClipboard, pressKey } from "../../helpers/stand-ins";
import { BARE, BEANS, RECIPE, buildCookRecipe } from "../../helpers/cook";
import { renderRoute } from "../../helpers/pages";
import { useTranslations } from "../../../src/i18n/utils";
import { fill } from "../../../src/lib/cards";
import type { CookRecipe } from "../../../src/scripts/cook";
import { addToDock, clearDock, readSet, removeFromDock } from "../../../src/scripts/cook-store";

/** The dock's script with the timers, which a fresh copy of it shares. */
type Cook = typeof import("../../../src/scripts/cook") &
  Pick<typeof import("../../../src/scripts/cook-timers"), "keepAwake">;

const t = useTranslations();

/* ---------- a fresh script, and what it leaves behind ---------- */

/** Listeners the script put on the document and the window, taken off after each test. */
const added: [EventTarget, string, EventListenerOrEventListenerObject | null][] = [];
const addListener = EventTarget.prototype.addEventListener;
/**
 * The window's own addEventListener. The test environment copies it onto the global object, so a
 * spy on EventTarget.prototype never sees the window's listeners: an old copy's "storage"
 * listener then stayed, started its countdown when a later test's storage event reached it, and
 * ticked on after the file's document was gone.
 */
const addWindowListener = window.addEventListener.bind(window);

/** A fresh copy of the script: no dock, no timers and nothing wired yet. */
const load = async (): Promise<Cook> => {
  vi.resetModules();
  const dock = await import("../../../src/scripts/cook");
  const { keepAwake } = await import("../../../src/scripts/cook-timers");
  return { ...dock, keepAwake };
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

beforeEach(() => {
  localStorage.clear();
  // A timer still counting down would tick on into the next file, after its document is gone.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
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
  vi.spyOn(window, "addEventListener").mockImplementation((type, fn, opts) => {
    added.push([window, type, fn]);
    addWindowListener(type, fn, opts);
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
  document.documentElement.classList.remove("has-dock", "dock-shown");
});

/** A sound player that wakes when asked. */
const asleepWakes = async (): Promise<void> => undefined;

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

/* ---------- the dock on a recipe's page ---------- */

/** The green beans: three steps, the second and third with a timer (4 and 2 minutes). */
const BEANS_PAGE = { slug: "garlic-green-beans" };
const TITLE = "Blistered green beans";
let recipePage = "";

/** The recipe's page in the document, with its cooking wired. */
const openRecipe = async () => {
  document.body.innerHTML = recipePage;
  const cook = await load();
  const root = $("[data-recipe]");
  const say = vi.fn<(text: string) => void>();
  cook.initRecipeCook(root, say);
  const dock = $("[data-dock='cook']");
  const panels = () => $$("[data-dock-panel]", dock);
  return {
    cook,
    root,
    say,
    dock,
    sheet: $("[data-dock-sheet]", dock),
    openBtn: $<HTMLButtonElement>("[data-dock-open]", dock),
    press: () => $<HTMLButtonElement>("[data-rc-cook]").click(),
    panels,
    next: (i = 0) => $<HTMLButtonElement>("[data-dock-next]", panels()[i]).click(),
    prev: (i = 0) => $<HTMLButtonElement>("[data-dock-prev]", panels()[i]).click(),
    count: (i = 0) => text($("[data-dock-count]", panels()[i])),
    step: (i = 0) => text($("[data-dock-step]", panels()[i])),
    uses: (i = 0) => $("[data-dock-uses]", panels()[i]),
    status: () => $$("[data-dock-status] li", dock).map(text),
    titles: () => $$("[data-dock-title]", dock).map(text),
    runs: () => $$("[data-dock-run]", dock),
    live: () => $("[data-dock-live]", dock).textContent,
  };
};

describe("the dock", { tags: ["sanity"] }, () => {
  beforeAll(async () => {
    recipePage = (await renderRoute("lab/recipes/[slug].astro", BEANS_PAGE)).doc.body.innerHTML;
  });

  test("stays hidden until Cook, which adds the recipe and opens it at its first step", async () => {
    const page = await openRecipe();
    expect(page.dock.hidden).toBe(true);
    expect(document.documentElement).not.toHaveClass("has-dock");
    page.press();
    expect(readSet()).toEqual(["garlic-green-beans"]);
    expect(page.dock.hidden).toBe(false);
    expect(page.sheet.hidden).toBe(false);
    expect(document.documentElement).toHaveClass("has-dock", "dock-shown");
    expect(page.openBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe($("[data-dock-heading]"));
    expect(page.titles()).toEqual([
      fill("recipe.dockOne", { title: TITLE }),
      fill("recipe.dockOne", { title: TITLE }),
    ]);
    expect(page.count()).toBe(`${TITLE} · ${fill("recipe.step", { n: 1, total: 3 })}`);
    expect(page.step()).toMatch(/^Heat olive oil/);
    expect(text(page.uses())).toBe(fill("recipe.uses", { list: "olive oil 2 tbsp" }));
    expect($<HTMLButtonElement>("[data-dock-prev]").disabled).toBe(true);
    expect($("[data-dock-quiet]").hidden).toBe(false);
    expect($("[data-dock-shop-note]").hidden).toBe(true);
    expect(text($("[data-dock-shop-h]"))).toBe(fill("recipe.shopCount", { n: 4 }));
  });

  test("moves with Back and Next, remembers the step and shows it in the bar once closed", async () => {
    const page = await openRecipe();
    page.press();
    page.next();
    page.next();
    expect(page.count()).toBe(`${TITLE} · ${fill("recipe.step", { n: 3, total: 3 })}`);
    expect($<HTMLButtonElement>("[data-dock-next]").disabled).toBe(true);
    page.next();
    page.prev();
    expect(JSON.parse(localStorage.getItem("cook.at") ?? "{}")).toEqual({
      "garlic-green-beans": 1,
    });
    $<HTMLButtonElement>("[data-dock-close]").click();
    expect(page.sheet.hidden).toBe(true);
    expect(document.documentElement).not.toHaveClass("dock-shown");
    expect(document.activeElement).toBe(page.openBtn);
    expect(page.status()).toEqual([`${TITLE} · step 2 of 3`]);
    // The bar's button opens it again where it was; Esc closes it.
    page.openBtn.click();
    expect(page.count()).toBe(`${TITLE} · ${fill("recipe.step", { n: 2, total: 3 })}`);
    // Open, the page behind it can't be reached; what the dock says is still heard.
    const behind = $("[data-rc-cook]").closest("article") as HTMLElement;
    expect(behind.inert).toBe(true);
    expect($<HTMLElement>("[data-dock-live]").inert).not.toBe(true);
    expect(pressKey(page.sheet, "a").defaultPrevented).toBe(false);
    // Esc in the search box over it closes the search, not the dock.
    const search = document.body.appendChild(document.createElement("dialog"));
    search.setAttribute("open", "");
    expect(pressKey(page.sheet, "Escape").defaultPrevented).toBe(false);
    expect(page.sheet.hidden).toBe(false);
    search.remove();
    // Esc a header list takes for itself is spent there; from a header link it closes the dock.
    const head = document.body.appendChild(document.createElement("header"));
    head.className = "site-head";
    const link = head.appendChild(document.createElement("a"));
    head.addEventListener("keydown", (e) => e.preventDefault(), { once: true });
    expect(pressKey(link, "Escape").defaultPrevented).toBe(true);
    expect(page.sheet.hidden).toBe(false);
    expect(pressKey(link, "Escape").defaultPrevented).toBe(true);
    expect(page.sheet.hidden).toBe(true);
    head.remove();
    page.openBtn.click();
    expect(pressKey(page.sheet, "Escape").defaultPrevented).toBe(true);
    expect(page.sheet.hidden).toBe(true);
    expect(behind.inert).toBe(false);
    // Closing what is closed, or with focus elsewhere, leaves focus alone.
    page.openBtn.click();
    page.openBtn.click();
    expect(page.sheet.hidden).toBe(true);
    $<HTMLButtonElement>("[data-dock-close]").click();
    expect(page.sheet.hidden).toBe(true);
  });

  test("keeps the screen on while open", async () => {
    const { request, locks } = fakeWakeLock();
    const page = await openRecipe();
    page.press();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    $<HTMLButtonElement>("[data-dock-close]").click();
    expect(locks[0]?.release).toHaveBeenCalled();
  });

  test("a timer started on the page puts its recipe in the dock, so the dock can show it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const page = await openRecipe();
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t0"]').click();
    expect(readSet()).toEqual(["garlic-green-beans"]);
    expect(page.dock.hidden).toBe(false);
    expect(page.sheet.hidden).toBe(true);
    expect(page.runs()).toHaveLength(1);
    // A second one doesn't add it again.
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t1"]').click();
    expect(readSet()).toEqual(["garlic-green-beans"]);
  });

  test("timers run from the dock or the page, ring wherever you are and clear from the dock", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const made = vi.fn<() => void>();
    const gain = {
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime: vi.fn<(v: number, at: number) => void>(),
      },
      connect: (to: object) => to,
      disconnect() {},
    };
    let ended: (() => void) | undefined;
    const oscillator = {
      frequency: { value: 0 },
      connect: vi.fn<(to: object) => object>(() => gain),
      disconnect: vi.fn<() => void>(),
      start: vi.fn<() => void>(),
      stop: vi.fn<(at: number) => void>(),
      addEventListener: (_: string, fn: () => void) => {
        ended = fn;
      },
    };
    vi.stubGlobal(
      "AudioContext",
      class {
        currentTime = 1;
        destination = {};
        constructor() {
          made();
        }
        resume = async () => undefined;
        createGain = () => gain;
        createOscillator = () => oscillator;
      },
    );
    const vibrate = vi.fn<(pattern: number[]) => boolean>(() => true);
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
    const page = await openRecipe();
    page.press();
    page.next();
    const timer = $<HTMLButtonElement>("[data-dock-step] .rc-timer", page.dock);
    expect(timer.dataset["timer"]).toBe("garlic-green-beans-t0");
    expect(timer.getAttribute("aria-label")).toBe(fill("recipe.timer", { time: "4 minutes" }));
    timer.click();
    const onPage = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t0"]');
    expect(onPage).toHaveClass("rc-timer--on");
    expect(text($("[data-dock-step] .rc-timer", page.dock))).toBe(
      fill("recipe.timerLeft", { time: "4:00" }),
    );
    expect(page.status()).toEqual([`${TITLE} · ${fill("recipe.dockTimer", { time: "4:00" })}`]);
    expect($("[data-dock-quiet]").hidden).toBe(true);
    // The page's own timer for step 3: two at once, soonest first.
    vi.advanceTimersByTime(60_000);
    // The running timer keeps focus as the new, sooner one goes in above it.
    const held = page.runs()[0] as HTMLButtonElement;
    held.focus();
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t1"]').click();
    expect(page.runs().map((b) => text($(".dock-run-left", b)))).toEqual(["2:00", "3:00"]);
    expect(page.runs()[1]).toBe(held);
    expect(document.activeElement).toBe(held);
    expect(text(page.runs()[0] as Element)).toContain(`${TITLE}, step 3`);
    vi.advanceTimersByTime(119_000);
    expect(oscillator.start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(oscillator.start).toHaveBeenCalledTimes(1);
    expect(oscillator.stop).toHaveBeenCalledWith(1.6);
    // The beep fades to silence as it stops, and lets go of its nodes once it has.
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.6);
    ended?.();
    expect(oscillator.disconnect).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200]);
    expect(page.live()).toBe(fill("recipe.timeUp", { step: `${TITLE}, step 3` }));
    const done = $<HTMLButtonElement>('[data-dock-run="garlic-green-beans-t1"]');
    expect(done).toHaveClass("dock-run--done");
    expect(text($(".dock-run-left", done))).toBe(t("recipe.timerDone"));
    // Pressing a finished timer clears it; a press beside the buttons does nothing.
    done.click();
    expect(page.runs()).toHaveLength(1);
    $("[data-dock-runs]").click();
    expect(page.runs()).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    expect(page.live()).toBe(fill("recipe.timeUp", { step: `${TITLE}, step 2` }));
    // Both beeps came from the one sound player.
    expect(oscillator.start).toHaveBeenCalledTimes(2);
    expect(made).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(page.status()).toEqual([`${TITLE} · step 2 of 3`]);
    expect(page.say).not.toHaveBeenCalled();
  });

  test("the press that starts a timer wakes the sound, and a sleeping player wakes before it beeps", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const start = vi.fn<() => void>();
    let wake: () => Promise<void> = asleepWakes;
    const players: { state: string; resume: () => Promise<void> }[] = [];
    vi.stubGlobal(
      "AudioContext",
      class {
        currentTime = 0;
        destination = {};
        state = "suspended";
        resume = vi.fn<() => Promise<void>>(() => wake());
        constructor() {
          players.push(this);
        }
        createGain = () => ({
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect: (to: object) => to,
        });
        createOscillator = () => ({
          frequency: {},
          connect: (to: object) => to,
          start,
          stop() {},
          addEventListener() {},
        });
      },
    );
    const page = await openRecipe();
    page.press();
    const t0 = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t0"]');
    const t1 = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t1"]');
    t1.click();
    // Woken during the press itself, not minutes later when the timer ends.
    expect(players).toHaveLength(1);
    expect(players[0]?.resume).toHaveBeenCalledOnce();
    // Still asleep when the timer ends: it beeps once the player wakes, not before.
    vi.advanceTimersByTime(120_000);
    expect(start).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    // A player that won't wake stays quiet, and the timer is still announced.
    wake = () => Promise.reject(new Error("not allowed"));
    t0.click();
    vi.advanceTimersByTime(240_000);
    await Promise.resolve();
    expect(start).toHaveBeenCalledOnce();
    expect(page.live()).toBe(fill("recipe.timeUp", { step: `${TITLE}, step 2` }));
  });

  test("where there is no sound at all, a timer still ends and says so", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.stubGlobal(
      "AudioContext",
      // oxlint-disable-next-line no-extraneous-class -- a browser with no sound: making one throws
      class {
        constructor() {
          throw new Error("no sound");
        }
      },
    );
    const page = await openRecipe();
    page.press();
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t1"]').click();
    vi.advanceTimersByTime(120_000);
    expect(page.live()).toBe(fill("recipe.timeUp", { step: `${TITLE}, step 3` }));
  });

  test("a timer keeps going on the next page, and one that ended while away doesn't ring", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const start = vi.fn<() => void>();
    vi.stubGlobal(
      "AudioContext",
      class {
        currentTime = 0;
        destination = {};
        resume = async () => undefined;
        createGain = () => ({
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect: (to: object) => to,
        });
        createOscillator = () => ({
          frequency: {},
          connect: (to: object) => to,
          start,
          stop() {},
          addEventListener() {},
        });
      },
    );
    let page = await openRecipe();
    page.press();
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t1"]').click();
    $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t0"]').click();
    vi.advanceTimersByTime(130_000);
    expect(start).toHaveBeenCalledTimes(1);
    // Leaving the page stops its countdown and its listeners; the clock goes on.
    const now = Date.now();
    vi.clearAllTimers();
    vi.setSystemTime(now);
    for (const [target, type, fn] of added.splice(0)) target.removeEventListener(type, fn);
    // The next page: the 4-minute one still runs, the 2-minute one shows done without a sound.
    page = await openRecipe();
    expect(page.dock.hidden).toBe(false);
    expect(page.sheet.hidden).toBe(true);
    expect(page.runs().map((b) => b.classList.contains("dock-run--done"))).toEqual([true, false]);
    vi.advanceTimersByTime(110_000);
    expect(start).toHaveBeenCalledTimes(2);
    // Pressed once done, a timer starts again; pressed while running, it stops.
    const t0 = $<HTMLButtonElement>('.rc-step .rc-timer[data-timer="garlic-green-beans-t0"]');
    t0.click();
    expect(t0).toHaveClass("rc-timer--on");
    t0.click();
    expect(t0).not.toHaveClass("rc-timer--on");
    // A press beside the timers starts nothing.
    $(".rc-step p").click();
    expect(page.runs()).toHaveLength(1);
  });

  test("an ingredient a swap leaves out is struck in its step, and gone from what the step uses and the shopping list", async () => {
    addToDock({ ...BEANS, swaps: [[], [{ use: "", ratio: 1, out: true }], [], []] });
    localStorage.setItem("recipe.beans", JSON.stringify({ swaps: { 1: 0 } }));
    const page = await openRecipe();
    page.press();
    page.next(0);
    expect($(".ing-name.ing-out", page.panels()[0]).textContent).toBe("garlic");
    expect(text(page.uses(0))).toBe(fill("recipe.uses", { list: "salt a pinch, water" }));
    const shop = $$("[data-dock-shop] li").map(text);
    // Only the other recipe's garlic is left to buy: Beans' two cloves are not added to it.
    expect(shop).toContain("3 cloves garlic");
    expect(shop).toContain("water");
  });

  test("holds several recipes: one card each, one shopping list, Remove and Clear", async () => {
    addToDock(BEANS);
    localStorage.setItem("recipe.beans", JSON.stringify({ system: "metric", swaps: { 1: 0 } }));
    const writeText = fakeClipboard();
    const page = await openRecipe();
    expect(page.status()).toEqual(["Beans · step 1 of 3"]);
    page.press();
    expect(page.titles()[0]).toBe(fill("recipe.dockMany", { n: 2 }));
    expect(page.panels()).toHaveLength(2);
    expect(page.step(0)).toBe("Heat butter2 tbsp in a pan at 175°C.");
    page.next(0);
    expect(page.step(0)).toContain("shallot");
    expect(text(page.uses(0))).toBe(
      fill("recipe.uses", { list: "shallot 2 cloves, salt a pinch, water" }),
    );
    page.next(0);
    expect(page.uses(0).hidden).toBe(true);
    expect($("[data-dock-shop-note]").hidden).toBe(false);
    expect(text($("[data-dock-shop-note]"))).toBe(fill("recipe.shopAll", { n: 2 }));
    expect($<HTMLAnchorElement>("[data-dock-add]").getAttribute("href")).toMatch(/lab\/recipes\/$/);
    const shop = $$("[data-dock-shop] li").map(text);
    expect(shop).toContain("½ tsp + a pinch salt");
    expect(shop).toContain("water");
    $<HTMLButtonElement>("[data-dock-copy]").click();
    await flush();
    expect(writeText.mock.calls[0]?.[0]).toContain("\nwater");
    // The button says how it went, for a moment, and a refused copy says so too.
    expect(text($("[data-dock-copy]"))).toBe(t("copy.done"));
    writeText.mockRejectedValueOnce(new Error("denied"));
    $<HTMLButtonElement>("[data-dock-copy]").click();
    await flush();
    expect(text($("[data-dock-copy]"))).toBe(t("copy.failed"));
    // Remove takes one out; Clear empties the dock and hides it.
    const remove = $<HTMLButtonElement>("[data-dock-remove]", page.panels()[0]);
    expect(remove.getAttribute("aria-label")).toBe(fill("recipe.cookRemove", { title: "Beans" }));
    remove.click();
    expect(page.panels()).toHaveLength(1);
    expect($("[data-dock-panels]")).toHaveClass("dock-panels--one");
    // The recipe's own script shows its Cook button; it isn't loaded here.
    for (const aids of $$("[data-rc-aids]")) aids.hidden = false;
    const clear = $<HTMLButtonElement>("[data-dock-clear]");
    clear.focus();
    clear.click();
    expect(page.dock.hidden).toBe(true);
    // The focus, which was in the dock, goes back to the page's Cook button.
    expect(document.activeElement).toBe($("[data-rc-cook]"));
    expect(page.sheet.hidden).toBe(true);
    expect(document.documentElement).not.toHaveClass("has-dock");
    // Nothing in it, nothing opens.
    page.openBtn.click();
    expect(page.sheet.hidden).toBe(true);
    Reflect.deleteProperty(navigator, "clipboard");
  });

  test("a dock emptied with no Cook button on view puts the focus on the page's main", async () => {
    const page = await openRecipe();
    page.press();
    await flush();
    const clear = $<HTMLButtonElement>("[data-dock-clear]");
    clear.focus();
    expect(document.activeElement).toBe(clear);
    clear.click();
    expect(page.dock.hidden).toBe(true);
    const main = $<HTMLElement>("main");
    expect(document.activeElement).toBe(main);
    expect(main.tabIndex).toBe(-1);
  });

  test("follows another tab, and keeps the page's latest copy of a recipe it holds", async () => {
    addToDock({ ...BEANS, slug: "garlic-green-beans", title: "Old title" });
    const page = await openRecipe();
    expect(page.status()[0]).toMatch(new RegExp(`^${TITLE}`));
    addToDock(RECIPE);
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.set" }));
    expect(page.status()).toHaveLength(2);
    localStorage.setItem(
      "cook.timers",
      JSON.stringify({ "cake-t0": { what: "Cake", end: Date.now() + 5000 } }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.timers" }));
    expect(page.runs()).toHaveLength(1);
    window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    expect(page.status()).toHaveLength(2);
    // Asked for again on the same page, the dock is left as it is.
    const card = page.panels()[0];
    page.cook.initCookDock();
    expect(page.panels()[0]).toBe(card);
    // A step another tab moved to shows here once that tab's change arrives.
    localStorage.setItem("cook.at", JSON.stringify({ "garlic-green-beans": 2 }));
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.ticks" }));
    expect(page.status()[0]).toBe(`${TITLE} · step 3 of 3`);
    // Another tab clearing everything (an event with no key) empties this dock too.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(page.status()).toHaveLength(0);
    expect(document.documentElement).not.toHaveClass("has-dock");
  });

  test("the bar's lines are written again only when one has changed", async () => {
    const page = await openRecipe();
    page.press();
    const line = $("[data-dock-status] li");
    window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    expect($("[data-dock-status] li")).toBe(line);
  });

  test("a page a tab band brings in gets its own dock; the old one lets go of the screen", async () => {
    const { request, locks } = fakeWakeLock();
    const page = await openRecipe();
    page.press();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    const old = page.panels()[0];
    page.cook.initCookDock();
    expect(page.panels()[0]).toBe(old);
    expect(locks[0]?.release).not.toHaveBeenCalled();
    // The recipes list comes in with a dock of its own.
    document.body.innerHTML = recipePage;
    page.cook.initCookDock();
    expect(locks[0]?.release).toHaveBeenCalled();
    expect($("[data-dock-panel]")).not.toBe(old);
    expect($("[data-dock='cook']").hidden).toBe(false);
    expect(text($("[data-dock-status] li"))).toBe(`${TITLE} · step 1 of 3`);
    // A page with no dock drops it, and nothing of the dock is left on the page.
    document.documentElement.classList.add("dock-shown");
    document.body.innerHTML = "<main></main>";
    page.cook.initCookDock();
    expect(document.documentElement).not.toHaveClass("has-dock");
    expect(document.documentElement).not.toHaveClass("dock-shown");
  });

  test("two timers that end together are both said, and the same words twice are said twice", async () => {
    vi.useFakeTimers();
    const page = await openRecipe();
    page.press();
    const end = Date.now() + 1000;
    localStorage.setItem(
      "cook.timers",
      JSON.stringify({ "a-t0": { what: "Rice", end }, "b-t0": { what: "Beans", end } }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.timers" }));
    vi.advanceTimersByTime(1250);
    const both = `${fill("recipe.timeUp", { step: "Rice" })} ${fill("recipe.timeUp", { step: "Beans" })}`;
    expect(page.live()).toBe(both);
    // The same two end together again: the line empties, then says them again.
    const again = Date.now() + 1000;
    localStorage.setItem(
      "cook.timers",
      JSON.stringify({
        "a-t0": { what: "Rice", end: again },
        "b-t0": { what: "Beans", end: again },
      }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "cook.timers" }));
    vi.advanceTimersByTime(1000);
    expect(page.live()).toBe("");
    vi.advanceTimersByTime(60);
    expect(page.live()).toBe(both);
  });

  test("a recipe with no steps shows an empty card", async () => {
    addToDock(BARE);
    const page = await openRecipe();
    page.openBtn.click();
    expect(page.count()).toBe(`Bare · ${fill("recipe.step", { n: 1, total: 0 })}`);
    expect(page.step()).toBe("");
    expect(page.uses().hidden).toBe(true);
  });
});

/** A recipe's or a guide's page with only its Cook button and its data, beside this dock. */
const pageWith = (r: CookRecipe, dock: string): string =>
  `<article data-recipe="${r.slug}"><button data-rc-cook>Cook</button>
    <script type="application/json" data-cook-recipe>${JSON.stringify(r)}</script></article>${dock}`;

/** Wires that page with a fresh copy of the script, and presses Cook. */
const cookOn = async (): Promise<void> => {
  const cook = await load();
  cook.initRecipeCook($("[data-recipe]"), () => {});
  $<HTMLButtonElement>("[data-rc-cook]").click();
};

describe("pages with less", { tags: ["regression"] }, () => {
  test("a page without a dock or a recipe's data still wires its timers", async () => {
    document.body.innerHTML = `<article data-recipe="x">
        <button data-rc-cook>Cook</button>
        <script type="application/json" data-cook-recipe>{not json</script>
        <ol><li class="rc-step"><p><button class="rc-timer" data-from="1" data-unit="minutes" data-step="1"><span></span></button></p></li></ol>
      </article>`;
    const cook = await load();
    cook.initRecipeCook($("[data-recipe]"), () => {});
    expect($<HTMLButtonElement>("[data-rc-cook]").hidden).toBe(true);
    expect($<HTMLButtonElement>(".rc-timer").dataset["what"]).toBe(", step 1");
    expect(() => cook.initCookDock()).not.toThrow();
  });

  test("a timer button with only its amount, on a page that's only a recipe, still runs", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const root = document.createElement("article");
    root.innerHTML = `<button class="rc-timer" data-from="1">1</button>`;
    document.body.replaceChildren(root);
    const cook = await load();
    cook.initRecipeCook(root, () => {});
    const b = $<HTMLButtonElement>(".rc-timer");
    expect(b.dataset["timer"]).toBe("-t0");
    b.click();
    expect(b).toHaveClass("rc-timer--on");
  });

  test("a dock missing its parts still holds what Cook adds", async () => {
    document.body.innerHTML = pageWith(
      BEANS,
      `<section data-dock="cook" hidden><div data-dock-sheet hidden><div data-dock-panels></div></div>
      <template data-dock-panel-tpl><article data-dock-panel><div data-dock-step></div></article></template>
      </section>`,
    );
    localStorage.setItem("cook.at", JSON.stringify({ beans: 1 }));
    await cookOn();
    expect($("[data-dock-sheet]").hidden).toBe(false);
    const b = $<HTMLButtonElement>("[data-dock-step] .rc-timer");
    expect(b.querySelector("svg")).toBeNull();
    b.click();
    expect(b).toHaveClass("rc-timer--on");
    for (const [target, type, fn] of added.splice(0)) target.removeEventListener(type, fn);

    // A dock with no sheet to open or close.
    vi.clearAllTimers();
    document.body.innerHTML = pageWith(BEANS, `<section data-dock="cook" hidden></section>`);
    await expect(cookOn()).resolves.toBeUndefined();
    expect($("[data-dock]").hidden).toBe(false);
    expect($$("[data-dock-panel], [data-dock] article")).toHaveLength(0);
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect($("[data-dock]").hidden).toBe(true);
  });
});

/* ---------- Build mode: a project's guide in the dock ---------- */

/** A guide as a project's Guide carries it: two steps, the first with a photo and two tools. */
const GUIDE: CookRecipe = buildCookRecipe({
  slug: "lab/projects/bench",
  title: "Bench",
  kind: "guide",
  weights: {},
  swaps: [[], []],
  ingredients: [
    { name: "2x4 boards", amount: { from: 6, unit: "" } },
    { name: "screws", amount: { from: 24, unit: "" } },
  ],
  steps: [
    {
      n: 1,
      parts: [
        { kind: "text", text: "Cut " },
        { kind: "ingredient", index: 0 },
        { kind: "text", text: " on the " },
        { kind: "tool", name: "Ryobi table saw" },
      ],
      uses: [0],
      photo: {
        src: "https://media.test/1.webp",
        srcset: "https://media.test/1.webp 480w",
        width: 480,
        height: 320,
        alt: "The cut boards.",
      },
      tools: [
        { name: "Ryobi table saw", href: "toolkit/?for=lab/projects/bench#saw" },
        { name: "Clamps" },
      ],
    },
    {
      n: 2,
      parts: [
        { kind: "text", text: "Fix with " },
        { kind: "ingredient", index: 1 },
      ],
      uses: [1],
    },
  ],
});

describe("Build mode", { tags: ["sanity"] }, () => {
  beforeAll(async () => {
    recipePage = (await renderRoute("lab/recipes/[slug].astro", BEANS_PAGE)).doc.body.innerHTML;
  });

  test.each([
    ["a guide", [GUIDE], fill("build.dockOne", { title: "Bench" })],
    ["guides", [GUIDE, { ...GUIDE, slug: "lab/projects/shelf" }], fill("build.dockMany", { n: 2 })],
    ["recipes and guides together", [GUIDE, RECIPE], fill("build.dockMixed", { n: 2 })],
    ["recipes", [RECIPE, BEANS], fill("recipe.dockMany", { n: 2 })],
  ])("names what the dock holds: %s", async (_, held, title) => {
    for (const r of held) addToDock(r);
    const page = await openRecipe();
    expect(page.titles()).toEqual([title, title]);
  });

  test("a tool link the dock kept from before, written from its guide's page, lands under the site's root", async () => {
    const [first] = GUIDE.steps;
    addToDock({
      ...GUIDE,
      steps: [
        {
          ...first,
          tools: [{ name: "Saw", href: "../../../toolkit/?for=lab/projects/bench#saw" }],
        },
      ],
    } as typeof GUIDE);
    document.body.dataset["root"] = "/base/";
    onTestFinished(() => void document.body.removeAttribute("data-root"));
    const page = await openRecipe();
    page.openBtn.click();
    const kept = $<HTMLAnchorElement>("[data-dock-tools] a", page.panels()[0] as HTMLElement);
    expect(new URL(kept.href).pathname).toBe("/base/toolkit/");
    expect(new URL(kept.href).hash).toBe("#saw");
  });

  test("a dock of guides alone speaks of projects and materials, and adds another from Projects", async () => {
    addToDock(GUIDE);
    addToDock({ ...GUIDE, slug: "lab/projects/shelf", title: "Shelf" });
    const page = await openRecipe();
    page.openBtn.click();
    const add = $<HTMLAnchorElement>("[data-dock-add]");
    expect(add.getAttribute("href")).toBe(add.dataset["projects"]);
    expect(add.getAttribute("href")).toMatch(/lab\/projects\/$/);
    expect(text($("[data-dock-shop-h]"))).toBe(fill("build.shopCount", { n: 2 }));
    expect(text($("[data-dock-shop-note]"))).toBe(fill("build.shopAll", { n: 2 }));
  });

  test("a list of one thing counts it as one item", async () => {
    addToDock({ ...GUIDE, ingredients: GUIDE.ingredients.slice(0, 1) });
    const page = await openRecipe();
    page.openBtn.click();
    expect(text($("[data-dock-shop-h]"))).toBe("Materials · 1 item");
  });

  test("shows one step at a time with its photo, its tools and a checklist it keeps", async () => {
    addToDock(GUIDE);
    const page = await openRecipe();
    page.openBtn.click();
    expect(page.titles()[0]).toBe(fill("build.dockOne", { title: "Bench" }));
    const card = page.panels()[0] as HTMLElement;
    expect(page.count()).toBe(`Bench · ${fill("recipe.step", { n: 1, total: 2 })}`);
    expect(page.step()).toBe("Cut 2x4 boards6 on the Ryobi table saw");
    const fig = $("[data-dock-photo]", card);
    const img = $<HTMLImageElement>("img", fig);
    expect(fig.hidden).toBe(false);
    expect(img.getAttribute("sizes")).toBe("(min-width: 700px) 40rem, 100vw");
    expect([img.getAttribute("src"), img.alt, img.width]).toEqual([
      "https://media.test/1.webp",
      "The cut boards.",
      480,
    ]);
    const tools = $("[data-dock-tools]", card);
    expect(text(tools)).toBe(`${t("build.tools")} Ryobi table saw, Clamps`);
    // The link is kept from the site's root, and the dock writes it for the page it is on.
    const root = new URL(document.body.dataset["root"] ?? "/", location.href);
    expect($$<HTMLAnchorElement>("a", tools).map((a) => a.href)).toEqual([
      new URL("toolkit/?for=lab/projects/bench#saw", root).href,
    ]);
    // What it uses is in the checklist, not on its own line.
    expect(page.uses().hidden).toBe(true);
    const check = $("[data-dock-check]", card);
    expect(check.getAttribute("aria-label")).toBe(t("build.checklist"));
    expect($$("li", check).map(text)).toEqual(["6 2x4 boards"]);
    $<HTMLInputElement>("input", check).click();
    expect(JSON.parse(localStorage.getItem("cook.ticks") ?? "{}")).toEqual({
      "lab/projects/bench": ["1:m0"],
    });
    page.next();
    expect(fig.hidden).toBe(true);
    expect(fig.children).toHaveLength(0);
    expect(tools.hidden).toBe(true);
    expect($$("li", check).map(text)).toEqual(["24 screws"]);
    page.prev();
    const ticked = $<HTMLInputElement>("[data-tick='1:m0']", card);
    expect(ticked.checked).toBe(true);
    // Unticked again, it is forgotten.
    ticked.click();
    expect(JSON.parse(localStorage.getItem("cook.ticks") ?? "{}")).toEqual({
      "lab/projects/bench": [],
    });
  });

  test("a photo without a srcset drops the last one's, and a step with nothing to tick hides its list", async () => {
    addToDock({
      ...GUIDE,
      steps: [
        {
          ...(GUIDE.steps[0] as CookRecipe["steps"][number]),
          photo: { src: "a.webp", width: 2, height: 1, alt: "" },
        },
        { n: 2, parts: [{ kind: "text", text: "Wait." }], uses: [] },
      ],
    });
    const page = await openRecipe();
    page.openBtn.click();
    const card = page.panels()[0] as HTMLElement;
    expect($("[data-dock-photo] img", card).hasAttribute("srcset")).toBe(false);
    page.next();
    expect($("[data-dock-check]", card).hidden).toBe(true);
  });

  test("a dock missing Build mode's parts still steps through a guide", async () => {
    document.body.innerHTML = pageWith(
      GUIDE,
      `<section data-dock="cook" hidden><div data-dock-sheet hidden><div data-dock-panels></div></div>
      <template data-dock-panel-tpl><article data-dock-panel><div data-dock-step></div><figure data-dock-photo></figure><button data-dock-next></button></article></template>
      </section>`,
    );
    await cookOn();
    expect(text($("[data-dock-step]"))).toBe("Cut 2x4 boards6 on the Ryobi table saw");
    $<HTMLButtonElement>("[data-dock-next]").click();
    expect(text($("[data-dock-step]"))).toBe("Fix with screws24");
  });

  test("taking a guide out, or clearing the dock, forgets its checklist too", () => {
    addToDock(GUIDE);
    localStorage.setItem(
      "cook.ticks",
      JSON.stringify({ "lab/projects/bench": ["1:m0"], other: ["x"], bad: 3 }),
    );
    removeFromDock(GUIDE.slug);
    expect(JSON.parse(localStorage.getItem("cook.ticks") ?? "{}")).toEqual({ other: ["x"] });
    clearDock();
    expect(JSON.parse(localStorage.getItem("cook.ticks") ?? "{}")).toEqual({});
  });
});
