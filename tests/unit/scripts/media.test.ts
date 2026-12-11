// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Videos, copy buttons, printing and film previews (site-source N-024): YouTube loads only on play,
// from the no-cookie domain, and a film preview loads on first hover and never on touch.
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { initMedia } from "../../../src/scripts/media";

const writeText = vi.fn<(text: string) => Promise<void>>();
const printPage = vi.fn<() => void>();
let reduce = false;
let lead: HTMLElement;
let card: HTMLElement;
let printButton: HTMLElement;
const play = vi.spyOn(HTMLMediaElement.prototype, "play");
const pause = vi.spyOn(HTMLMediaElement.prototype, "pause");
const press = (el: Element | null | undefined): void => {
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};
const point = (type: string, pointerType = "mouse"): void => {
  const e = new MouseEvent(type);
  Object.defineProperty(e, "pointerType", { value: pointerType });
  card.dispatchEvent(e);
};
const video = (): HTMLVideoElement => lead.querySelector("video") as HTMLVideoElement;

beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  vi.stubGlobal("print", printPage);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce") }));
  document.body.innerHTML = `<article class="gc"><div data-hoverplay><video muted data-src="/media/f-preview.mp4"></video></div></article>
<button type="button" data-print>Save as PDF</button>`;
  card = document.querySelector(".gc") as HTMLElement;
  lead = document.querySelector("[data-hoverplay]") as HTMLElement;
  printButton = document.querySelector("[data-print]") as HTMLElement;
  initMedia();
});

beforeEach(() => {
  reduce = false;
  play.mockReset().mockResolvedValue(undefined);
  pause.mockReset().mockReturnValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  video().removeAttribute("src");
  document.body.replaceChildren(card, printButton);
});

describe("media", { tags: ["sanity"] }, () => {
  test("a video button becomes the no-cookie YouTube player only when pressed", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<a href="https://www.youtube.com/watch?v=a%20b" data-yt="a b" data-title="Talk &quot;one&quot;">Play</a>',
    );
    expect(document.querySelector("iframe")).toBeNull();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.querySelector("[data-yt]")?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    const frame = document.querySelector(".player iframe");
    expect(document.activeElement).toBe(frame);
    expect(frame?.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/a%20b?autoplay=1",
    );
    expect(frame?.getAttribute("title")).toBe('Talk "one"');
    expect(document.querySelector("[data-yt]")).toBeNull();
  });

  test("a video link clicked with Cmd, Ctrl, Shift or Alt opens YouTube as the browser would", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<a href="https://www.youtube.com/watch?v=a" data-yt="a" data-title="Talk">Play</a>',
    );
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    document.querySelector("[data-yt]")?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(document.querySelector("iframe")).toBeNull();
  });

  test("a copy button copies its text and says so", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<button type="button" data-copy="<iframe>">Embed</button>',
    );
    const button = document.querySelector("[data-copy]") as HTMLElement;
    press(button);
    await vi.waitFor(() => expect(button.textContent).toBe("Copied"));
    expect(writeText).toHaveBeenCalledWith("<iframe>");
  });

  test("Save as PDF opens the print dialog", () => {
    press(printButton);
    expect(printPage).toHaveBeenCalledTimes(1);
  });

  test("a film preview loads on first hover, plays while pointed at and pauses after", () => {
    point("pointerenter");
    expect(video().getAttribute("src")).toBe("/media/f-preview.mp4");
    expect(lead.classList.contains("is-playing")).toBe(true);
    expect(play).toHaveBeenCalledTimes(1);
    point("pointerleave");
    expect(lead.classList.contains("is-playing")).toBe(false);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  test("a film preview stays still on touch and for reduced motion", () => {
    point("pointerenter", "touch");
    reduce = true;
    point("pointerenter");
    expect(video().hasAttribute("src")).toBe(false);
    expect(play).not.toHaveBeenCalled();
  });
});

describe("film previews outside a card", { tags: ["sanity"] }, () => {
  test("a lead with no card listens itself, a lead with no video is skipped, and a refused play is quiet", async () => {
    document.body.innerHTML = `<div data-hoverplay id="alone"><video muted src="/media/x.mp4"></video></div><div data-hoverplay></div>`;
    initMedia();
    const alone = document.getElementById("alone") as HTMLElement;
    play.mockReset().mockRejectedValue(new Error("not allowed"));
    alone.dispatchEvent(new MouseEvent("pointerenter"));
    expect(alone.classList.contains("is-playing")).toBe(true);
    expect(alone.querySelector("video")?.getAttribute("src")).toBe("/media/x.mp4");
    await expect(play.mock.results[0]?.value).rejects.toThrow("not allowed");
  });
});
