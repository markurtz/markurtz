// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's page, redrawn in place while a field of the panel's has the focus. A reload would
 * unmount the panel for an instant, and a key typed then reaches no page; so at each pause the
 * page's HTML is fetched from the dev server and only the parts of it that changed are put in
 * place. What the site's own scripts drew (its art, its buttons) stays as it is, and so do Astro's
 * toolbar, the panel in it and the scroll.
 *
 * The dev server marks each element a component draws with where in its source it is drawn: the
 * page as served before and after are matched part by part on those marks. The page as shown has
 * lost the marks (Astro's toolbar takes them), so it is matched to the page as served before
 * element by element, passing over what the site's scripts added. A change of shape (a part more
 * or fewer), or a part not found on the page, isn't patched: the page waits for the reload once the
 * field is left. Nothing here is the site's: it works on whatever page the dev server draws.
 *
 * @module
 */

/** The marks the dev server puts on each element a component draws. */
const FILE = "data-astro-source-file";
const LOC = "data-astro-source-loc";

/** The page's drawn parts, by where the source draws them, each in order. */
const partsOf = (root: ParentNode): Map<string, Element[]> => {
  const parts = new Map<string, Element[]>();
  for (const el of root.querySelectorAll(`[${LOC}]`)) {
    const key = `${el.getAttribute(FILE)}#${el.getAttribute(LOC)}`;
    parts.set(key, [...(parts.get(key) ?? []), el]);
  }
  return parts;
};

/** One part that changed: where it is, and how it was and is now as served. */
interface Change {
  readonly key: string;
  readonly index: number;
  readonly was: Element;
  readonly now: Element;
}

/**
 * The innermost parts that changed between the page as served before and now, or undefined when
 * the page changed shape.
 */
export const changesOf = (was: Document, now: Document): Change[] | undefined => {
  const before = partsOf(was.body);
  const after = partsOf(now.body);
  if (before.size !== after.size) return undefined;
  const changed: Change[] = [];
  for (const [key, olds] of before) {
    const news = after.get(key);
    if (news?.length !== olds.length) return undefined;
    olds.forEach((old, index) => {
      const next = news[index] as Element;
      if (old.outerHTML !== next.outerHTML) changed.push({ key, index, was: old, now: next });
    });
  }
  // A part whose change is all in a part inside it is left to that one.
  return changed.filter((c) => !changed.some((d) => d !== c && c.now.contains(d.now)));
};

/** Puts one part's change on the page as shown: its attributes that changed, and its insides. */
const apply = (shown: Element, { was, now }: Change): void => {
  const names = new Set([...was.getAttributeNames(), ...now.getAttributeNames()]);
  for (const name of names) {
    const value = now.getAttribute(name);
    if (value === was.getAttribute(name)) continue;
    if (value === null) shown.removeAttribute(name);
    else shown.setAttribute(name, value);
  }
  if (was.innerHTML !== now.innerHTML) shown.innerHTML = now.innerHTML;
};

/** What the tool adds to the site's page: its notes, and the toolbar the panel sits in. */
const ADDED = "[data-manage-note], astro-dev-toolbar";

/**
 * Matches the page as served to the page as shown, element by element: each served element to the
 * next shown one of its kind under the same parent, passing over elements the scripts added.
 */
export const matchShown = (
  served: Element,
  shown: Element,
  found: Map<Element, Element> = new Map(),
): Map<Element, Element> => {
  found.set(served, shown);
  // What the tool itself put on the page is no part of it: a served element never takes its place.
  const mine = [...shown.children].filter((el) => !el.matches(ADDED));
  let at = 0;
  for (const child of served.children) {
    const next = mine.findIndex((el, i) => i >= at && el.localName === child.localName);
    if (next < 0) continue;
    matchShown(child, mine[next] as Element, found);
    at = next + 1;
  }
  return found;
};

/**
 * Puts the changes between two servings of the page on the page as shown; false, leaving it, if
 * the page changed shape or a changed part isn't on it.
 */
export const patch = (doc: Document, was: Document, now: Document): boolean => {
  const changes = changesOf(was, now);
  if (!changes) return false;
  const shown = matchShown(was.body, doc.body);
  const targets = changes.map((c) => shown.get(c.was));
  if (targets.some((t) => t === undefined)) return false;
  changes.forEach((c, i) => apply(targets[i] as Element, c));
  if (now.title !== was.title) doc.title = now.title;
  return true;
};

/** The page's redraws: it keeps the page as last served, to patch the next serving against. */
export interface Redraws {
  /** Keeps the page as served now, if none is kept yet. */
  readonly keep: (address: string) => Promise<void>;
  /** Redraws the page in place; false, leaving it, if it can't. */
  readonly redraw: (address: string) => Promise<boolean>;
}

export const redrawsOf = (doc: Document = document, ask: typeof fetch = fetch): Redraws => {
  let served: Document | undefined;
  const serve = async (address: string): Promise<Document | undefined> => {
    try {
      const res = await ask(address, { headers: { accept: "text/html" } });
      if (!res.ok) return undefined;
      return new DOMParser().parseFromString(await res.text(), "text/html");
    } catch {
      return undefined;
    }
  };
  // The read that keeps the page, while it is out: asked for twice at once, it is read once.
  let keeping: Promise<void> | undefined;
  // How many redraws were asked for: an answer older than the newest ask is let be.
  let asks = 0;
  const keepNow = async (address: string): Promise<void> => {
    served ??= await serve(address);
    keeping = undefined;
  };
  return {
    keep: (address) => {
      if (served) return Promise.resolve();
      keeping ??= keepNow(address);
      return keeping;
    },
    redraw: async (address) => {
      asks += 1;
      const mine = asks;
      // A page still being kept is waited for: without it there is nothing to compare with.
      await keeping;
      const now = await serve(address);
      if (mine !== asks || !now || !served || !patch(doc, served, now)) return false;
      served = now;
      return true;
    },
  };
};
