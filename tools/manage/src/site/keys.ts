// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Keys typed while the site reloads. The panel lets the site reload only once typing has paused,
 * but a key can still come while the new page loads, before the panel is back. The integration puts
 * a small script at the top of each dev page that, when the panel was typing in a field as the page
 * went, holds the keys typed until the panel has put the field back, which then types them in.
 *
 * @module
 */

/** Where the panel keeps the field it was typing in as the page went (sessionStorage). */
export const FIELD_KEY = "manage:field";

/** Where keys held on a page that went again before the panel took them wait (sessionStorage). */
export const CARRY_KEY = "manage:keys";

/** The page's global the held keys wait in, and how to stop holding them. */
export const HELD_KEYS = "__manageKeys";
export const STOP_HOLDING = "__manageKeysStop";

/** How long after the page went the held keys are kept, in ms: past that, they're the site's. */
export const HOLD_MS = 10_000;

/** One held key: the text it types, or Backspace. */
export type HeldKey = string;

/**
 * The script, as text for the page's head. It holds printable keys, Enter and Backspace (none with
 * ⌘, Ctrl or ⌥, so the site's shortcuts and the panel's still work), keeps them from the site, and
 * gives up once the panel takes them or after HOLD_MS. If this page goes too before the panel has
 * taken them, they carry over to the next one, and the kept field stays fresh for it.
 */
export const HOLD_SCRIPT = `(() => {
  try {
    const carried = JSON.parse(sessionStorage.getItem(${JSON.stringify(CARRY_KEY)}) || "[]");
    sessionStorage.removeItem(${JSON.stringify(CARRY_KEY)});
    const kept = JSON.parse(sessionStorage.getItem(${JSON.stringify(FIELD_KEY)}) || "null");
    if (!kept || typeof kept.at !== "number" || Date.now() - kept.at > ${HOLD_MS}) return;
    const held = Array.isArray(carried) ? carried : [];
    const hold = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length !== 1 && e.key !== "Enter" && e.key !== "Backspace") return;
      held.push(e.key);
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const carry = () => {
      const now = JSON.parse(sessionStorage.getItem(${JSON.stringify(FIELD_KEY)}) || "null") || kept;
      sessionStorage.setItem(${JSON.stringify(FIELD_KEY)}, JSON.stringify({ ...now, at: Date.now() }));
      sessionStorage.setItem(${JSON.stringify(CARRY_KEY)}, JSON.stringify(held));
    };
    const stop = () => {
      document.removeEventListener("keydown", hold, true);
      removeEventListener("pagehide", carry);
      delete window.${STOP_HOLDING};
    };
    document.addEventListener("keydown", hold, true);
    addEventListener("pagehide", carry);
    window.${HELD_KEYS} = held;
    window.${STOP_HOLDING} = stop;
    setTimeout(stop, ${HOLD_MS});
  } catch {}
})();`;

/** What marks a failing page the toolbar's head was put into (heads.ts): the panel says why. */
export const PROBLEM_MARK = "manage-problem";
