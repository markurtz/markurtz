// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The scripts' small DOM helpers, and copying: the Clipboard API, a
// failed copy said as such, and a button's label put back.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  $,
  $$,
  closest,
  copyText,
  esc,
  everyPage,
  hashTarget,
  reducedMotion,
  moveFor,
} from "../../../src/scripts/dom";

const clipboard = (writeText: (text: string) => Promise<void>): void => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("$, $$ and closest", { tags: ["sanity"] }, () => {
  test("find in the page or under a root, and from an event's target", () => {
    document.body.innerHTML = `<ul><li class="a"><b>x</b></li><li class="a"></li></ul>`;
    const ul = $("ul") as HTMLElement;
    expect($$(".a", ul)).toHaveLength(2);
    expect($(".none")).toBeNull();
    const b = $("b") as HTMLElement;
    let found: Element | null = null;
    b.addEventListener("click", (e) => (found = closest(e, "li")));
    b.click();
    expect(found).toBe($(".a"));
    const e = new Event("x");
    expect(closest(e, "li")).toBeNull();
  });
});

describe("everyPage", { tags: ["sanity"] }, () => {
  test("sets the page up now, and again for each page a tab band brings in", () => {
    const init = vi.fn<() => void>();
    everyPage(init);
    expect(init).toHaveBeenCalledOnce();
    document.dispatchEvent(new Event("astro:after-swap"));
    expect(init).toHaveBeenCalledTimes(2);
  });
});

describe("hashTarget", { tags: ["sanity"] }, () => {
  test.each([
    ["", null],
    ["#caf%C3%A9", "café"],
    ["#nothing-here", null],
    ["#%", null],
    ["#%E0%A4%A", null],
  ])("the address's %j names %j", (hash, id) => {
    document.body.innerHTML = `<p id="café"></p>`;
    history.replaceState(null, "", `/${hash}`);
    expect(hashTarget()?.id ?? null).toBe(id);
  });
});

describe("esc", { tags: ["sanity"] }, () => {
  test("escapes the four markup characters", () => {
    expect(esc(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("reducedMotion", { tags: ["sanity"] }, () => {
  test.each([true, false])("reads the media query: %s", (matches) => {
    vi.stubGlobal("matchMedia", () => ({ matches }));
    expect(reducedMotion()).toBe(matches);
  });
});

describe("copyText", { tags: ["sanity"] }, () => {
  test("copies, says Copied in the button's label, then puts it back", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn<(text: string) => Promise<undefined>>(async () => undefined);
    clipboard(writeText);
    document.body.innerHTML = `<button><svg></svg><span data-say>Copy link</span></button>`;
    const button = $("button") as HTMLElement;
    expect(await copyText(button, "https://x.test/")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("https://x.test/");
    expect($("[data-say]")?.textContent).toBe("Copied");
    expect($("svg")).not.toBeNull();
    expect(button.classList.contains("is-said")).toBe(true);
    vi.advanceTimersByTime(1500);
    expect($("[data-say]")?.textContent).toBe("Copy link");
    expect(button.classList.contains("is-said")).toBe(false);
  });

  test("a button named by its aria-label has the result said in one polite live region", async () => {
    vi.useFakeTimers();
    clipboard(async () => undefined);
    document.body.innerHTML = `<button aria-label="Copy the link to this photo"><span data-say>Link</span></button>`;
    const button = $("button") as HTMLElement;
    await copyText(button, "x");
    const live = $("[data-copy-live]") as HTMLElement;
    expect([live.getAttribute("aria-live"), live.textContent]).toEqual(["polite", "Copied"]);
    await copyText(button, "x");
    expect(document.querySelectorAll("[data-copy-live]")).toHaveLength(1);
    vi.advanceTimersByTime(1500);
    expect(live.textContent).toBe("");
    clipboard(async () => {
      throw new Error("refused");
    });
    await copyText(button, "x");
    expect(live.textContent).not.toBe("");
    expect(live.textContent).not.toBe("Copied");
  });

  test("a second click before the label returns restarts its timer and still puts the label back", async () => {
    vi.useFakeTimers();
    clipboard(async () => undefined);
    document.body.innerHTML = `<button><span data-say>Embed</span></button>`;
    const button = $("button") as HTMLElement;
    await copyText(button, "x");
    vi.advanceTimersByTime(100);
    await copyText(button, "x");
    vi.advanceTimersByTime(1450);
    expect($("[data-say]")?.textContent).toBe("Copied");
    expect(button.classList.contains("is-said")).toBe(true);
    vi.advanceTimersByTime(50);
    expect($("[data-say]")?.textContent).toBe("Embed");
    expect(button.classList.contains("is-said")).toBe(false);
  });

  test("a failed copy says so, on a button with no label", async () => {
    clipboard(async () => {
      throw new Error("denied");
    });
    document.body.innerHTML = `<button>Copy</button>`;
    expect(await copyText($("button"), "x")).toBe(false);
    expect($("button")?.textContent).toBe("Copy failed");
  });

  test("with no button, only the result comes back", async () => {
    clipboard(async () => undefined);
    expect(await copyText(null, "x")).toBe(true);
  });
});

describe("moveFor", { tags: ["sanity"] }, () => {
  test("the arrow keys wrap, Home and End go to the ends, other keys do nothing", () => {
    expect(moveFor("ArrowDown", 2, 3)).toBe(0);
    expect(moveFor("ArrowUp", 0, 3)).toBe(2);
    expect(moveFor("Home", 2, 3)).toBe(0);
    expect(moveFor("End", 0, 3)).toBe(2);
    expect(moveFor("x", 0, 3)).toBeUndefined();
  });
});
