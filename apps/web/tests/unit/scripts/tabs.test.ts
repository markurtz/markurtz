// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The tab band's switch in place: a plain click on another tab goes through the router, a click
// that asks for a new tab or window is the browser's, the header's current marks and the root's
// own marks follow the incoming page, and each incoming page is set up, with the focus kept on the
// tab that was used.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Go } from "../../../src/scripts/tabs";

const navigate = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => undefined));
vi.mock("astro:transitions/client", () => ({ navigate }));

const BAND = `<nav class="tab-band" data-tabs><ul>
  <li><a href="/professional/software/" aria-current="page">Software</a></li>
  <li><a href="/professional/research/">Research</a></li>
</ul></nav>`;

const HEAD = (
  current: string,
): string => `<header class="site-head" data-astro-transition-persist="site-head"><nav>
  <a href="/professional/" aria-current="page">Professional</a>
  <a href="/professional/software/"${current === "software" ? ' aria-current="page"' : ""}>Software</a>
  <a href="/professional/research/"${current === "research" ? ' aria-current="page"' : ""}>Research</a>
</nav></header>`;

/** A page's kept header and footer, and a link between them, with links `up` to the root. */
const chrome = (up: string): string =>
  `<header data-astro-transition-persist="site-head"><a href="${up}">Home</a>` +
  `<a href="${up}studio/">Studio</a></header><main><a href="${up}blog/">Blog</a></main>` +
  `<footer data-astro-transition-persist="site-foot"><a href="${up}colophon/">Colophon</a></footer>`;

/** A page's kept footer with its license line's words and anything after them. */
const foot = (up: string, words: string, extra: string): string =>
  `<footer data-astro-transition-persist="site-foot"><a href="${up}about/">About</a>` +
  `<p><a href="${up}colophon/#licenses" data-licenses>${words}</a>${extra}</p></footer>`;

/** A fresh copy of the module, so each test wires its own listeners on a clean document. */
const load = async (): Promise<typeof import("../../../src/scripts/tabs")> => {
  vi.resetModules();
  return import("../../../src/scripts/tabs");
};

/** The incoming page, as the router parses it. */
const incoming = (current: string): Document => {
  const doc = document.implementation.createHTMLDocument("next");
  doc.documentElement.dataset["page"] = "next";
  doc.body.innerHTML = `${HEAD(current)}<main>${BAND.replace(' aria-current="page"', "").replace(
    'href="/professional/research/"',
    'href="/professional/research/" aria-current="page"',
  )}</main>`;
  return doc;
};

/** Fires the router's swap events, as a page comes in. */
const swap = (next: Document): void => {
  document.dispatchEvent(Object.assign(new Event("astro:before-swap"), { newDocument: next }));
  document.body.innerHTML = next.body.innerHTML;
  document.dispatchEvent(new Event("astro:after-swap"));
};

/** A fresh document, as each test's page. */
const fresh = (): void => {
  document.body.innerHTML = `${HEAD("software")}<main>${BAND}</main>`;
  for (const name of document.documentElement.getAttributeNames())
    document.documentElement.removeAttribute(name);
};

/** The listeners each test adds to the one document, taken off after it. */
const added: [string, EventListenerOrEventListenerObject][] = [];

beforeEach(() => {
  navigate.mockClear();
  fresh();
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
    added.push([type, listener as EventListenerOrEventListenerObject]);
    add(type, listener as EventListenerOrEventListenerObject, options);
  });
});

afterEach(() => {
  for (const [type, listener] of added.splice(0)) document.removeEventListener(type, listener);
  vi.restoreAllMocks();
});

describe("the tab band's switch", { tags: ["sanity"] }, () => {
  test("startTabs uses Astro's router", async () => {
    const { startTabs } = await load();
    startTabs(() => undefined);
    (
      document.querySelector('[data-tabs] a[href="/professional/research/"]') as HTMLElement
    ).click();
    expect(navigate).toHaveBeenCalledOnce();
  });
  test("a plain click on another tab goes through the router instead of a reload", async () => {
    const { initTabs } = await load();
    const go = vi.fn<Go>(async () => undefined);
    initTabs(go, () => undefined);
    const research = document.querySelector(
      '[data-tabs] a[href="/professional/research/"]',
    ) as HTMLElement;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    research.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(go).toHaveBeenCalledWith(expect.stringMatching(/\/professional\/research\/$/), {
      sourceElement: research,
    });
  });

  test("the tab showing does nothing, and a click for a new tab is the browser's", async () => {
    const { initTabs } = await load();
    const go = vi.fn<Go>(async () => undefined);
    initTabs(go, () => undefined);
    const here = new MouseEvent("click", { bubbles: true, cancelable: true });
    (document.querySelector("[data-tabs] [aria-current=page]") as HTMLElement).dispatchEvent(here);
    expect(here.defaultPrevented).toBe(true);
    const research = document.querySelector(
      '[data-tabs] a[href="/professional/research/"]',
    ) as HTMLElement;
    const newTab = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    research.dispatchEvent(newTab);
    expect(newTab.defaultPrevented).toBe(false);
    const taken = new MouseEvent("click", { bubbles: true, cancelable: true });
    taken.preventDefault();
    research.dispatchEvent(taken);
    const elsewhere = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(elsewhere);
    expect(elsewhere.defaultPrevented).toBe(false);
    expect(go).not.toHaveBeenCalled();
  });

  test("an incoming page gets the header's marks and the root's own, and is set up", async () => {
    const { initTabs } = await load();
    const setUp = vi.fn<() => void>();
    initTabs(async () => undefined, setUp);
    document.documentElement.dataset["theme"] = "dark";
    swap(incoming("research"));
    const marked = [...document.querySelectorAll(".site-head a[aria-current]")].map((a) =>
      a.textContent?.trim(),
    );
    expect(marked).toEqual(["Professional", "Research"]);
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(setUp).toHaveBeenCalledOnce();
  });

  test("the root keeps the incoming page's own value for a mark both have", async () => {
    const { keepRootMarks } = await load();
    document.documentElement.dataset["page"] = "old";
    document.documentElement.setAttribute("lang", "en");
    const next = incoming("research");
    keepRootMarks(next);
    expect(next.documentElement.dataset["page"]).toBe("next");
    expect(next.documentElement.hasAttribute("lang")).toBe(false);
  });

  test("the kept header and footer take the incoming page's links, one folder deeper", async () => {
    const { markHeader } = await load();
    document.body.innerHTML = chrome("../");
    const next = document.implementation.createHTMLDocument("next");
    next.body.innerHTML = chrome("../../");
    markHeader(next);
    const hrefs = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["../../", "../../studio/", "../blog/", "../../colophon/"]);
  });

  test("the footer's license line becomes the incoming page's, links and all", async () => {
    const { markHeader } = await load();
    document.body.innerHTML = foot("../", "Code · Photos · Writing", "");
    const next = document.implementation.createHTMLDocument("next");
    const terms = ' · <a href="../../studio/clients/terms/">Gallery</a>';
    next.body.innerHTML = foot("../../", "Code · Writing", terms);
    markHeader(next);
    expect(document.querySelector("footer p")?.textContent).toBe("Code · Writing · Gallery");
    const hrefs = [...document.querySelectorAll("footer a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "../../about/",
      "../../colophon/#licenses",
      "../../studio/clients/terms/",
    ]);
  });

  test("search results left in the kept header neither take nor shift the page's links", async () => {
    const { markHeader } = await load();
    document.body.innerHTML = chrome("../");
    document
      .querySelector("header")
      ?.insertAdjacentHTML("afterbegin", '<a class="search-hit" href="/blog/one/">One</a>');
    const next = document.implementation.createHTMLDocument("next");
    next.body.innerHTML = chrome("../../");
    markHeader(next);
    const hrefs = [...document.querySelectorAll("header a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/blog/one/", "../../", "../../studio/"]);
  });

  test("a header link the incoming page lacks loses its mark", async () => {
    const { markHeader } = await load();
    const next = document.implementation.createHTMLDocument("next");
    markHeader(next);
    expect(document.querySelectorAll(".site-head a[aria-current]")).toHaveLength(0);
  });

  test("the tab used by keyboard keeps the focus on the incoming page; a pointer's does not", async () => {
    const { initTabs } = await load();
    initTabs(
      async () => undefined,
      () => undefined,
    );
    const research = document.querySelector(
      '[data-tabs] a[href="/professional/research/"]',
    ) as HTMLElement;
    research.focus();
    research.click();
    swap(incoming("research"));
    expect(document.activeElement?.textContent).toBe("Research");
    (document.activeElement as HTMLElement).blur();
    const software = document.querySelector(
      '[data-tabs] a[href="/professional/software/"]',
    ) as HTMLElement;
    software.click();
    swap(incoming("research"));
    expect(document.activeElement).toBe(document.body);
  });
});
