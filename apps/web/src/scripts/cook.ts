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
import type { CookRecipe } from "../lib/cook-data";
import { amountText, celsius } from "../lib/recipe-units";
import { amountOf, ingredientAs, shoppingList } from "./cook-shopping";
import {
  AT_KEY,
  TICKS_KEY,
  addToDock,
  choicesOf,
  clearDock,
  dockRecipes,
  readAt,
  readSet,
  readTicks,
  remember,
  removeFromDock,
  resetStore,
  store,
  timerId,
  timerOf,
  type Choices,
  type Timer,
} from "./cook-store";
import {
  clock,
  keepAwake,
  paint,
  painters,
  prepTimer,
  resetTimers,
  timerHooks,
  timerWhat,
  wire,
} from "./cook-timers";

/** Does nothing, until something replaces it. */
const noop = (): void => {};
/** How long the dock's live line stays empty before it says the same words again. */
const SAY_AGAIN_MS = 60;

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
// Another tab changed what the dock shows: the timers' watch on the store draws it again.
timerHooks.redraw = () => dock?.render();

/** Where a recipe is in the dock: its step's index, kept in range. */
const stepAt = (r: CookRecipe, at: Record<string, number>): number =>
  Math.min(Math.max(0, Math.trunc(at[r.slug] ?? 0)), Math.max(0, r.steps.length - 1));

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
  timerHooks.announce = (text) => {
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
    timerHooks.announce = noop;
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
  timerHooks.announce = say;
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
  resetStore();
  resetTimers();
};
