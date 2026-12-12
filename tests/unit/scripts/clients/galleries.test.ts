// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// "Your photos": the galleries saved on this browser, opened from their cards and forgotten one
// by one.
import { describe, expect, test } from "vitest";
import { loadSaved, save } from "../../../../src/scripts/clients/store";
import {
  BASE,
  fakeWorker,
  flush,
  openPortal,
  q,
  savedGallery,
  toast,
} from "../../../helpers/portal";

const cover = (name: string) => q<HTMLImageElement>(`[data-gallery="${name}"] img`);
const view = (name: string): boolean => !q(`[data-view='${name}']`).hidden;

describe("galleries saved here", { tags: ["sanity"] }, () => {
  test("several are listed, a card opens its own, and each can be forgotten", async () => {
    save({ ...savedGallery("alex-sam"), token: "tok-a", place: "Lakeside", last: "2026-06-28" });
    save({ ...savedGallery("other"), count: 1 });
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    expect(view("list")).toBe(true);
    const cards = [...document.querySelectorAll<HTMLElement>("[data-gals] [data-gallery]")];
    expect(cards.map((c) => c.querySelector(".shot-count")?.textContent)).toEqual([
      "1 photo",
      "4 photos · last added Jun 28, 2026",
    ]);
    expect(cards[1]?.querySelector(".gc-eye")?.textContent).toBe("Lakeside · Jun 14, 2026");
    q('[data-gallery="alex-sam"] .gc-title a').click();
    await flush();
    expect(view("gallery")).toBe(true);
    expect(worker.fetch.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer tok-a" });

    q("[data-to-list]").click();
    q('[data-gallery="other"] [data-forget]').click();
    expect(toast()).toBe("Forgotten on this browser. The link itself still works.");
    expect(loadSaved().map((x) => x.gallery)).toEqual(["alex-sam"]);
    expect(view("list")).toBe(true);
    q('[data-gallery="alex-sam"] [data-forget]').click();
    expect(view("none")).toBe(true);
  });

  test("a cover whose cookie is gone asks for it again, once", async () => {
    save({ ...savedGallery("alex-sam"), token: "tok-a" });
    save(savedGallery("other"));
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    const first = cover("alex-sam");
    first.src = "/gone";
    first.dispatchEvent(new Event("error"));
    await flush();
    expect(first.src).toContain(`${BASE}photo/p1/web`);
    first.dispatchEvent(new Event("error"));
    await flush();
    expect(worker.seen).toHaveLength(1);
    // Offline, or with a dead link, the card simply has no picture.
    worker.drop();
    cover("other").dispatchEvent(new Event("error"));
    await flush();
    expect(view("list")).toBe(true);
  });

  test("a dead link's cover stays empty, and its card stays to be forgotten", async () => {
    save(savedGallery("alex-sam"));
    save(savedGallery("other"));
    await openPortal(fakeWorker({ refuse: true }), { hash: "" });
    const img = q<HTMLImageElement>('[data-gallery="other"] img');
    const { src } = img;
    img.dispatchEvent(new Event("error"));
    await flush();
    expect(img.src).toBe(src);
    expect(view("list")).toBe(true);
  });

  test("a first visit can reach its one gallery's Forget", async () => {
    await openPortal(fakeWorker());
    q("[data-to-list]").click();
    expect(view("list")).toBe(true);
    expect(document.querySelectorAll("[data-forget]")).toHaveLength(1);
  });

  test("with nothing saved, the way up keeps the gallery open", async () => {
    await openPortal(fakeWorker());
    localStorage.clear();
    q("[data-to-list]").click();
    expect(view("gallery")).toBe(true);
  });
});
