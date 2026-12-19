// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Your galleries, on Studio: a card for each client gallery saved on this browser, newest three
 * first with Show all for the rest, each with Forget. The page holds nothing private; the cards are
 * drawn here from local storage, and their covers come from the client server, as on the gallery
 * itself. The theme script has already held their space (`data-galleries` on the root).
 *
 * @module
 */

import { $, $$ } from "./dom";
import { shortDay } from "../lib/dates";
import { API } from "./clients/session";
import { forget, loadSaved, type Saved } from "./clients/store";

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

/** Draws Your galleries, or the one line for clients when nothing is saved. */
export const initSavedGalleries = (): void => {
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
  list.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("[data-forget]");
    const li = button?.closest<HTMLElement>("[data-gallery]");
    if (!li) return;
    forget(li.dataset["gallery"] as string);
    draw();
  });
  draw();
};
