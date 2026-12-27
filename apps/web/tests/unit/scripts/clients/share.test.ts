// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The share sheet, worded by how many photos it shares, the link it makes and copies, and
// downloads, as the kind picked from the menu: one by one for a selection or a filter, and that
// kind's zip for all of a whole link.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  BASE,
  fakeWorker,
  GALLERY,
  flush,
  openPortal,
  pressCopyLink,
  q,
  toast,
} from "../../../helpers/portal";
import { downloadSelected } from "../../../../src/scripts/clients/share";
import type { Portal } from "../../../../src/scripts/clients/page";
import type { Session } from "../../../../src/scripts/clients/session";

const sheet = (): (string | null)[] => [
  q("[data-sheet-title]").textContent,
  q("[data-sheet-body]").textContent,
];

describe("the share sheet", { tags: ["sanity"] }, () => {
  test("says what it shares: one photo, some photos or the whole gallery", async () => {
    await openPortal(fakeWorker());
    q('[data-photo-share][data-photo="p4"]').click();
    expect(sheet()).toEqual([
      "Share this photo",
      "Anyone with the link can view this photo. They can't share it onward.",
    ]);
    q('.cg-pop .chip[data-f="what"][data-v="Candid"]').click();
    q("[data-share-view]").click();
    expect(sheet()).toEqual([
      "Share these 2 photos",
      "Anyone with the link can view these 2 photos. They can't share them onward.",
    ]);
    q("[data-tb-filter] [data-tb-clear]").click();
    q("[data-share-view]").click();
    expect(sheet()).toEqual([
      "Share the whole gallery",
      "Anyone with the link can view the whole gallery. They can't share it onward.",
    ]);
  });

  test("offers only the shares its link allows: single photos, collections, or none", async () => {
    await openPortal(fakeWorker({ shareOne: true, shareSets: false }));
    expect(q('[data-photo-share][data-photo="p1"]').hidden).toBe(false);
    expect(q("[data-share-view]").hidden).toBe(true);
    q('[data-photo="p1"] .pick').click();
    expect(q("[data-sel-share]").hidden).toBe(false);
    q('[data-photo="p3"] .pick').click();
    expect(q("[data-sel-share]").hidden).toBe(true);
    expect(q("[data-open-links]").hidden).toBe(false);
  });

  test("a link for collections only has no share on each photo", async () => {
    await openPortal(fakeWorker({ shareOne: false, shareSets: true }));
    expect(q('[data-photo-share][data-photo="p1"]').hidden).toBe(true);
    expect(q("[data-share-view]").hidden).toBe(false);
  });

  test("a link that may share nothing has no Share and no Links you've made", async () => {
    await openPortal(fakeWorker({ shareOne: false, shareSets: false }));
    expect(q("[data-share-view]").hidden).toBe(true);
    expect(q("[data-open-links]").hidden).toBe(true);
  });

  test("makes a link to the selection that may download, and copies it", async () => {
    const worker = fakeWorker();
    const { writeText } = await openPortal(worker);
    q('[data-photo="p1"] .pick').click();
    q('[data-photo="p3"] .pick').click();
    q("[data-sel-share]").click();
    q<HTMLInputElement>("[data-sheet-check]").checked = true;
    await pressCopyLink();
    expect(worker.shares[0]).toMatchObject({ count: 2, download: true, photos: ["p1", "p3"] });
    expect(writeText).toHaveBeenCalledWith("https://markurtz.com/s/share0");
    expect(toast()).toBe("Link copied. Anyone with it can view and download these photos.");
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 1");
  });

  test("a view-only link's shares can't download, whatever the box says", async () => {
    const worker = fakeWorker({ download: false });
    await openPortal(worker);
    q("[data-share-view]").click();
    expect(q("[data-sheet-dl]").hidden).toBe(true);
    q<HTMLInputElement>("[data-sheet-check]").checked = true;
    await pressCopyLink();
    expect(worker.shares[0]).toMatchObject({ count: null, download: false });
    expect(toast()).toBe("Link copied. Anyone with it can view these photos.");
  });

  test("Cancel makes nothing, and a link that can't be copied is shown instead", async () => {
    const worker = fakeWorker();
    const { writeText } = await openPortal(worker);
    q("[data-share-view]").click();
    q("[data-sheet]").dispatchEvent(new Event("close"));
    await flush();
    expect(worker.shares).toEqual([]);
    writeText.mockRejectedValue(new Error("denied"));
    await pressCopyLink();
    expect(toast()).toContain("https://markurtz.com/s/share0");
  });

  test("hands the clipboard a link still on its way, as Safari needs", async () => {
    const { writeText } = await openPortal(fakeWorker());
    const items: Record<string, Promise<Blob>>[] = [];
    const Item = vi.fn<(data: Record<string, Promise<Blob>>) => void>(function (
      data: Record<string, Promise<Blob>>,
    ) {
      items.push(data);
    });
    vi.stubGlobal("ClipboardItem", Item);
    const write = vi.fn<() => Promise<void>>(async () => undefined);
    Object.assign(navigator.clipboard, { write });
    q("[data-share-view]").click();
    await pressCopyLink();
    expect(write).toHaveBeenCalledOnce();
    expect(writeText).not.toHaveBeenCalled();
    const blob = await items[0]?.["text/plain"];
    expect(blob?.type).toBe("text/plain");
    expect(blob?.size).toBe("https://markurtz.com/s/share0".length);
    expect(toast()).toBe("Link copied. Anyone with it can view these photos.");
  });

  test("a link that browser refuses to take is shown instead", async () => {
    await openPortal(fakeWorker());
    vi.stubGlobal(
      "ClipboardItem",
      vi.fn<() => void>(function () {}),
    );
    const write = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("denied"));
    Object.assign(navigator.clipboard, { write });
    q("[data-share-view]").click();
    await pressCopyLink();
    expect(write).toHaveBeenCalledOnce();
    expect(toast()).toContain("https://markurtz.com/s/share0");
  });

  test("with no answer, as when offline, it says so", async () => {
    const worker = fakeWorker();
    await openPortal(worker);
    worker.drop();
    q("[data-share-view]").click();
    await pressCopyLink();
    expect(toast()).toBe("Something went wrong. Try again in a moment.");
  });

  test.each([
    [429, 3600, "That's a lot of links at once. Try again in an hour."],
    [429, undefined, "That's a lot of links at once. Try again in an hour."],
    [429, 86_400, "That's a lot of links for one day. Try again tomorrow."],
    [429, 60, "That's a lot at once. Try again in a minute."],
    [500, undefined, "Something went wrong. Try again in a moment."],
  ])("a %i with Retry-After %s says what to do", async (status, after, text) => {
    const worker = fakeWorker();
    await openPortal(worker);
    worker.fail(status, after);
    q("[data-share-view]").click();
    await pressCopyLink();
    expect(toast()).toBe(text);
  });
});

/** The download menu's choices that show, by the download each is. */
const offered = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-dl-menu] a[data-dl]:not([hidden])")].map(
    (a) => a.dataset["dl"] as string,
  );

/** The lines under the menu's choices that show. */
const lines = (): string[] =>
  [...document.querySelectorAll("[data-dl-menu] a[data-dl]:not([hidden]) small:not([hidden])")].map(
    (x) => x.textContent ?? "",
  );

/** Picks a download from the open menu. */
const pick = (d: string): void => {
  q(`[data-dl-menu] a[data-dl="${d}"]`).dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
};

describe("downloads", { tags: ["sanity"] }, () => {
  // Each photo's download starts on a timer: every test lets them run before it ends, so none
  // fires after the page is gone. jsdom has no popovers yet; every browser the portal supports does.
  beforeEach(() => {
    HTMLElement.prototype.showPopover = () => undefined;
    HTMLElement.prototype.hidePopover = () => undefined;
  });
  afterEach(() => {
    vi.useRealTimers();
    // @ts-expect-error -- put back as jsdom has it, with none
    delete HTMLElement.prototype.showPopover;
    // @ts-expect-error -- as above
    delete HTMLElement.prototype.hidePopover;
  });

  test("a film selected downloads as it is, and a photo the gallery no longer has is left out", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${new URL(this.href, "https://x").pathname} ${this.download}`);
    });
    const toasts: string[] = [];
    const p = {
      toast: (m: string) => toasts.push(m),
      t: (key: string) => key,
    } as unknown as Portal;
    const film = {
      ...GALLERY.photos[0],
      id: "f1",
      file: "clip.mov",
      film: { copies: [1080], duration: "0:09" },
    };
    const s = { base: BASE, gallery: { ...GALLERY, photos: [film] } } as unknown as Session;
    downloadSelected(p, s, document.createElement("button"), ["f1", "gone"]);
    vi.runAllTimers();
    expect(toasts).toEqual(["startDownload"]);
    expect(clicked).toEqual([`${BASE}photo/f1/original clip.mov`]);
  });

  test("a whole gallery with no zip goes photo by photo, and a dead link stays on the page", async () => {
    const worker = fakeWorker({ zip: false });
    const { assign } = await openPortal(worker);
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    q("[data-download-view]").click();
    pick("share");
    await flush();
    expect(toast()).toBe("Starting 4 downloads. Your browser may ask once to allow them.");
    // The four start a little apart; the test waits for the last, so none starts after it ends.
    await vi.waitFor(() => expect(click).toHaveBeenCalledTimes(4), { timeout: 3000 });
    worker.fail(403);
    q("[data-download-view]").click();
    pick("screen");
    await flush();
    expect(toast()).toBe("This link isn't answering any more. Reload the page to open it again.");
    expect(assign).not.toHaveBeenCalled();
  });

  test("Download all asks Share or Screen, never Print, and takes that zip", async () => {
    const photos = GALLERY.photos.map((p) => ({ ...p, print: { file: `${p.id}.tif`, bytes: 9 } }));
    const { assign } = await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    q("[data-download-view]").click();
    expect(offered()).toEqual(["share", "screen"]);
    expect(q("[data-dl-note]").hidden).toBe(true);
    pick("share");
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(`${BASE}zip/share`));
    q("[data-download-view]").click();
    pick("screen");
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(`${BASE}zip/screen`));
  });

  test("a selection asks Share, Screen, or Print when every photo has one, and gets that file", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p4" ? p : { ...p, print: { file: `${p.id}.tif`, bytes: 9 } },
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${new URL(this.href, "https://x").pathname} ${this.download}`);
    });
    q('[data-photo="p2"] .pick').click();
    q('[data-photo="p3"] .pick').click();
    q("[data-sel-download]").click();
    expect(offered()).toEqual(["share", "screen", "print"]);
    expect(q("[data-dl-note]").hidden).toBe(true);
    pick("print");
    vi.runAllTimers();
    expect(clicked).toEqual([`${BASE}photo/p2/print p2.tif`, `${BASE}photo/p3/print p3.tif`]);
    // One without a print file: Print is left out, and a line says how many have one.
    q('[data-photo="p4"] .pick').click();
    q("[data-sel-download]").click();
    expect(offered()).toEqual(["share", "screen"]);
    expect(q("[data-dl-note]").hidden).toBe(false);
    expect(q("[data-dl-note]").textContent).toBe("2 of these 3 photos have a print file.");
    pick("share");
    vi.runAllTimers();
    expect(clicked.slice(2)).toEqual([
      `${BASE}photo/p2/share p2-2048.jpg`,
      `${BASE}photo/p3/share p3-2048.jpg`,
      `${BASE}photo/p4/share p4-2048.jpg`,
    ]);
    vi.useRealTimers();
  });

  test("a selection of films alone has nothing to choose, so it downloads them at once", async () => {
    const photos = GALLERY.photos.map((p) =>
      p.id === "p2"
        ? { ...p, file: "clip.mov", film: { copies: [1080 as const], duration: "0:09" } }
        : p,
    );
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${new URL(this.href, "https://x").pathname} ${this.download}`);
    });
    const show = vi.spyOn(HTMLElement.prototype, "showPopover");
    q('[data-photo="p2"] .pick').click();
    q("[data-sel-download]").click();
    vi.runAllTimers();
    expect(show).not.toHaveBeenCalled();
    expect(clicked).toEqual([`${BASE}photo/p2/original clip.mov`]);
    vi.useRealTimers();
  });

  test("a set's lines say HDR when any photo in it is HDR", async () => {
    const photos = GALLERY.photos.map((p) => (p.id === "p3" ? { ...p, hdr: true as const } : p));
    await openPortal(fakeWorker({ gallery: { ...GALLERY, photos } }));
    q('[data-photo="p2"] .pick').click();
    q("[data-sel-download]").click();
    expect(lines()).toEqual([
      "A smaller JPEG for messages and social media.",
      "The full-size JPEG, for screens and print shops.",
    ]);
    q('[data-photo="p3"] .pick').click();
    q("[data-sel-download]").click();
    expect(lines()).toEqual([
      "A smaller JPEG for messages and social media. HDR on phones that show it.",
      "The full-size JPEG, for screens and print shops. HDR on screens that show it.",
    ]);
    q("[data-download-view]").click();
    expect(lines()[0]).toMatch(/HDR on phones/);
  });

  test("a filter goes one by one, as the download picked", async () => {
    await openPortal(fakeWorker());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${new URL(this.href, "https://x").pathname} ${this.download}`);
    });
    const search = q<HTMLInputElement>("#cg-q");
    search.value = "garden";
    search.dispatchEvent(new Event("input"));
    q("[data-download-view]").click();
    pick("screen");
    expect(toast()).toBe("Starting 2 downloads. Your browser may ask once to allow them.");
    vi.runAllTimers();
    expect(clicked).toEqual([`${BASE}photo/p3/screen p3.jpg`, `${BASE}photo/p4/screen p4.jpg`]);
    vi.useRealTimers();
  });
});
