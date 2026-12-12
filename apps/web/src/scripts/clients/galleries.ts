// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * "Your photos": a card for each gallery saved on this browser, with Forget under it.
 *
 * @module
 */

import { $ } from "../dom";
import { day, image, type Portal } from "./page";
import { API, openSession, photoUrl } from "./session";
import { forget, loadSaved, type Saved } from "./store";

/** Loads a cover again after opening its link. Offline, or with a dead link, it stays empty. */
const renew = async (s: Saved, cover: HTMLImageElement): Promise<void> => {
  try {
    const open = await openSession(s.token);
    if (open) cover.src = photoUrl(open, open.gallery.cover, "web");
  } catch {
    // The card's title still opens the gallery.
  }
};

/** One saved gallery's card. */
const card = (p: Portal, s: Saved): HTMLElement => {
  const li = p.tpl("card");
  li.dataset["gallery"] = s.gallery;
  const cover = image(`${API}t/${s.link}/photo/${s.cover}/web`, "", "cg-card-img");
  // A cover needs its link's cookie, which a month away clears: opening the link renews it.
  cover.addEventListener("error", () => void renew(s, cover), { once: true });
  ($(".gc-main", li) as HTMLElement).prepend(cover);
  ($(".gc-eye", li) as HTMLElement).textContent = [s.place, day(s.date)]
    .filter(Boolean)
    .join(" · ");
  const a = $<HTMLAnchorElement>(".gc-title a", li) as HTMLAnchorElement;
  a.textContent = s.title;
  a.href = `#${s.token}`;
  ($(".shot-count", li) as HTMLElement).textContent = [
    s.count === 1 ? p.t("onePhoto") : p.t("photos", { n: s.count }),
    s.last ? p.t("lastAdded", { date: day(s.last) }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return li;
};

/** Shows the list. */
export const showList = (p: Portal, saved: readonly Saved[]): void => {
  p.show("list");
  p.el("[data-gals]").replaceChildren(...saved.map((s) => card(p, s)));
};

/** Forgets a card's gallery; its link still works. */
export const forgetCard = (p: Portal, button: HTMLElement): void => {
  const li = button.closest("[data-gallery]") as HTMLElement;
  forget(li.dataset["gallery"] as string);
  li.remove();
  if (loadSaved().length === 0) p.show("none");
  p.keepFocus();
  p.toast(p.t("forgotten"));
};
