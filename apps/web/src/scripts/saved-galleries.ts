// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Your client galleries, first on Studio: a card for each client gallery saved on this browser,
 * newest three first with Show all for the rest, each marked as a client gallery and each with
 * Forget; the line under the heading forgets them all. The page holds nothing private; the cards
 * are drawn here from local storage, and their covers come from the client server, as on the
 * gallery itself. The theme script has already held their space (`data-galleries` on the root).
 * A gallery whose link has expired or was revoked leaves the block: each link is asked about when
 * the page loads, at most once an hour.
 *
 * @module
 */

import { $, $$ } from "./dom";
import { shortDay } from "../lib/dates";
import { API, openSession } from "./clients/session";
import { forget, loadSaved, type Saved } from "./clients/store";

/** Session storage's key for when each gallery's link was last asked about. */
export const CHECKED = "clients.checked";
/** How long a link that answered is trusted before it is asked about again, in ms. */
export const CHECK_MS = 60 * 60 * 1000;

/** Whether a saved link still opens its gallery. An answer that isn't a plain no counts as yes. */
const stillOpens = async (s: Saved): Promise<boolean> => {
  try {
    return (await openSession(s.token)) !== undefined;
  } catch {
    // No answer, or too many tries: nothing is known, so the gallery stays.
    return true;
  }
};

/** When each gallery was last asked about, this visit; nothing when storage is off or garbled. */
const lastChecked = (): Record<string, number> => {
  try {
    const seen = JSON.parse(sessionStorage.getItem(CHECKED) ?? "{}") as unknown;
    return typeof seen === "object" && seen !== null ? (seen as Record<string, number>) : {};
  } catch {
    return {};
  }
};

/**
 * Forgets the galleries whose links no longer open.
 *
 * @param opens Asks about one link.
 * @returns Whether any was forgotten.
 */
const dropExpired = async (opens: (s: Saved) => Promise<boolean>): Promise<boolean> => {
  const seen = lastChecked();
  const due = loadSaved().filter((s) => Date.now() - (seen[s.gallery] ?? 0) >= CHECK_MS);
  const gone = (
    await Promise.all(due.map(async (s) => ((await opens(s)) ? undefined : s.gallery)))
  ).filter((gallery) => gallery !== undefined);
  for (const gallery of gone) forget(gallery);
  const kept = new Set(loadSaved().map((s) => s.gallery));
  try {
    sessionStorage.setItem(
      CHECKED,
      JSON.stringify(
        Object.fromEntries(
          [...kept].map((gallery) => [
            gallery,
            due.some((s) => s.gallery === gallery) ? Date.now() : (seen[gallery] ?? 0),
          ]),
        ),
      ),
    );
  } catch {
    // Storage off: each load asks again.
  }
  return gone.length > 0;
};

/** How many cards show before Show all. */
const FIRST = 3;

/** One saved gallery's card. */
const card = (tpl: HTMLTemplateElement, box: HTMLElement, s: Saved): HTMLElement => {
  const li = (tpl.content.firstElementChild as HTMLElement).cloneNode(true) as HTMLElement;
  li.dataset["gallery"] = s.gallery;
  const cover = document.createElement("img");
  cover.src = `${API}t/${s.link}/photo/${s.cover}/web`;
  cover.alt = "";
  cover.loading = "lazy";
  // No cookie or no server: the card keeps its tint, and its title still opens the gallery.
  cover.addEventListener("error", () => cover.remove(), { once: true });
  ($(".gc-main", li) as HTMLElement).prepend(cover);
  ($(".gc-eye", li) as HTMLElement).textContent = [s.place, shortDay(s.date)]
    .filter(Boolean)
    .join(" · ");
  const a = $<HTMLAnchorElement>(".gc-title a", li) as HTMLAnchorElement;
  a.textContent = s.title;
  a.href = `${a.getAttribute("href") ?? ""}#${s.token}`;
  ($(".saved-count", li) as HTMLElement).textContent =
    s.count === 1
      ? (box.dataset["one"] ?? "")
      : (box.dataset["many"] ?? "").replace("{n}", String(s.count));
  return li;
};

/**
 * Draws Your client galleries, or the one line for clients when nothing is saved.
 *
 * @param opens Asks whether a saved link still opens its gallery (the client server, or a
 *   stand-in in tests).
 * @returns Done once the expired galleries have been dropped.
 */
export const initSavedGalleries = async (
  opens: (s: Saved) => Promise<boolean> = stillOpens,
): Promise<void> => {
  const box = $("[data-saved-gals]");
  const list = $("[data-saved-list]");
  const tpl = $<HTMLTemplateElement>("[data-saved-card]");
  if (!box || !list || !tpl) return;
  const all = $("[data-saved-all]", box);
  const draw = (): void => {
    const saved = loadSaved();
    const root = document.documentElement;
    if (saved.length === 0) delete root.dataset["galleries"];
    else root.dataset["galleries"] = String(Math.min(saved.length, FIRST));
    const open = all?.dataset["open"] !== undefined;
    list.replaceChildren(
      ...saved.slice(0, open ? saved.length : FIRST).map((s) => card(tpl, box, s)),
    );
    if (all) all.hidden = open || saved.length <= FIRST;
  };
  all?.addEventListener("click", () => {
    all.dataset["open"] = "";
    draw();
    $$<HTMLElement>("li", list)[FIRST]?.querySelector("a")?.focus();
  });
  /** After a Forget took its own button away, the keyboard goes on from what is left. */
  const refocus = (at: number): void => {
    const links = $$<HTMLElement>(".gc-title a", list);
    (links[Math.min(at, links.length - 1)] ?? $("[data-saved-none]"))?.focus();
  };
  list.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("[data-forget]");
    const li = button?.closest<HTMLElement>("[data-gallery]");
    if (!li) return;
    const at = $$("[data-gallery]", list).indexOf(li);
    forget(li.dataset["gallery"] as string);
    draw();
    refocus(at);
  });
  $("[data-forget-all]", box)?.addEventListener("click", () => {
    for (const s of loadSaved()) forget(s.gallery);
    draw();
    refocus(0);
  });
  draw();
  if (await dropExpired(opens)) draw();
};
