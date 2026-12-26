// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * "Links you've made": every share made from the open client link, each with Copy link and Delete.
 *
 * @module
 */

import { HOUR_S, MINUTE_S } from "@markurtz/media-contract/limits";
import { $, $$ } from "../dom";
import { shortDay } from "../../lib/dates";
import { image, LONG_TOAST_MS, type Portal } from "./page";
import { ask, photoUrl, type Session } from "./session";

/** How many photos a row shows. */
const LINK_THUMBS = 3;
/** The Worker's answer once a client link has asked too much: its Retry-After says for how long. */
const TOO_MANY = 429;
/** The answer once the link no longer works, or its cookie is gone. */
const REFUSED = 403;

/** A share, as the Worker lists it. */
export interface MadeLink {
  readonly id: string;
  readonly url: string;
  /** How many photos it shares; null for the whole gallery. */
  readonly count: number | null;
  readonly download: boolean;
  readonly made: string;
  readonly photos: readonly string[];
}

/**
 * What to say when something the link asked for didn't work, or got no answer. Asked too much,
 * the Worker's Retry-After says which wait it is: a minute for a burst, an hour, or longer for
 * the day's count.
 */
export const failure = (p: Portal, res: Response | undefined): string => {
  if (res?.status === TOO_MANY) {
    const after = Number(res.headers.get("retry-after") ?? HOUR_S);
    return p.t(after <= MINUTE_S ? "tooFast" : after > HOUR_S ? "tooManyToday" : "tooMany");
  }
  return p.t(res?.status === REFUSED ? "refused" : "failed");
};

/**
 * The shares made or deleted on this page that the Worker's list may not show yet: it lists them
 * from KV, whose listings can lag its writes by up to a minute. Each is kept until the list agrees.
 */
const pending = new WeakMap<Session, { made: Map<string, MadeLink>; deleted: Set<string> }>();

const pendingFor = (s: Session) => {
  const known = pending.get(s) ?? { made: new Map<string, MadeLink>(), deleted: new Set<string>() };
  pending.set(s, known);
  return known;
};

/** Notes a share this page just made, so the list shows it at once. */
export const noteMade = (s: Session, link: MadeLink): void => {
  pendingFor(s).made.set(link.id, link);
};

/** Notes a share this page just deleted, so the list never shows it again. */
const noteDeleted = (s: Session, id: string): void => {
  const known = pendingFor(s);
  known.made.delete(id);
  known.deleted.add(id);
};

/** The Worker's list with this page's own changes the list doesn't show yet, newest first. */
export const withPending = (s: Session, listed: readonly MadeLink[]): MadeLink[] => {
  const known = pendingFor(s);
  const ids = new Set(listed.map((link) => link.id));
  for (const id of known.made.keys()) if (ids.has(id)) known.made.delete(id);
  for (const id of known.deleted) if (!ids.has(id)) known.deleted.delete(id);
  return [...listed.filter((link) => !known.deleted.has(link.id)), ...known.made.values()].toSorted(
    (a, b) => b.made.localeCompare(a.made),
  );
};

/** The Worker's last list for each session, so a change on this page recounts without asking. */
const listed = new WeakMap<Session, readonly MadeLink[]>();

/** The list, or the Worker's answer when it gave none. */
const fetchLinks = async (s: Session): Promise<MadeLink[] | Response | undefined> => {
  const res = await ask(`${s.base}shares`);
  if (!res?.ok) return res;
  let shares: MadeLink[];
  try {
    ({ shares } = (await res.json()) as { shares: MadeLink[] });
  } catch {
    return undefined;
  }
  listed.set(s, shares);
  return withPending(s, shares);
};

const setCount = (p: Portal, n: number): void => {
  const button = $("[data-open-links]", p.root);
  if (button) button.textContent = p.t("linksMade", { n });
};

/** Brings the count on the "Links you've made" button up to date from the Worker's list. */
export const countLinks = async (p: Portal, s: Session): Promise<void> => {
  if (!$("[data-open-links]", p.root) || s.link.kind !== "client") return;
  const links = await fetchLinks(s);
  // The count is a nicety; the list itself says what went wrong. Another gallery opened since
  // has its own count.
  if (Array.isArray(links) && p.state.session === s) setCount(p, links.length);
};

/**
 * Recounts after a share made or deleted here, from the list already fetched and this page's own
 * changes: each listing is one of KV's 1,000 a day for the whole account.
 */
export const recountLinks = (p: Portal, s: Session): void => {
  const known = listed.get(s);
  if (known && s.link.kind === "client") setCount(p, withPending(s, known).length);
  else void countLinks(p, s);
};

/** What takes back a Delete's question whose time ran out while its delete was on its way. */
const asked = new WeakMap<HTMLElement, () => void>();

/** How long Delete's "Sure?" waits for the second press, in ms. */
const SURE_MS = 5000;

/** One share's row. */
const row = (p: Portal, s: Session, link: MadeLink): HTMLElement => {
  const li = p.tpl("link");
  li.dataset["linkId"] = link.id;
  li.dataset["url"] = new URL(link.url, location.origin).href;
  ($(".cg-lk-th", li) as HTMLElement).append(
    ...link.photos.slice(0, LINK_THUMBS).map((id) => image(photoUrl(s, id, "thumb"), "")),
  );
  const main = $(".cg-lk-main", li) as HTMLElement;
  ($("strong", main) as HTMLElement).textContent =
    link.count === null
      ? p.t("whole")
      : link.count === 1
        ? p.t("onePhoto")
        : p.t("photos", { n: link.count });
  ($("span", main) as HTMLElement).textContent = p.t("made", { date: shortDay(link.made) });
  ($(".cg-lk-url", li) as HTMLElement).textContent = `${location.host}/s/…`;
  const status = $(".cg-lk-st", li) as HTMLElement;
  status.textContent = link.download ? p.t("canDownload") : p.t("viewOnly");
  status.classList.toggle("is-dl", link.download);
  return li;
};

/** Shows the list. */
export const showLinks = async (p: Portal, s: Session): Promise<void> => {
  p.show("links");
  p.el("[data-back]").textContent = p.t("back", { title: s.gallery.title });
  const list = p.el("[data-links]");
  list.replaceChildren();
  const links = await fetchLinks(s);
  // The answer belongs to the list that asked: not to another gallery, or to the gallery itself
  // once Back has been pressed.
  if (p.state.session !== s || p.el("[data-view='links']").hidden) return;
  if (!Array.isArray(links)) {
    p.toast(failure(p, links));
    return;
  }
  p.el("[data-no-links]").hidden = links.length > 0;
  list.replaceChildren(...links.map((link) => row(p, s, link)));
};

/** Deletes a row's share. Delete is for good, so it asks once, on the button itself. */
export const deleteLink = async (p: Portal, s: Session, button: HTMLElement): Promise<void> => {
  const li = button.closest("[data-link-id]") as HTMLElement;
  if (!button.dataset["sure"]) {
    const label = button.textContent;
    button.dataset["sure"] = "1";
    button.textContent = p.t("deleteSure");
    button.classList.remove("btn--quiet");
    button.classList.add("btn--danger");
    // The question lasts while the button has the keyboard, and a few seconds at most: a stray
    // press later asks again rather than deleting.
    const disarm = (): void => {
      clearTimeout(timer);
      button.removeEventListener("blur", disarm);
      // A delete on its way keeps the question: it takes it back itself if it fails.
      if (button.dataset["busy"]) {
        asked.set(button, disarm);
        return;
      }
      delete button.dataset["sure"];
      button.textContent = label;
      button.classList.add("btn--quiet");
      button.classList.remove("btn--danger");
    };
    const timer = setTimeout(disarm, SURE_MS);
    button.addEventListener("blur", disarm);
    return;
  }
  // A second press while the delete is on its way sends nothing more.
  if (button.dataset["busy"]) return;
  button.dataset["busy"] = "1";
  button.setAttribute("aria-disabled", "true");
  const res = await ask(`${s.base}shares/${li.dataset["linkId"]}`, { method: "DELETE" });
  if (!res?.ok) {
    delete button.dataset["busy"];
    button.removeAttribute("aria-disabled");
    // A question whose time ran out meanwhile goes now: the next press asks again.
    const late = asked.get(button);
    asked.delete(button);
    late?.();
    p.toast(failure(p, res));
    return;
  }
  noteDeleted(s, li.dataset["linkId"] as string);
  li.remove();
  p.el("[data-no-links]").hidden = $$("[data-link-id]", p.root).length > 0;
  p.keepFocus();
  p.toast(p.t("deleted"));
  recountLinks(p, s);
};

/** Copies a row's link. */
export const copyLink = async (p: Portal, button: HTMLElement): Promise<void> => {
  const url = (button.closest("[data-url]") as HTMLElement).dataset["url"] as string;
  try {
    await navigator.clipboard.writeText(url);
    p.toast(p.t("copied"));
  } catch {
    p.toast(p.t("copyFailed", { url }), LONG_TOAST_MS);
  }
};
