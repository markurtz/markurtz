// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small DOM helpers shared by the site's scripts.
 *
 * @module
 */

import { uiText } from "./strings";

/** The first element that matches, or null. */
export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null => root.querySelector<T>(selector);

/** Every element that matches, as an array. */
export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] => [...root.querySelectorAll<T>(selector)];

/** The closest element to an event's target that matches, or null. */
export const closest = <T extends Element = HTMLElement>(
  event: Event,
  selector: string,
): T | null => (event.target instanceof Element ? event.target.closest<T>(selector) : null);

/**
 * Whether a click asks the browser for something of its own, such as a new tab or window (Cmd,
 * Ctrl, Shift or Alt held, or a button other than the main one), so a script leaves the link alone.
 */
export const ownClick = (event: MouseEvent): boolean =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * The element the address's `#` names, if any. A mistyped link can carry broken escapes, such as a
 * lone `%`, which name nothing rather than stopping the page's scripts.
 */
export const hashTarget = (): HTMLElement | null => {
  try {
    return location.hash
      ? document.getElementById(decodeURIComponent(location.hash.slice(1)))
      : null;
  } catch {
    return null;
  }
};

/** Escapes text for HTML. */
export const esc = (text: string): string =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );

/**
 * Runs a page's setup now and again on each page a tab band brings in without a reload, since a
 * script runs only once however many pages it serves.
 *
 * @param init The setup; it does nothing on a page without its parts.
 */
export const everyPage = (init: () => void): void => {
  init();
  document.addEventListener("astro:after-swap", init);
};

/**
 * Closes a dialog on a press beside it, where the browser doesn't do that itself
 * (`closedby="any"`). The press has to start and end outside the dialog's box: a click on the
 * dialog's own padding stays, and so does a drag that selects its words and ends beside it.
 *
 * @param dlg The dialog.
 */
export const closeOnBackdrop = (dlg: HTMLDialogElement): void => {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outside = (e: MouseEvent): boolean => {
    const box = dlg.getBoundingClientRect();
    return (
      e.target === dlg &&
      (e.clientX < box.left ||
        e.clientX > box.right ||
        e.clientY < box.top ||
        e.clientY > box.bottom)
    );
  };
  let began = false;
  dlg.addEventListener("pointerdown", (e) => {
    began = outside(e);
  });
  dlg.addEventListener("click", (e) => {
    if (began && outside(e)) dlg.close();
    began = false;
  });
};

/** The event the photo viewer sends the document as it moves to another photo. */
export const VIEWER_STEP = "pv:step";

/** Whether what the keyboard was on has gone or is hidden. */
export const focusLost = (): boolean =>
  document.activeElement === document.body || Boolean(document.activeElement?.closest("[hidden]"));

/** True when the visitor asked for less motion. */
export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long a copy button says "Copied" before its label returns, in ms. */
const SAID_MS = 1500;

/** Each copy button's own label and the timer that puts it back, while it says "Copied". */
const said = new WeakMap<
  HTMLElement,
  { readonly before: string; timer: ReturnType<typeof setTimeout> }
>();

/**
 * Copies text. A button with a `[data-say]` label (the photo link buttons, Share) keeps its shape
 * and just says "Copied" for a moment. A second click while it says so restarts the moment, and the
 * label that comes back is always the button's own, never "Copied".
 *
 * @param done What the button says when the copy worked, where "Copied" is not enough.
 * @returns Whether the copy worked.
 */
export const copyText = async (
  button: HTMLElement | null,
  text: string,
  done = uiText("copy.done"),
): Promise<boolean> => {
  const say = button ? $("[data-say]", button) : null;
  const target = say ?? button;
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    ok = false;
  }
  if (!target || !button) return ok;
  // A button named by its aria-label keeps that name, so the result is said in a polite live
  // region of the page's own, made the first time something is copied.
  const live =
    $("[data-copy-live]") ??
    document.body.appendChild(Object.assign(document.createElement("span"), { className: "vh" }));
  live.setAttribute("aria-live", "polite");
  live.dataset["copyLive"] = "";
  const result = ok ? done : uiText("copy.failed");
  live.textContent = result;
  const last = said.get(target);
  if (last) clearTimeout(last.timer);
  const before = last ? last.before : target.innerHTML;
  target.textContent = result;
  button.classList.add("is-said");
  const timer = setTimeout(() => {
    said.delete(target);
    target.innerHTML = before;
    button.classList.remove("is-said");
    live.textContent = "";
  }, SAID_MS);
  said.set(target, { before, timer });
  return ok;
};

/**
 * Where focus goes from the entry at `at` of `n` for a key, or undefined for another key.
 *
 * @param across The entries sit in a row (tabs): the left and right arrows move, not up and down.
 */
export const moveFor = (key: string, at: number, n: number, across = false): number | undefined =>
  ({
    [across ? "ArrowRight" : "ArrowDown"]: (at + 1) % n,
    [across ? "ArrowLeft" : "ArrowUp"]: (at - 1 + n) % n,
    Home: 0,
    End: n - 1,
  })[key];

/**
 * Where a menu goes: under its button, its right edge on the button's, else over it, and inside
 * the window.
 *
 * @param gap The room between the menu and its button, in px.
 * @param edge The room between the menu and the window's sides, in px.
 */
export const menuAt = (
  button: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  menu: Pick<DOMRect, "width" | "height">,
  view: { readonly width: number; readonly height: number },
  gap = 8,
  edge = gap,
): { readonly left: number; readonly top: number } => {
  const left = Math.max(edge, Math.min(button.right - menu.width, view.width - menu.width - edge));
  const below = button.bottom + gap;
  const top =
    below + menu.height <= view.height - edge
      ? below
      : Math.max(edge, button.top - gap - menu.height);
  return { left, top };
};

/** Starts one file's download, through a hidden link. */
export const startDownload = (href: string, name: string): void => {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
};

/** The time between two downloads started in turn, in ms, so the browser keeps up. */
const DOWNLOAD_GAP_MS = 400;

/**
 * Starts downloads in turn, as browsers allow one at a time from a click: the first at once, each
 * later one after the gap.
 *
 * @param starts What starts each download.
 * @param signal Ends the turn early: nothing more starts once it aborts.
 * @returns A promise that settles when the last has started, or the turn was ended.
 */
export const downloadInTurn = (
  starts: readonly (() => void)[],
  signal?: AbortSignal,
): Promise<void> =>
  new Promise((done) => {
    const from = (i: number): void => {
      const start = starts[i];
      if (!start || signal?.aborted) return done();
      start();
      if (i + 1 < starts.length) setTimeout(from, DOWNLOAD_GAP_MS, i + 1);
      else done();
    };
    from(0);
  });
