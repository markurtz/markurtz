// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Download button's script: Escape closes the list and puts the focus back on the button, a
// click elsewhere closes it, and Download all starts each file's download in turn and says so.
import { afterEach, describe, expect, test, vi } from "vitest";
import { mountSample } from "../../helpers/components";
import { fill } from "../../../src/lib/cards";
import {
  DOWNLOAD_GAP_MS,
  downloadAll,
  initDownloads,
  LIVE_MS,
} from "../../../src/scripts/download";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The sample Download button in the document, wired. */
const wired = async (): Promise<HTMLDetailsElement> => {
  const body = await mountSample("DownloadButton.astro");
  document.body.replaceChildren(...body.childNodes);
  initDownloads();
  return document.querySelector("details[data-download]") as HTMLDetailsElement;
};

describe("the Download button", { tags: ["sanity"] }, () => {
  test("Escape closes it with the focus back on the button; a click elsewhere closes it", async () => {
    const box = await wired();
    const summary = box.querySelector("summary") as HTMLElement;
    box.open = true;
    box
      .querySelector("a")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(box.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    // Escape on a closed list is left to the page.
    const late = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    box.dispatchEvent(late);
    expect(late.defaultPrevented).toBe(false);
    box.open = true;
    box
      .querySelector("a")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(box.open).toBe(true);
    box.querySelector("b")?.click();
    expect(box.open).toBe(true);
    document.body.click();
    expect(box.open).toBe(false);
  });

  test("a page brought in ends the last page's watch for clicks elsewhere", async () => {
    const heard = vi.spyOn(document, "addEventListener");
    await wired();
    const first = (heard.mock.calls.at(-1)?.[2] as AddEventListenerOptions | undefined)?.signal;
    expect(first?.aborted).toBe(false);
    const box = await wired();
    expect(first?.aborted).toBe(true);
    heard.mockRestore();
    box.open = true;
    document.body.click();
    expect(box.open).toBe(false);
  });

  test("Download all with one file left says one file", async () => {
    const box = await wired();
    box.querySelectorAll("a[data-dl-file]")[1]?.closest("li")?.remove();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    box.open = true;
    (box.querySelector("[data-dl-all]") as HTMLButtonElement).click();
    expect(document.querySelector("[data-dl-live]")?.textContent).toBe("Downloading 1 file");
  });

  test("Download all shows once wired, closes the list, says how many and downloads each", async () => {
    const box = await wired();
    const all = box.querySelector("[data-dl-all]") as HTMLButtonElement;
    expect(all.hidden).toBe(false);
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${this.download}|${this.isConnected}`);
    });
    vi.useFakeTimers();
    box.open = true;
    all.focus();
    all.click();
    expect(box.open).toBe(false);
    // What is read out is outside the closed menu, and the focus is on the menu's own button.
    const live = document.querySelector("[data-dl-live]") as HTMLElement;
    expect(box.contains(live)).toBe(false);
    expect(live.textContent).toBe(fill("lab.downloading", { n: 2 }));
    expect(document.activeElement).toBe(box.querySelector("summary"));
    expect(clicked).toEqual(["plans.pdf|true"]);
    // A second press while they start starts nothing more.
    box.open = true;
    all.click();
    expect(clicked).toEqual(["plans.pdf|true"]);
    await vi.advanceTimersByTimeAsync(DOWNLOAD_GAP_MS);
    expect(clicked).toEqual(["plans.pdf|true", "top.step|true"]);
    // Once all have started, it works again.
    expect(all.disabled).toBe(false);
    // The line empties, so the next press is read out again.
    await vi.advanceTimersByTimeAsync(LIVE_MS);
    expect(live.textContent).toBe("");
    all.click();
    expect(live.textContent).toBe(fill("lab.downloading", { n: 2 }));
    // Each stand-in link is gone again.
    expect(document.querySelectorAll("body > a[hidden]")).toHaveLength(0);
  });

  test("downloadAll waits between files, and a page with no button wires nothing", async () => {
    const wait = vi.fn<(ms: number) => Promise<void>>(async () => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const a = Object.assign(document.createElement("a"), {
      href: "https://m.test/a",
      download: "a",
    });
    await downloadAll([a, a, a], wait);
    expect(wait).toHaveBeenCalledTimes(2);
    document.body.replaceChildren();
    expect(() => initDownloads()).not.toThrow();
  });
});
