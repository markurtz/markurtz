// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel in the toolbar app's shadow root: its styles, its theme and the keys from the site.
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  CHANGED_EVENT,
  type Host,
  isSearchKey,
  isToggleKey,
  mount,
  scoped,
} from "../../../../src/site/panel/mount.tsx";
import { CHANGED } from "../../../../src/site/integration.ts";

const PAGE = {
  address: "/",
  folder: "",
  file: "page.yaml",
  stamp: "s1",
  title: "Home",
  summary: "",
  rows: [{ id: "details", kind: "details", text: "Home" }],
};

/** Every panel mounted, closed after each test: their keys stay on the page. */
const all: ReturnType<typeof mount>[] = [];

/**
 * A toolbar app that does what the panel asks, as Astro's does, and a channel the test speaks on.
 * Closing, Astro asks the app first, then hides it, then says it's closed: `hides` takes the focus
 * away as the browser may.
 */
const host = ({ hides = false } = {}) => {
  const heard: ((file: string) => void)[] = [];
  let mounted: ReturnType<typeof mount> | undefined;
  const h: Host & { says: (file: string) => void } = {
    toggle: vi.fn<(state: boolean) => void>((state) => {
      if (!state && hides) {
        if (mounted?.closing() === false) return;
        (shadow.activeElement as HTMLElement | null)?.blur();
      }
      act(() => mounted?.toggled(state));
    }),
    listen: (fn) => heard.push(fn),
    says: (file) => act(() => heard.forEach((fn) => fn(file))),
  };
  const shadow = document.createElement("div").attachShadow({ mode: "open" });
  document.body.append(shadow.host);
  mounted = mount(shadow, h);
  all.push(mounted);
  return { host: h, mounted, shadow };
};

const press = (init: KeyboardEventInit): boolean =>
  document.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
  );

/** A key press, not sent anywhere. */
const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent("keydown", init);

let reads = 0;

beforeEach(() => {
  reads = 0;
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("/changes"))
      return Response.json({ changes: [], failed: [], warnings: [], staged: 0 });
    // What a page's life holds is read beside the page; only the page's own reads are counted.
    if (url.includes("/life?")) return Response.json({ draft: false, makes: [], usedBy: [] });
    reads += 1;
    return Response.json(url.includes("/pages") ? [] : PAGE);
  });
});

afterEach(() => {
  for (const m of all.splice(0)) act(() => m.toggled(false));
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  document.body.replaceChildren();
  delete document.documentElement.dataset["theme"];
});

describe("the keys", { tags: ["smoke"] }, () => {
  test("⌥E by the key's place, and ⌘K or Ctrl+K", () => {
    expect(isToggleKey(key({ altKey: true, code: "KeyE", key: "´" }))).toBe(true);
    expect(isToggleKey(key({ altKey: true, shiftKey: true, code: "KeyE" }))).toBe(false);
    expect(isToggleKey(key({ code: "KeyE" }))).toBe(false);
    expect(isSearchKey(key({ metaKey: true, key: "k" }))).toBe(true);
    expect(isSearchKey(key({ ctrlKey: true, key: "K" }))).toBe(true);
    expect(isSearchKey(key({ metaKey: true, altKey: true, key: "k" }))).toBe(false);
    expect(isSearchKey(key({ key: "k" }))).toBe(false);
  });

  test("the panel's tokens are set on its own root, and the channel's event is the integration's", () => {
    expect(scoped(":root { --a: 1 } :root[data-theme='dark'] {}")).toBe(
      ".manage { --a: 1 } .manage[data-theme='dark'] {}",
    );
    expect(CHANGED_EVENT).toBe(CHANGED);
  });
});

describe("the mounted panel", { tags: ["smoke"] }, () => {
  test("brings its styles, and is light or dark as the site is", async () => {
    document.documentElement.dataset["theme"] = "dark";
    const { shadow } = host();
    expect(shadow.querySelector("style")).toBeTruthy();
    const box = shadow.querySelector<HTMLElement>(".manage");
    expect(box?.dataset["theme"]).toBe("dark");
    delete document.documentElement.dataset["theme"];
    await waitFor(() => expect(box?.dataset["theme"]).toBeUndefined());
    document.documentElement.dataset["theme"] = "light";
    await waitFor(() => expect(box?.dataset["theme"]).toBe("light"));
  });

  test("⌥E opens and closes it; it's drawn only while open, and kept open for the next page", async () => {
    const { host: h, shadow } = host();
    expect(shadow.querySelector(".panel")).toBeNull();
    expect(press({ altKey: true, code: "KeyE" })).toBe(false);
    expect(h.toggle).toHaveBeenLastCalledWith(true);
    expect(sessionStorage.getItem("manage:open")).toBe("true");
    await waitFor(() => expect(shadow.querySelector(".panel")).toBeTruthy());
    press({ altKey: true, code: "KeyE" });
    expect(h.toggle).toHaveBeenLastCalledWith(false);
    expect(shadow.querySelector(".panel")).toBeNull();
    expect(sessionStorage.getItem("manage:open")).toBe("false");
    press({ key: "a" });
    expect(h.toggle).toHaveBeenCalledTimes(2);
  });

  test("opens again on the next page if it was open; stays shut if it wasn't", () => {
    const shut = host();
    shut.mounted.start();
    expect(shut.host.toggle).not.toHaveBeenCalled();
    sessionStorage.setItem("manage:open", "true");
    const again = host();
    again.mounted.start();
    expect(again.host.toggle).toHaveBeenCalledWith(true);
  });

  test("starts below the site's header", () => {
    const header = document.createElement("header");
    header.getBoundingClientRect = () => ({ bottom: 68.6 }) as DOMRect;
    document.body.append(header);
    const { host: h, shadow } = host();
    h.toggle(true);
    const box = shadow.querySelector<HTMLElement>(".manage");
    expect(box?.style.getPropertyValue("--site-top")).toBe("69px");
    // With no header, it starts at the top.
    header.remove();
    h.toggle(false);
    h.toggle(true);
    expect(box?.style.getPropertyValue("--site-top")).toBe("0px");
  });

  test("gives the focus back to what had it on the page, though Astro hides the panel first", async () => {
    const link = document.createElement("a");
    link.href = "/a/";
    const field = document.createElement("input");
    document.body.append(link, field);
    const { host: h, shadow } = host({ hides: true });
    const focusIn = async (from?: HTMLElement): Promise<void> => {
      if (from) from.focus();
      else link.blur();
      h.toggle(true);
      const heading = await waitFor(() => {
        const found = shadow.querySelector<HTMLElement>("h2");
        if (!found) throw new Error("not drawn");
        return found;
      });
      heading.focus();
      expect(shadow.activeElement).toBe(heading);
    };
    const backOnLink = (): void => expect(document.activeElement).toBe(link);
    // ⌥E
    await focusIn(link);
    press({ altKey: true, code: "KeyE" });
    backOnLink();
    // Escape on the first screen
    await focusIn(link);
    press({ key: "Escape" });
    backOnLink();
    // Close in the head
    await focusIn(link);
    act(() => shadow.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click());
    backOnLink();
    // Opened with nothing on the page focused (or a link gone since), the focus isn't moved.
    await focusIn();
    h.toggle(false);
    expect(document.activeElement).toBe(document.body);
    await focusIn(link);
    link.remove();
    h.toggle(false);
    expect(document.activeElement).toBe(document.body);
    document.body.append(link);
    // Closed from elsewhere, the focus stays where it is.
    await focusIn(link);
    field.focus();
    h.toggle(false);
    expect(document.activeElement).toBe(field);
    // Opened from Astro's toolbar, which hides itself once no app is open: not given back there.
    const toolbar = document.createElement("astro-dev-toolbar");
    toolbar.tabIndex = 0;
    document.body.append(toolbar);
    await focusIn(toolbar);
    h.toggle(false);
    expect(document.activeElement).toBe(document.body);
    // Escape on a later screen steps back, and Astro keeps it open.
    await focusIn();
    press({ metaKey: true, key: "k" });
    await waitFor(() => expect(shadow.querySelector("button.back")).toBeTruthy());
    press({ key: "Escape" });
    h.toggle(false);
    expect(shadow.querySelector(".panel")).toBeTruthy();
  });

  test("Close in its head closes it", async () => {
    const { host: h, shadow } = host();
    h.toggle(true);
    const close = await waitFor(() => {
      const b = shadow.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
      if (!b) throw new Error("not drawn");
      return b;
    });
    act(() => close.click());
    expect(h.toggle).toHaveBeenLastCalledWith(false);
  });

  test("⌘K opens Search while the panel is open, kept from the site's own search; closed, it's the site's", async () => {
    const { host: h, shadow } = host();
    const site = vi.fn<(e: Event) => void>();
    globalThis.addEventListener("keydown", site);
    try {
      press({ metaKey: true, key: "k" });
      expect(h.toggle).not.toHaveBeenCalled();
      expect(site).toHaveBeenCalledOnce();
      h.toggle(true);
      await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
      expect(press({ ctrlKey: true, key: "k" })).toBe(false);
      await waitFor(() => expect(shadow.querySelector("button.back")).toBeTruthy());
      expect(site).toHaveBeenCalledOnce();
    } finally {
      globalThis.removeEventListener("keydown", site);
    }
  });

  test("Escape steps back a screen, keeping Astro from closing; on the first screen it closes", async () => {
    const { host: h, mounted, shadow } = host();
    press({ key: "Escape" });
    expect(h.toggle).not.toHaveBeenCalled();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    press({ metaKey: true, key: "k" });
    await waitFor(() => expect(shadow.querySelector("button.back")).toBeTruthy());
    press({ key: "Escape" });
    await waitFor(() => expect(shadow.querySelector('[data-screen="page"]')).toBeTruthy());
    expect(mounted.closing()).toBe(false);
    expect(mounted.closing()).toBe(true);
    press({ key: "Escape" });
    expect(h.toggle).toHaveBeenLastCalledWith(false);
    expect(mounted.closing()).toBe(true);
  });

  test("keys pressed before the panel has drawn do no harm", () => {
    // A page of its own, so no other panel's keys draw this one.
    const doc = document.implementation.createHTMLDocument();
    const shadow = doc.createElement("div").attachShadow({ mode: "open" });
    const toggle = vi.fn<(state: boolean) => void>();
    const mounted = mount(shadow, { toggle, listen: () => undefined }, doc);
    // Outside act, React draws later, as in the browser.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      mounted.toggled(true);
      doc.dispatchEvent(key({ metaKey: true, key: "k" }));
      doc.dispatchEvent(key({ key: "Escape" }));
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(toggle).toHaveBeenCalledExactlyOnceWith(false);
    act(() => mounted.toggled(false));
  });

  test("passes each changed file to the open panel", async () => {
    const { host: h, shadow } = host();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    const was = reads;
    h.says("page.yaml");
    await waitFor(() => expect(reads).toBe(was + 1));
    h.toggle(false);
    h.says("page.yaml");
    expect(reads).toBe(was + 1);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
