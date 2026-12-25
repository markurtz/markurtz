// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Opening the portal: from a link, from what this browser remembers, from a share link, and the
// ways a link can fail.
import { describe, expect, test, vi } from "vitest";
import { initClients } from "../../../../src/scripts/clients";
import { loadSaved, save } from "../../../../src/scripts/clients/store";
import {
  GALLERY,
  fakeWorker,
  flush,
  openPortal,
  q,
  savedGallery,
  toast,
} from "../../../helpers/portal";

const nothing = (): void => undefined;
const view = (name: string): boolean => !q(`[data-view='${name}']`).hidden;

describe("a client link", { tags: ["smoke"] }, () => {
  test("opens its gallery, leaves the address bar, and is saved on this browser", async () => {
    const worker = fakeWorker();
    await openPortal(worker);
    expect(worker.seen[0]).toBe("POST /clients/api/session");
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/studio/clients/");
    expect(view("gallery")).toBe(true);
    expect(loadSaved()).toMatchObject([{ gallery: "alex-sam", token: "client.token", count: 4 }]);
  });
});

describe("opening the portal", { tags: ["regression"] }, () => {
  test("a page without the portal is left alone", () => {
    expect(() => initClients()).not.toThrow();
  });

  test("with nothing saved, it says to open the link I sent", async () => {
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    expect(view("none")).toBe(true);
    expect(worker.seen).toEqual([]);
    dispatchEvent(new Event("scroll"));
  });

  test("with one gallery saved, it opens straight away, with no note about saving it", async () => {
    save({ ...savedGallery("alex-sam"), token: "tok-a" });
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    expect(worker.fetch.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer tok-a" });
    expect(view("gallery")).toBe(true);
    expect(toast()).toBeUndefined();
  });

  test("with several saved, it goes to Studio, which lists them, and its way back leads there", async () => {
    save({ ...savedGallery("alex-sam"), token: "tok-a" });
    save(savedGallery("other"));
    const worker = fakeWorker();
    const { replace } = await openPortal(worker, { hash: "" });
    expect(replace).toHaveBeenCalledWith(q("[data-portal]").dataset["studio"]);
    expect(worker.seen).toEqual([]);
    expect(q<HTMLAnchorElement>("a.ph-up").getAttribute("href")).toBe(
      q("[data-portal]").dataset["studio"],
    );
  });

  test("a refused link goes to the link-expired page and is forgotten here", async () => {
    save({ ...savedGallery("alex-sam"), token: "client.token" });
    const { replace } = await openPortal(fakeWorker({ refuse: true }));
    expect(replace).toHaveBeenCalledWith("/link-expired/");
    expect(loadSaved()).toEqual([]);
  });

  test("a new link in the address opens it; a failed request offers to try again", async () => {
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    dispatchEvent(new Event("hashchange"));
    expect(worker.seen).toEqual([]);
    const answer = worker.fetch.getMockImplementation();
    worker.fail(500);
    location.hash = "#fresh.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(view("retry")).toBe(true);
    // The token is still there, so loading the page again works too.
    expect(history.replaceState).not.toHaveBeenCalled();
    if (answer) worker.fetch.mockImplementation(answer);
    q("[data-retry]").click();
    await flush();
    expect(view("gallery")).toBe(true);
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/studio/clients/");
  });

  test("a second link pasted while the first loads is the one shown, whichever answers last", async () => {
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    const answer = worker.fetch.getMockImplementation() as NonNullable<
      ReturnType<typeof worker.fetch.getMockImplementation>
    >;
    // The first link's answer is held back until the second's has come.
    let release = nothing;
    const held = new Promise<void>((done) => (release = done));
    const slow = { ...GALLERY, id: "slow", title: "The slow one" };
    worker.fetch.mockImplementationOnce(async (url, init) => {
      await held;
      const res = await answer(url, init);
      const body = (await res.json()) as { gallery: unknown };
      return Response.json({ ...body, gallery: slow });
    });
    location.hash = "#first.token";
    dispatchEvent(new Event("hashchange"));
    location.hash = "#second.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(view("gallery")).toBe(true);
    expect(q("[data-title]").textContent).toBe("Alex and Sam");
    release();
    await flush();
    expect(q("[data-title]").textContent).toBe("Alex and Sam");
    expect(loadSaved().map((s) => s.gallery)).toEqual(["alex-sam"]);
  });

  test("a first link that fails after a second has opened leaves the second showing", async () => {
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    let fail = nothing;
    const held = new Promise<Response>((_, refuse) => (fail = () => refuse(new Error("offline"))));
    worker.fetch.mockImplementationOnce(() => held);
    location.hash = "#first.token";
    dispatchEvent(new Event("hashchange"));
    location.hash = "#second.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    fail();
    await flush();
    expect(view("gallery")).toBe(true);
  });

  test("two failed openings leave one Retry, which opens the last link once", async () => {
    const worker = fakeWorker();
    await openPortal(worker, { hash: "" });
    const answer = worker.fetch.getMockImplementation();
    worker.fail(500);
    for (const token of ["#first.token", "#second.token"]) {
      location.hash = token;
      dispatchEvent(new Event("hashchange"));
      // oxlint-disable-next-line no-await-in-loop -- one opening after the other
      await flush();
      expect(view("retry")).toBe(true);
    }
    if (answer) worker.fetch.mockImplementation(answer);
    worker.seen.length = 0;
    q("[data-retry]").click();
    await flush();
    expect(view("gallery")).toBe(true);
    expect(worker.seen.filter((line) => line.includes("/clients/api/session"))).toHaveLength(1);
  });

  test("a place on the page, such as the skip link's, is no link", async () => {
    const worker = fakeWorker();
    const { replace } = await openPortal(worker);
    location.hash = "#main";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(view("gallery")).toBe(true);
    expect(worker.seen.filter((x) => x.includes("session"))).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
  });

  test("another gallery closes a share sheet left open on the last one", async () => {
    await openPortal(fakeWorker());
    const sheet = q<HTMLDialogElement>("[data-sheet]");
    const close = vi.fn<() => void>(() => sheet.removeAttribute("open"));
    sheet.close = close;
    sheet.setAttribute("open", "");
    location.hash = "#fresh.token";
    dispatchEvent(new Event("hashchange"));
    await flush();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("a share link", { tags: ["sanity"] }, () => {
  test("says whose photos they are, has no way to share, and saves nothing", async () => {
    const worker = fakeWorker({ kind: "share", download: false });
    await openPortal(worker, { share: true, hash: "" });
    expect(worker.fetch.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: "Bearer share.token",
    });
    expect(q("[data-trail]").textContent).toBe(
      "Shared from Alex and Sam's gallery · Only people with this link can see it",
    );
    expect(q("[data-share-view]")).toBeNull();
    expect(q("[data-sheet]")).toBeNull();
    expect(document.querySelectorAll("[data-photo-share]:not([hidden])")).toHaveLength(0);
    expect(document.querySelectorAll(".pick:not([hidden])")).toHaveLength(0);
    // No ticks to show, so no Select.
    expect(q("[data-select]").hidden).toBe(true);
    expect(worker.seen).toEqual(["POST /clients/api/session"]);
    expect(loadSaved()).toEqual([]);
  });

  test("a refused one goes to the link-expired page, and a new address there is ignored", async () => {
    const worker = fakeWorker({ refuse: true });
    const { replace } = await openPortal(worker, { share: true, hash: "" });
    expect(replace).toHaveBeenCalledWith("/link-expired/");
    location.hash = "#x";
    dispatchEvent(new Event("hashchange"));
    expect(worker.seen).toHaveLength(1);
  });
});
