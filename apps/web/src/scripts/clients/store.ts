// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The galleries a client has opened on this browser, in its local storage: one entry per gallery,
 * each forgettable on its own. A browser that blocks storage throws on reading `localStorage`
 * itself, so each function reads it inside its `try`.
 *
 * @module
 */

/** One gallery remembered on this browser. */
export interface Saved {
  readonly token: string;
  readonly link: string;
  readonly gallery: string;
  readonly title: string;
  readonly place?: string;
  readonly date: string;
  readonly count: number;
  readonly cover: string;
  readonly last?: string;
}

/** Whether a stored entry has all a card draws from: one that doesn't is left out, not drawn broken. */
const isSaved = (entry: unknown): entry is Saved => {
  const s = entry as Partial<Record<keyof Saved, unknown>> | null;
  return (
    typeof s === "object" &&
    s !== null &&
    (["token", "link", "gallery", "title", "date", "cover"] as const).every(
      (key) => typeof s[key] === "string",
    ) &&
    typeof s.count === "number" &&
    (s.place === undefined || typeof s.place === "string")
  );
};

/** Local storage's key for the galleries opened on this browser. */
export const STORE = "clients.galleries";

/** The galleries saved on this browser, newest first; nothing when storage is off or garbled. */
export const loadSaved = (store?: Pick<Storage, "getItem">): Saved[] => {
  try {
    const list = JSON.parse((store ?? localStorage).getItem(STORE) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter(isSaved) : [];
  } catch {
    return [];
  }
};

/** Saves a gallery, replacing an earlier link to the same gallery. Gives whether it is new. */
export const save = (entry: Saved, store?: Pick<Storage, "getItem" | "setItem">): boolean => {
  const list = loadSaved(store);
  const isNew = !list.some((s) => s.gallery === entry.gallery);
  try {
    (store ?? localStorage).setItem(
      STORE,
      JSON.stringify([entry, ...list.filter((s) => s.gallery !== entry.gallery)]),
    );
  } catch {
    // Storage full or turned off: the gallery still opens, it just isn't remembered.
    return false;
  }
  return isNew;
};

/** Forgets one gallery on this browser. */
export const forget = (gallery: string, store?: Pick<Storage, "getItem" | "setItem">): void => {
  try {
    (store ?? localStorage).setItem(
      STORE,
      JSON.stringify(loadSaved(store).filter((s) => s.gallery !== gallery)),
    );
  } catch {
    // Nothing to forget.
  }
};
