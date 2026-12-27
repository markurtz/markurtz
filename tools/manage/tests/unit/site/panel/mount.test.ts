// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel in the toolbar app's shadow root: its styles, its theme and the keys from the site.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CHANGED_EVENT, type Host, mount } from "../../../../src/site/panel/mount.tsx";
import type { PageCheck } from "../../../../src/site/integration.ts";
import { FIELD_KEY, HELD_KEYS, PROBLEM_MARK, STOP_HOLDING } from "../../../../src/site/keys.ts";

// Stylesheets come empty in these tests: the tokens' are said here, to see where they are set.
vi.mock("@markurtz/tokens/tokens.css?inline", () => ({
  default: ":root { --a: 1 } :root[data-theme='dark'] {}",
}));

const IDLE_MS = 1000;

const OWED = "__manageOwed";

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
      draw(() => mounted?.toggled(state));
    }),
    listen: (fn) => heard.push(fn),
    reload: vi.fn<() => void>(),
    says: (file) => draw(() => heard.forEach((fn) => fn(file))),
  };
  // In Astro's toolbar, as on the site: the page redrawn in place leaves it be.
  const shadow = document.createElement("astro-dev-toolbar").attachShadow({ mode: "open" });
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
/** How many times the page itself was served, to be redrawn in place. */
let saves: string[] = [];
/** The site's page as it is served next, when a test serves one of its own. */
let servedAs: (() => Response | Promise<Response>) | undefined;
let served = 0;
/** What the page check answers. */
let drawn: PageCheck = { ok: true };

/**
 * Draws what a step changes at once, as act would. The panel is mounted as the toolbar mounts it,
 * outside Testing Library, and its reads answer whenever they do, as in the browser: so these tests
 * run outside act's environment, and flush each step's drawing themselves.
 */
const draw = (step: () => unknown): void => {
  flushSync(() => {
    step();
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  reads = 0;
  served = 0;
  drawn = { ok: true };
  servedAs = undefined;
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  saves = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") saves.push(String(init.body));
    // The site's page itself, redrawn in place.
    if (new Headers(init?.headers).get("accept") === "text/html") {
      served += 1;
      if (servedAs) return servedAs();
      return new Response(
        `<title>Drawn ${served}</title><main data-astro-source-loc="1:1">drawn ${served}</main>`,
        { headers: { "Content-Type": "text/html" } },
      );
    }
    if (url.includes("/changes"))
      return Response.json({ changes: [], failed: [], warnings: [], staged: 0 });
    if (url.includes("/check")) return Response.json(drawn);
    // What a page's life holds is read beside the page; only the page's own reads are counted.
    if (url.includes("/life?")) return Response.json({ draft: false, makes: [], usedBy: [] });
    reads += 1;
    return Response.json(url.includes("/pages") ? [] : PAGE);
  });
});

afterEach(() => {
  // Each panel goes with its listeners, so a key in one test reaches no panel of another.
  for (const m of all.splice(0)) draw(() => m.dispose());
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  document.body.replaceChildren();
  delete document.documentElement.dataset["theme"];
});

describe("the keys", { tags: ["smoke"] }, () => {
  test("⌥E by the key's place, and ⌘K or Ctrl+K, each with no other key held", async () => {
    const { host: h, shadow } = host();
    press({ altKey: true, shiftKey: true, code: "KeyE" });
    press({ code: "KeyE", key: "e" });
    expect(h.toggle).not.toHaveBeenCalled();
    // On a Mac ⌥E types an accent.
    press({ altKey: true, code: "KeyE", key: "´" });
    expect(h.toggle).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    // With Shift ⌘K is the browser's own (its console), not Search. A press taken answers false.
    expect(press({ metaKey: true, altKey: true, key: "k" })).toBe(true);
    expect(press({ metaKey: true, shiftKey: true, key: "K" })).toBe(true);
    expect(press({ key: "k" })).toBe(true);
    expect(press({ metaKey: true, key: "k" })).toBe(false);
    expect(press({ ctrlKey: true, key: "K" })).toBe(false);
    await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
  });

  test("the channel's event is the integration's", () => {
    expect(CHANGED_EVENT).toBe("manage:changed");
  });
});

/** The screen kept for the panel to open on. */
const kept = () => JSON.parse(sessionStorage.getItem("manage:place") ?? "null") as unknown;

describe("the mounted panel", { tags: ["smoke"] }, () => {
  test("brings its styles, and is light or dark as the site is", async () => {
    document.documentElement.dataset["theme"] = "dark";
    const { shadow } = host();
    // The site's tokens are set on the panel's own root: the page's is out of its reach.
    expect(shadow.querySelector("style")?.textContent).toContain(
      ".manage { --a: 1 } .manage[data-theme='dark'] {}",
    );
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

  test("on the client page, a note of the Site manager's own opens the galleries' list", async () => {
    // Any other page gets no note.
    host().mounted.start();
    expect(document.querySelector("[data-manage-note]")).toBeNull();
    const main = document.createElement("main");
    document.body.append(main);
    history.pushState({}, "", "/studio/clients/");
    const { host: h, mounted, shadow } = host();
    mounted.start();
    mounted.start();
    const notes = main.querySelectorAll("[data-manage-note]");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.textContent).toBe(
      "Client galleries are made and sent in the Site manager.Open client galleries",
    );
    const open = main.querySelector("button") as HTMLButtonElement;
    const list = { address: "/studio/clients/", screen: { name: "row", row: "galleries" } };
    open.click();
    expect(kept()).toEqual(list);
    expect(h.toggle).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(shadow.querySelector(".panel")).toBeTruthy());
    // Open already: the panel steps to the list, not closed and not drawn anew.
    sessionStorage.removeItem("manage:place");
    const calls = vi.mocked(h.toggle).mock.calls.length;
    const before = shadow.querySelector(".panel");
    draw(() => open.click());
    expect(shadow.querySelector(".panel")).toBe(before);
    expect(kept()).toEqual(list);
    expect(h.toggle).toHaveBeenCalledTimes(calls);
    await waitFor(() => expect(shadow.querySelector(".panel")).toBeTruthy());
    history.pushState({}, "", "/");
    main.remove();
    sessionStorage.removeItem("manage:place");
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
    draw(() => shadow.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click());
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
    await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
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
    draw(() => close.click());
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
      await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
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
    await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
    press({ key: "Escape" });
    await waitFor(() => expect(shadow.querySelector('[data-screen="page"]')).toBeTruthy());
    expect(mounted.closing()).toBe(false);
    expect(mounted.closing()).toBe(true);
    // A dialog of the site's own open (its menu, say): Escape is the site's, and the panel stays.
    const menu = document.createElement("dialog");
    menu.setAttribute("open", "");
    document.body.append(menu);
    press({ key: "Escape" });
    expect(h.toggle).not.toHaveBeenLastCalledWith(false);
    expect(mounted.closing()).toBe(false);
    menu.remove();
    press({ key: "Escape" });
    expect(h.toggle).toHaveBeenLastCalledWith(false);
    expect(mounted.closing()).toBe(true);
  });

  test("a pop-over of the site's open has Escape; a browser that knows none has none open", async () => {
    const { host: h, mounted, shadow } = host();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    const find = document.querySelector.bind(document);
    let known = true;
    vi.spyOn(document, "querySelector").mockImplementation((q: string) => {
      if (q !== ":popover-open") return find(q);
      if (known) return document.body;
      throw new SyntaxError(q);
    });
    press({ key: "Escape" });
    expect(mounted.closing()).toBe(false);
    expect(h.toggle).toHaveBeenCalledExactlyOnceWith(true);
    known = false;
    press({ key: "Escape" });
    expect(h.toggle).toHaveBeenLastCalledWith(false);
    vi.mocked(document.querySelector).mockRestore();
  });

  test("a step back Astro never asked about is forgotten once the key is up", async () => {
    const { host: h, mounted, shadow } = host();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    press({ metaKey: true, key: "k" });
    await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
    // Astro's toolbar is hidden, so Escape let go asks nothing of the panel.
    press({ key: "Escape" });
    document.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
    document.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Escape" }));
    await new Promise((done) => setTimeout(done, 0));
    // The toolbar's own button closes the panel at the first press.
    expect(mounted.closing()).toBe(true);
  });

  test("a key that is part of a word being composed is left to the input method", async () => {
    const { host: h, shadow } = host();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    press({ metaKey: true, key: "k" });
    await waitFor(() => expect(shadow.querySelector("button.k-back")).toBeTruthy());
    // Escape closes the input method's list of characters: the panel neither steps back nor closes.
    press({ key: "Escape", isComposing: true });
    press({ altKey: true, code: "KeyE", isComposing: true });
    expect(shadow.querySelector("button.k-back")).toBeTruthy();
    expect(h.toggle).toHaveBeenCalledExactlyOnceWith(true);
  });

  test("taken off the page, it hears no more keys and leaves nothing of its own there", async () => {
    const page = globalThis as unknown as Record<string, unknown>;
    const { host: h, mounted, shadow } = host();
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
    expect(page["__manageHold"]).toBeTypeOf("function");
    draw(() => mounted.dispose());
    expect(shadow.childElementCount).toBe(0);
    expect(page["__manageHold"]).toBeUndefined();
    press({ altKey: true, code: "KeyE" });
    press({ key: "Escape" });
    expect(h.toggle).toHaveBeenCalledExactlyOnceWith(true);
    // Its theme no longer follows the site's either.
    document.documentElement.dataset["theme"] = "dark";
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem(FIELD_KEY)).toBeNull();
  });

  test("keys pressed before the panel has drawn do no harm", () => {
    // A page of its own, so no other panel's keys draw this one.
    const doc = document.implementation.createHTMLDocument();
    const shadow = doc.createElement("div").attachShadow({ mode: "open" });
    const toggle = vi.fn<(state: boolean) => void>();
    const mounted = mount(
      shadow,
      { toggle, listen: () => undefined, reload: () => undefined },
      doc,
    );
    // Unflushed, React draws later, as in the browser.
    mounted.toggled(true);
    doc.dispatchEvent(key({ metaKey: true, key: "k" }));
    doc.dispatchEvent(key({ key: "Escape" }));
    expect(toggle).toHaveBeenCalledExactlyOnceWith(false);
    draw(() => mounted.toggled(false));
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

/** The panel open on the page's list. */
/** How many times the page check was asked. */
const checks = (): number =>
  vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/check")).length;

const opened = async () => {
  const made = host();
  made.host.toggle(true);
  await waitFor(() => expect(made.shadow.querySelector(".rows")).toBeTruthy());
  return made;
};

describe("the site's reload under the open panel", { tags: ["smoke"] }, () => {
  test("is the site's own while the panel is closed", () => {
    const { mounted, host: h } = host();
    expect(mounted.holdReload()).toBe(false);
    expect(h.reload).not.toHaveBeenCalled();
  });

  test("waits for typing to pause, then reloads if the site still draws the page", async () => {
    const { mounted, host: h } = await opened();
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      press({ key: "a" });
      expect(mounted.holdReload()).toBe(true);
      expect(mounted.holdReload()).toBe(true);
      await vi.advanceTimersByTimeAsync(IDLE_MS - 100);
      expect(h.reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("holds the reload while the page goes to another, and owes it if the page stays", async () => {
    const { mounted, host: h } = await opened();
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      press({ key: "a" });
      expect(mounted.holdReload()).toBe(true);
      globalThis.dispatchEvent(new Event("beforeunload"));
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      expect(h.reload).not.toHaveBeenCalled();
      // Back, then gone again while the site is being asked about the page.
      document.dispatchEvent(new Event("pointerdown"));
      globalThis.dispatchEvent(new Event("beforeunload"));
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(h.reload).not.toHaveBeenCalled();
      document.dispatchEvent(new Event("pointerdown"));
      document.dispatchEvent(new Event("pointerdown"));
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("on a page the site couldn't draw, reloads into the page put right, even mid-field", async () => {
    const { mounted, host: h, shadow } = await opened();
    draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    const field = await waitFor(() => {
      const found = shadow.querySelector<HTMLElement>("input, textarea");
      if (!found) throw new Error("not drawn");
      return found;
    });
    const mark = document.createElement("meta");
    mark.name = "content-problem";
    document.head.append(mark);
    try {
      field.focus();
      expect(mounted.holdReload()).toBe(true);
      await waitFor(() => expect(h.reload).toHaveBeenCalledOnce(), { timeout: IDLE_MS * 3 });
      expect(served).toBe(1);
    } finally {
      mark.remove();
    }
  });

  test("on a page the site can't draw, says why as it starts; on others, asks nothing", async () => {
    const { mounted, shadow } = await opened();
    drawn = { ok: false, problem: `gear: "No such saw" isn't in Toolkit` };
    vi.stubGlobal("fetch", vi.fn(fetch));
    mounted.start();
    expect(checks()).toBe(0);
    const mark = document.createElement("meta");
    mark.name = PROBLEM_MARK;
    document.head.append(mark);
    try {
      mounted.start();
      await waitFor(() =>
        expect(shadow.querySelector('.status[data-status="refused"]')?.textContent).toContain(
          "No such saw",
        ),
      );
      // A page that draws after all says nothing.
      drawn = { ok: true };
      mounted.start();
      await waitFor(() => expect(checks()).toBe(2));
      // A page that answered with an error, as the site draws its problem page, is asked too.
      mark.remove();
      vi.spyOn(performance, "getEntriesByType").mockReturnValue([
        { responseStatus: 500 } as unknown as PerformanceEntry,
      ]);
      mounted.start();
      await waitFor(() => expect(checks()).toBe(3));
    } finally {
      mark.remove();
      vi.restoreAllMocks();
    }
  });

  test("keeps the page and the panel when the site can't draw it, saying why on the row", async () => {
    const { mounted, host: h, shadow } = await opened();
    drawn = { ok: false, problem: `gear: "No such saw" isn't in Toolkit` };
    expect(mounted.holdReload()).toBe(true);
    await waitFor(() =>
      expect(shadow.querySelector('.status[data-status="refused"]')?.textContent).toContain(
        "No such saw",
      ),
    );
    expect(h.reload).not.toHaveBeenCalled();
    expect(shadow.querySelector("[data-failed]")?.textContent).toContain("Details");
    // Closed and opened again before a reload, the panel still says so.
    draw(() => mounted.toggled(false));
    h.toggle(true);
    await waitFor(() => expect(shadow.querySelector('[data-status="refused"]')).toBeTruthy());
    // Put right, the next check lets the site reload.
    drawn = { ok: true };
    expect(mounted.holdReload()).toBe(true);
    await waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
  });

  test.each([
    [
      "changed shape",
      (): Response =>
        new Response(
          `<title>New</title><main data-astro-source-loc="1:1">new</main><aside data-astro-source-loc="2:1">more</aside>`,
          {
            headers: { "Content-Type": "text/html" },
          },
        ),
    ],
    ["can't be served", (): Response => new Response("down", { status: 500 })],
  ] as const)(
    "a page that %s stays as it was while a field is typed in, and loads anew once it is left",
    async (_why, second) => {
      const { mounted, host: h, shadow } = await opened();
      draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
      const fields = await waitFor(() => {
        const found = [...shadow.querySelectorAll<HTMLElement>("input, textarea")];
        if (found.length < 2) throw new Error("not drawn");
        return found;
      });
      const main = document.createElement("main");
      main.textContent = "as served";
      document.body.prepend(main);
      fields[1]?.focus();
      await waitFor(() => expect(served).toBe(1));
      // The next serving can't be put on the page in place.
      servedAs = second;
      vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
      try {
        expect(mounted.holdReload()).toBe(true);
        await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
        // Nothing is redrawn and nothing reloads: the field keeps the focus and its words.
        expect(main.textContent).toBe("as served");
        expect(h.reload).not.toHaveBeenCalled();
        expect(shadow.activeElement).toBe(fields[1]);
        fields[1]?.blur();
        await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
        await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
      } finally {
        vi.useRealTimers();
      }
    },
  );

  test("a write while the page is being redrawn waits for it, then redraws once more", async () => {
    const { mounted, host: h, shadow } = await opened();
    draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    const fields = await waitFor(() => {
      const found = [...shadow.querySelectorAll<HTMLElement>("input, textarea")];
      if (found.length < 2) throw new Error("not drawn");
      return found;
    });
    const main = document.createElement("main");
    main.textContent = "as served";
    document.body.prepend(main);
    fields[1]?.focus();
    await waitFor(() => expect(served).toBe(1));
    // The next serving takes its time.
    const slow = Promise.withResolvers<Response>();
    servedAs = () => slow.promise;
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      expect(mounted.holdReload()).toBe(true);
      await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
      expect(served).toBe(2);
      // A write lands while that serving is still out: no second redraw starts over the first.
      expect(mounted.holdReload()).toBe(true);
      await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
      expect(served).toBe(2);
      servedAs = undefined;
      slow.resolve(
        new Response(`<title>Slow</title><main data-astro-source-loc="1:1">slow</main>`, {
          headers: { "Content-Type": "text/html" },
        }),
      );
      // Once it is in, the write's own redraw follows.
      await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
      await vi.waitFor(() => expect(main.textContent).toBe("drawn 3"));
      expect(h.reload).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("waits while a field of the panel's has the focus, and reloads once it is left", async () => {
    const { mounted, host: h, shadow } = await opened();
    draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    const fields = await waitFor(() => {
      const found = [...shadow.querySelectorAll<HTMLElement>("input, textarea")];
      if (found.length < 2) throw new Error("not drawn");
      return found;
    });
    const main = document.createElement("main");
    main.textContent = "as served";
    document.body.prepend(main);
    // The page as served is kept as the field is first typed in.
    fields[1]?.focus();
    await waitFor(() => expect(served).toBe(1));
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      expect(mounted.holdReload()).toBe(true);
      await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
      expect(h.reload).not.toHaveBeenCalled();
      // The page is redrawn in place instead, the field still being typed in.
      await vi.waitFor(() => expect(main.textContent).toBe("drawn 2"));
      expect(document.title).toBe("Drawn 2");
      expect(shadow.activeElement).toBe(fields[1]);
      // A write while it waits: redrawn again at the next pause.
      expect(mounted.holdReload()).toBe(true);
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      await vi.waitFor(() => expect(main.textContent).toBe("drawn 3"));
      expect(h.reload).not.toHaveBeenCalled();
      // From field to field, still typing.
      fields[0]?.focus();
      await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
      expect(h.reload).not.toHaveBeenCalled();
      fields[0]?.blur();
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("reloads as the panel closes on a field it was waiting on", async () => {
    const { mounted, host: h, shadow } = await opened();
    draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    const field = await waitFor(() => {
      const found = shadow.querySelector<HTMLElement>("textarea");
      if (!found) throw new Error("not drawn");
      return found;
    });
    field.focus();
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      mounted.holdReload();
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      expect(h.reload).not.toHaveBeenCalled();
      draw(() => mounted.toggled(false));
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("waits again for keys typed while the site was being asked about the page", async () => {
    const { mounted, host: h } = await opened();
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      mounted.holdReload();
      press({ key: "a" });
      await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
      expect(h.reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("takes on a reload held before it started, once the field it puts back is back", async () => {
    const page = globalThis as unknown as Record<string, unknown>;
    sessionStorage.setItem("manage:open", "true");
    sessionStorage.setItem(
      FIELD_KEY,
      JSON.stringify({
        address: location.pathname,
        name: "Summary",
        nth: 0,
        index: 1,
        value: "Hi",
        start: 2,
        end: 2,
        lines: true,
        scroll: 0,
        at: Date.now(),
      }),
    );
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: location.pathname, screen: { name: "row", row: "details" } }),
    );
    page[OWED] = true;
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      const { mounted, host: h, shadow } = host();
      mounted.start();
      expect(page[OWED]).toBeUndefined();
      // The page goes again before the field is back: the field goes on to the next.
      globalThis.dispatchEvent(new Event("pagehide"));
      expect(JSON.parse(sessionStorage.getItem(FIELD_KEY) ?? "null")).toMatchObject({
        name: "Summary",
        value: "Hi",
      });
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      await vi.waitFor(() => expect(shadow.activeElement?.localName).toBe("textarea"));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(h.reload).not.toHaveBeenCalled();
      (shadow.activeElement as HTMLElement).blur();
      await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
      await vi.waitFor(() => expect(h.reload).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  test("keeps the field being typed in as the page goes, and puts it back with the keys held", async () => {
    const first = await opened();
    draw(() => first.shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    const summary = await waitFor(() => {
      const found = first.shadow.querySelector<HTMLTextAreaElement>("textarea");
      if (!found) throw new Error("not drawn");
      return found;
    });
    summary.focus();
    draw(() => {
      summary.value = "Hi";
      summary.setSelectionRange(2, 2);
    });
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(sessionStorage.getItem(FIELD_KEY) ?? "null")).toMatchObject({
      address: location.pathname,
      name: "Summary",
      value: "Hi",
      start: 2,
    });
    // The next page: the same panel back, the keys typed while it loaded held for it.
    draw(() => first.mounted.toggled(false));
    sessionStorage.setItem("manage:open", "true");
    const page = globalThis as unknown as Record<string, unknown>;
    const stop = vi.fn<() => void>();
    page[HELD_KEYS] = ["!"];
    page[STOP_HOLDING] = stop;
    const next = host();
    next.mounted.start();
    expect(sessionStorage.getItem(FIELD_KEY)).toBeNull();
    await waitFor(() => {
      const back = next.shadow.querySelector<HTMLTextAreaElement>("textarea");
      expect(back?.value).toBe("Hi!");
      expect(next.shadow.activeElement).toBe(back);
    });
    expect(stop).toHaveBeenCalledOnce();
    // And the words, the held key with them, are saved after the pause, as typing is.
    await waitFor(() => expect(saves.some((body) => body.includes('"value":"Hi!"'))).toBe(true));
  });

  test("forgets the field as a closed panel's page goes, and holds no keys for a page with none", () => {
    const { mounted, host: h } = host();
    sessionStorage.setItem(FIELD_KEY, "{}");
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem(FIELD_KEY)).toBeNull();
    const page = globalThis as unknown as Record<string, unknown>;
    const stop = vi.fn<() => void>();
    page[STOP_HOLDING] = stop;
    mounted.start();
    expect(stop).toHaveBeenCalledOnce();
    // Open on the last page, but typing in nothing: the panel opens, no keys are held for it.
    sessionStorage.setItem("manage:open", "true");
    mounted.start();
    expect(h.toggle).toHaveBeenLastCalledWith(true);
    expect(stop).toHaveBeenCalledTimes(2);
    // Opened again while open (Astro's toggle and ⌥E at once), it keeps where the focus came from.
    h.toggle(true);
  });

  test("a field already drawn gets its keys back at once, not when the hold runs out", async () => {
    const { mounted, shadow } = await opened();
    draw(() => shadow.querySelector<HTMLButtonElement>(".k-row")?.click());
    await waitFor(() =>
      expect(shadow.querySelectorAll("input, textarea").length).toBeGreaterThan(1),
    );
    sessionStorage.setItem(
      FIELD_KEY,
      JSON.stringify({
        address: location.pathname,
        name: "Summary",
        nth: 0,
        index: 1,
        value: "Hi",
        start: 2,
        end: 2,
        lines: true,
        scroll: 0,
        at: Date.now(),
      }),
    );
    const page = globalThis as unknown as Record<string, unknown>;
    const stop = vi.fn<() => void>();
    page[STOP_HOLDING] = stop;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      mounted.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(stop).toHaveBeenCalledOnce();
      expect(shadow.activeElement?.localName).toBe("textarea");
      // The words put back are saved, as typing them would be.
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() =>
        expect(saves.some((body) => body.includes('"value":"Hi"'))).toBe(true),
      );
    } finally {
      vi.useRealTimers();
      delete page[STOP_HOLDING];
    }
  });

  test("gives up on a field that never comes back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      sessionStorage.setItem("manage:open", "true");
      sessionStorage.setItem(
        FIELD_KEY,
        JSON.stringify({
          address: location.pathname,
          name: "Gone",
          nth: 0,
          index: 7,
          value: "",
          start: 0,
          end: 0,
          lines: false,
          scroll: 0,
          at: Date.now(),
        }),
      );
      const page = globalThis as unknown as Record<string, unknown>;
      const stop = vi.fn<() => void>();
      page[STOP_HOLDING] = stop;
      const { mounted, shadow } = host();
      mounted.start();
      await vi.waitFor(() => expect(shadow.querySelector(".rows")).toBeTruthy());
      expect(stop).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
