// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client portal for the portal scripts' tests: a small gallery, a stand-in for the client
// Worker that keeps its shares in memory, and the page opened on a link against it.
import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { onTestFinished, vi } from "vitest";
import ClientPortal from "../../src/components/ClientPortal.astro";
import type { MadeLink } from "../../src/scripts/clients/links";
import type { Session } from "../../src/scripts/clients/session";
import type { Saved } from "../../src/scripts/clients/store";
import { mount } from "./render";

const photo = (id: string, part: string, extra: Partial<Photo> = {}): Photo => ({
  id,
  taken: `2026-06-14T${part === "a" ? "14" : "16"}:0${id.slice(1)}:00`,
  w: 3000,
  h: 2000,
  part,
  delivery: "1",
  file: `${id}.jpg`,
  ...extra,
});

/** Four photos in two parts and two deliveries, with one part still empty. */
export const GALLERY: Gallery = {
  id: "alex-sam",
  title: "Alex and Sam",
  place: "Lakeside",
  date: "2026-06-14",
  cover: "p1",
  parts: [
    { id: "a", title: "Getting ready" },
    { id: "b", title: "Ceremony" },
    { id: "c", title: "Reception" },
  ],
  deliveries: [
    { id: "1", date: "2026-06-20" },
    { id: "2", date: "2026-06-28" },
  ],
  photos: [
    photo("p1", "a", { who: ["Alex"], what: ["Candid"], scene: ["Getting ready"] }),
    photo("p2", "a", { who: ["Sam"], what: ["Detail"], scene: ["Getting ready|Rings"] }),
    photo("p3", "b", {
      who: ["Alex", "Sam"],
      what: ["Candid"],
      scene: ["Ceremony|Vows"],
      where: "Garden",
    }),
    photo("p4", "b", {
      who: ["Family|Alex's parents"],
      what: ["Group"],
      scene: ["Ceremony"],
      where: "Garden",
      delivery: "2",
    }),
  ],
};

const LINK = "L".repeat(16);
/** Where the stand-in's link keeps its photos and shares. */
export const BASE = `/clients/api/t/${LINK}/`;

/** A gallery saved on this browser. */
export const savedGallery = (gallery: string, token = `t-${gallery}`): Saved => ({
  token,
  link: LINK,
  gallery,
  title: gallery,
  date: "2026-06-14",
  count: 4,
  cover: "p1",
});

/** The stand-in Worker: one link, its shares, and the requests it saw. */
export const fakeWorker = ({
  download = true,
  kind = "client",
  gallery = GALLERY,
  refuse = false,
  zip = true,
  lag = false,
  countries,
  shareOne,
  shareSets,
}: {
  download?: boolean;
  kind?: "client" | "share";
  gallery?: Gallery;
  refuse?: boolean;
  /** Whether the gallery has its ready-made zips. */
  zip?: boolean;
  /** Whether its list of shares lags behind, as KV's listings do, until catchUp(). */
  lag?: boolean;
  /** The country outlines the site answers the map with; left out, it answers 404. */
  countries?: unknown;
  /** What the link may share; left out, as a Worker that doesn't say: both. */
  shareOne?: boolean;
  shareSets?: boolean;
} = {}) => {
  const session: Session = {
    link: {
      id: LINK,
      kind,
      download,
      whole: true,
      ...(shareOne === undefined ? {} : { shareOne }),
      ...(shareSets === undefined ? {} : { shareSets }),
    },
    gallery,
    base: BASE,
  };
  const shares: MadeLink[] = [];
  /** What the list shows: every share, or with lag the ones at the last catchUp(). */
  let listed: MadeLink[] | undefined = lag ? [] : undefined;
  const seen: string[] = [];
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url, init = {}) => {
      const method = init.method ?? "GET";
      seen.push(`${method} ${url}`);
      if (refuse) return Response.json({ error: "This link no longer works." }, { status: 403 });
      if (url.endsWith("/countries.json") && countries !== undefined)
        return Response.json(countries);
      if (url === "/clients/api/session") return Response.json(session);
      if ((url === `${BASE}zip/share` || url === `${BASE}zip/screen`) && zip)
        return new Response(null);
      if (url === `${BASE}shares` && method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          photos: string[] | null;
          download: boolean;
        };
        const made: MadeLink = {
          id: `S${shares.length}`.padEnd(16, "x"),
          url: `/s/share${shares.length}`,
          count: body.photos?.length ?? null,
          download: body.download,
          made: "2026-06-30T00:00:00Z",
          photos: body.photos ?? ["p1", "p2", "p3", "p4"],
        };
        shares.unshift(made);
        return Response.json(made, { status: 201 });
      }
      if (url === `${BASE}shares`) return Response.json({ shares: listed ?? shares });
      if (url.startsWith(`${BASE}shares/`) && method === "DELETE") {
        shares.splice(
          shares.findIndex((s) => url.endsWith(s.id)),
          1,
        );
        return new Response(null, { status: 204 });
      }
      return new Response("not found", { status: 404 });
    },
  );
  /** Answers every request from now on with this status, and Retry-After when given. */
  const fail = (status: number, retryAfter?: number): void => {
    fetch.mockImplementation(
      async () =>
        new Response("nope", {
          status,
          headers: retryAfter === undefined ? {} : { "retry-after": String(retryAfter) },
        }),
    );
  };
  /** Answers the list of shares with a body that isn't JSON from now on. */
  const garble = (): void => {
    fetch.mockImplementation(async () => new Response("<html>", { status: 200 }));
  };
  /** Gives no answer to any request from now on, as when offline. */
  const drop = (): void => {
    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
  };
  /** Brings a lagging list up to date. */
  const catchUp = (): void => {
    listed = [...shares];
  };
  return { fetch, seen, shares, fail, garble, drop, catchUp };
};

/** Lets the page's fetches and their follow-ups settle: each step waits on the one before. */
export const flush = async (): Promise<void> => {
  // oxlint-disable-next-line no-await-in-loop -- each turn must wait for the one before it
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

/** The page's one element that matches. */
export const q = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector(selector) as T;

/** The photos showing, by id. */
export const visible = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("li[data-photo]")]
    .filter((li) => !li.hidden)
    .map((li) => li.dataset["photo"] as string);

/** What the toast says, or nothing when none is up. */
export const toast = (): string | undefined => {
  const box = q("[data-toast]");
  return box.hidden ? undefined : (box.textContent ?? "");
};

/** Answers the share sheet with its Copy link button. */
export const pressCopyLink = async (): Promise<void> => {
  const sheet = q<HTMLDialogElement>("[data-sheet]");
  sheet.returnValue = "go";
  sheet.dispatchEvent(new Event("close"));
  await flush();
};

/**
 * The portal on a page of its own, opened on an address, until the test finishes: what it adds to
 * the window and the document goes with it.
 */
export const openPortal = async (
  worker: ReturnType<typeof fakeWorker>,
  { hash = "#client.token", share = false }: { hash?: string; share?: boolean } = {},
) => {
  const stop = new AbortController();
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject | null, options?: unknown) =>
        add(type, listener as EventListener, {
          ...(typeof options === "object" ? options : {}),
          signal: stop.signal,
        }),
    );
  }
  const replace = vi.fn<(url: string) => void>();
  const assign = vi.fn<(url: string) => void>();
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
  vi.stubGlobal("scrollTo", vi.fn<() => void>());
  vi.stubGlobal("location", {
    hash,
    pathname: share ? "/s/share.token" : "/studio/clients/",
    origin: "https://markurtz.com",
    host: "markurtz.com",
    replace,
    assign,
  });
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  vi.stubGlobal("fetch", worker.fetch);
  vi.spyOn(history, "replaceState").mockImplementation(() => undefined);
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  onTestFinished(() => {
    stop.abort();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  await mount(ClientPortal, share ? { share } : {}, share ? "s/" : "studio/clients/");
  // Asked for here, so a test that wants a fresh copy of the scripts gets one (vi.resetModules).
  const { initClients } = await import("../../src/scripts/clients");
  initClients();
  await flush();
  return { replace, assign, writeText };
};
