// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The client portal: filters (OR within a facet, AND across), the facets offered, what this
// browser remembers, and the page itself against a stand-in for the client Worker: opening a
// link, filtering, selecting, sharing, deleting a link, and a refused link.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ClientPortal from "../../../src/components/ClientPortal.astro";
import {
  clock,
  facetValues,
  forget,
  initClients,
  labelPhotos,
  loadSaved,
  matches,
  noFilters,
  save,
  STORE,
  type Gallery,
  type Photo,
  type Saved,
  type Session,
} from "../../../src/scripts/clients";
import { mount } from "../../helpers/render";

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

const GALLERY: Gallery = {
  id: "alex-sam",
  title: "Alex and Sam",
  place: "Lakeside",
  date: "2026-06-14",
  cover: "p1",
  parts: [
    { id: "a", title: "Getting ready" },
    { id: "b", title: "Ceremony" },
  ],
  deliveries: [
    { id: "1", date: "2026-06-20" },
    { id: "2", date: "2026-06-28" },
  ],
  photos: [
    photo("p1", "a", { who: ["Alex"], kind: "Candid" }),
    photo("p2", "a", { who: ["Sam"], kind: "Detail" }),
    photo("p3", "b", { who: ["Alex", "Sam"], kind: "Candid", where: "Garden" }),
    photo("p4", "b", { who: ["Family"], kind: "Group", where: "Garden", delivery: "2" }),
  ],
};

/** An in-memory local storage. */
const memoryStore = (): Pick<Storage, "getItem" | "setItem"> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};

const entry = (gallery: string, token = `t-${gallery}`): Saved => ({
  token,
  link: "L".repeat(16),
  gallery,
  title: gallery,
  date: "2026-06-14",
  count: 4,
  cover: "p1",
});

describe("filters", { tags: ["sanity"] }, () => {
  test("tags in one facet widen, different facets narrow, search matches every word", () => {
    labelPhotos(GALLERY, (d) => `Added ${d}`);
    const f = noFilters();
    const ids = (words = ""): string[] =>
      GALLERY.photos.filter((p) => matches(p, f, words)).map((p) => p.id);
    expect(ids()).toEqual(["p1", "p2", "p3", "p4"]);
    f.who.add("Alex").add("Family");
    expect(ids()).toEqual(["p1", "p3", "p4"]);
    f.kind.add("Candid");
    expect(ids()).toEqual(["p1", "p3"]);
    expect(ids("garden")).toEqual(["p3"]);
    expect(ids("ceremony alex")).toEqual(["p3"]);
    expect(ids("nowhere")).toEqual([]);
  });

  test("a facet is offered only with two or more values, with how many photos have each", () => {
    const values = facetValues(GALLERY);
    expect([...values.keys()]).toEqual(["part", "who", "kind", "delivery"]);
    expect([...(values.get("who") ?? [])]).toEqual([
      ["Alex", 2],
      ["Sam", 2],
      ["Family", 1],
    ]);
    expect(values.has("where")).toBe(false);
  });

  test("times read as a clock", () => {
    expect(clock("2026-06-14T00:05:00")).toBe("12:05 AM");
    expect(clock("2026-06-14T15:30:00")).toBe("3:30 PM");
  });
});

describe("galleries on this browser", { tags: ["sanity"] }, () => {
  test("one entry per gallery, newest first, each forgettable on its own", () => {
    const store = memoryStore();
    expect(save(entry("a"), store)).toBe(true);
    expect(save(entry("b"), store)).toBe(true);
    expect(save(entry("a", "newer"), store)).toBe(false);
    expect(loadSaved(store).map((s) => [s.gallery, s.token])).toEqual([
      ["a", "newer"],
      ["b", "t-b"],
    ]);
    forget("a", store);
    expect(loadSaved(store).map((s) => s.gallery)).toEqual(["b"]);
  });

  test("garbled storage reads as nothing saved", () => {
    const store = memoryStore();
    store.data.set(STORE, "{not json");
    expect(loadSaved(store)).toEqual([]);
    store.data.set(STORE, '{"a":1}');
    expect(loadSaved(store)).toEqual([]);
  });
});

/** A stand-in for the client Worker: one link, its shares, and the requests it saw. */
const worker = (download: boolean, refuse = false) => {
  const base = `/clients/api/t/${"L".repeat(16)}/`;
  const session: Session = {
    link: { id: "L".repeat(16), kind: "client", download, whole: true },
    gallery: GALLERY,
    base,
  };
  const shares: {
    id: string;
    url: string;
    count: number | null;
    download: boolean;
    made: string;
    photos: string[];
  }[] = [];
  const seen: string[] = [];
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url, init = {}) => {
      const method = init.method ?? "GET";
      seen.push(`${method} ${url}`);
      if (refuse) return new Response('{"error":"This link no longer works."}', { status: 403 });
      if (url === "/clients/api/session") return Response.json(session);
      if (url === `${base}shares` && method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          photos: string[] | null;
          download: boolean;
        };
        const made = {
          id: `S${shares.length}`.padEnd(16, "x"),
          url: `/s/share${shares.length}`,
          count: body.photos?.length ?? null,
          download: body.download,
          made: "2026-06-30T00:00:00Z",
          photos: body.photos ?? ["p1", "p2", "p3"],
        };
        shares.unshift(made);
        return Response.json(made, { status: 201 });
      }
      if (url === `${base}shares`) return Response.json({ shares });
      if (url.startsWith(`${base}shares/`) && method === "DELETE") {
        shares.splice(
          shares.findIndex((s) => url.endsWith(s.id)),
          1,
        );
        return new Response(null, { status: 204 });
      }
      return new Response("not found", { status: 404 });
    },
  );
  return { fetch, seen, shares };
};

/** Lets the page's fetches and their follow-ups settle: each step waits on the one before. */
const flush = async (): Promise<void> => {
  // oxlint-disable-next-line no-await-in-loop -- each turn must wait for the one before it
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};
const q = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const visible = (): string[] =>
  [...document.querySelectorAll<HTMLElement>("li[data-photo]")]
    .filter((li) => !li.hidden)
    .map((li) => li.dataset["photo"] as string);

describe("the portal page", { tags: ["regression"] }, () => {
  let replace: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    localStorage.clear();
    replace = vi.fn<(url: string) => void>();
    vi.stubGlobal("scrollTo", vi.fn<() => void>());
    vi.stubGlobal("location", {
      ...window.location,
      hash: `#client-token`,
      pathname: "/clients/",
      origin: "https://markurtz.com",
      host: "markurtz.com",
      replace,
      assign: vi.fn<(url: string) => void>(),
    });
    vi.spyOn(history, "replaceState").mockImplementation(() => undefined);
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("opens a link: the token leaves the address, the gallery is saved and laid out by part", async () => {
    const w = worker(true);
    vi.stubGlobal("fetch", w.fetch);
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    expect(w.seen[0]).toBe("POST /clients/api/session");
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/clients/");
    expect(q("[data-view='gallery']").hidden).toBe(false);
    expect(q("[data-title]").textContent).toBe("Alex and Sam");
    expect([...document.querySelectorAll("[data-part]")].map((s) => s.id)).toEqual([
      "part-a",
      "part-b",
    ]);
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(loadSaved().map((s) => s.gallery)).toEqual(["alex-sam"]);
    expect(q("[data-download-view]").hidden).toBe(false);
  });

  test("filters narrow the photos, and Share and Download follow what is showing", async () => {
    vi.stubGlobal("fetch", worker(true).fetch);
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    const chip = (f: string, v: string): HTMLElement =>
      q(`.cg-pop .chip[data-f="${f}"][data-v="${v}"]`);
    chip("kind", "Candid").click();
    expect(visible()).toEqual(["p1", "p3"]);
    chip("part", "b").click();
    expect(visible()).toEqual(["p3"]);
    expect(q("[data-count]").textContent).toContain("1 of 4 photos");
    expect(q("[data-share-view]").textContent).toBe("Share these 1");
    expect(q("[data-download-label]").textContent).toBe("Download 1 photo");
    expect(q("[data-badge]").textContent).toBe("2");
    // The first active chip is the part: removing it widens back to every candid photo.
    q<HTMLButtonElement>("[data-active] .chip").click();
    expect(visible()).toEqual(["p1", "p3"]);
    q<HTMLButtonElement>("[data-count] [data-clear]").click();
    expect(visible()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(q("[data-download-label]").textContent).toBe("Download all");
  });

  test("a view-only link offers no downloads, and its shares never can", async () => {
    const w = worker(false);
    vi.stubGlobal("fetch", w.fetch);
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn<(text: string) => Promise<void>>(async () => undefined) },
    });
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    expect(q("[data-download-view]").hidden).toBe(true);
    expect(document.querySelectorAll("[data-photo-dl]:not([hidden])")).toHaveLength(0);
    q<HTMLButtonElement>(`[data-photo="p2"] .pick`).click();
    expect(q("[data-sel-download]").hidden).toBe(true);
    q<HTMLButtonElement>("[data-sel-share]").click();
    expect(q("[data-sheet-dl]").hidden).toBe(true);
  });

  test("shares the selection, lists it under Links you've made, and deletes it after a second click", async () => {
    const w = worker(true);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    vi.stubGlobal("fetch", w.fetch);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    q<HTMLButtonElement>(`[data-photo="p1"] .pick`).click();
    q<HTMLButtonElement>(`[data-photo="p3"] .pick`).click();
    expect(q("[data-sel-count]").textContent).toBe("2 selected");
    q<HTMLButtonElement>("[data-sel-share]").click();
    const sheet = q<HTMLDialogElement>("[data-sheet]");
    expect(q("[data-sheet-title]").textContent).toBe("Share these 2 photos");
    q<HTMLInputElement>("[data-sheet-check]").checked = true;
    sheet.returnValue = "go";
    sheet.dispatchEvent(new Event("close"));
    await flush();
    expect(w.shares[0]).toMatchObject({ count: 2, download: true, photos: ["p1", "p3"] });
    expect(writeText).toHaveBeenCalledWith("https://markurtz.com/s/share0");
    expect(q("[data-toast]").textContent).toContain("view and download");

    q<HTMLButtonElement>("[data-open-links]").click();
    await flush();
    expect(q("[data-view='links']").hidden).toBe(false);
    expect(q("[data-selbar]").hidden).toBe(true);
    const del = q<HTMLButtonElement>("[data-delete-link]");
    del.click();
    expect(del.textContent).toBe("Delete for good?");
    expect(w.seen.some((s) => s.startsWith("DELETE"))).toBe(false);
    del.click();
    await flush();
    expect(w.shares).toHaveLength(0);
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(0);
    expect(q("[data-no-links]").hidden).toBe(false);
  });

  test("a refused link goes to the link-expired page and is forgotten here", async () => {
    save({ ...entry("alex-sam"), token: "client-token" });
    vi.stubGlobal("fetch", worker(true, true).fetch);
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    expect(replace).toHaveBeenCalledWith("/link-expired/");
    expect(loadSaved()).toEqual([]);
  });

  test("with no link and nothing saved, it says to open the link Mark sent", async () => {
    vi.stubGlobal("location", { ...window.location, hash: "", pathname: "/clients/" });
    const w = worker(true);
    vi.stubGlobal("fetch", w.fetch);
    await mount(ClientPortal, {}, "clients/");
    initClients();
    await flush();
    expect(q("[data-view='none']").hidden).toBe(false);
    expect(w.seen).toEqual([]);
  });

  test("a share page takes every way to share away and always offers search and Filter", async () => {
    vi.stubGlobal("location", { ...window.location, hash: "", pathname: "/s/share-token" });
    const w = worker(true);
    vi.stubGlobal("fetch", w.fetch);
    await mount(ClientPortal, { share: true }, "s/");
    initClients();
    await flush();
    expect(w.seen[0]).toBe("POST /clients/api/session");
    expect(q("[data-share-view]")).toBeNull();
    expect(q("[data-sheet]")).toBeNull();
    expect(document.querySelectorAll("[data-photo-share]:not([hidden])")).toHaveLength(0);
    expect(q("[data-filter]").hidden).toBe(false);
    expect(loadSaved()).toEqual([]);
  });
});
