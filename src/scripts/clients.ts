// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The client portal (ClientPortal.astro). A client link is `/clients/#<token>`: the token stays
 * after `#`, so it never reaches a server log, and is sent once to the client Worker, which checks
 * it and answers with the gallery as that link sees it and a cookie that lets its photos load as
 * plain images. A share link is `/s/<token>` and opens the same page with every way to share
 * taken away.
 *
 * Opened client links are kept in this browser's local storage, one entry per gallery, each
 * forgettable on its own. `/clients/` with none says to open the link Mark sent; with one, it
 * opens that gallery; with several, it lists them.
 *
 * Filters: any number of tags can be on. Tags in the same facet widen the result, and different
 * facets narrow it. Share and Download follow whatever is showing.
 *
 * @module
 */

import { $, $$, closest } from "./dom";
import { ratioClass } from "../lib/ratio";

/** One photo, as the Worker sends it. */
export interface Photo {
  readonly id: string;
  readonly taken: string;
  readonly w: number;
  readonly h: number;
  readonly part: string;
  readonly delivery: string;
  readonly file: string;
  readonly who?: readonly string[];
  readonly where?: string;
  readonly kind?: string;
}

/** A gallery, as the Worker sends it for one link. */
export interface Gallery {
  readonly id: string;
  readonly title: string;
  readonly place?: string;
  readonly date: string;
  readonly cover: string;
  readonly parts: readonly { readonly id: string; readonly title: string }[];
  readonly deliveries: readonly { readonly id: string; readonly date: string }[];
  readonly photos: readonly Photo[];
}

/** The Worker's answer to a link. */
export interface Session {
  readonly link: {
    readonly id: string;
    readonly kind: "client" | "share";
    readonly download: boolean;
    readonly whole: boolean;
  };
  readonly gallery: Gallery;
  /** Where this link's photos and shares live: `/clients/api/t/<id>/`. */
  readonly base: string;
}

/** One gallery remembered on this browser. */
export interface Saved {
  readonly token: string;
  readonly link: string;
  readonly gallery: string;
  readonly title: string;
  readonly place?: string;
  readonly date: string;
  readonly count: number;
  readonly cover: string;
  readonly last?: string;
}

/** The facets, in the Filter menu's order. */
export const FACETS = ["part", "who", "where", "kind", "delivery"] as const;
export type Facet = (typeof FACETS)[number];
/** What is switched on, per facet. */
export type Filters = Record<Facet, Set<string>>;

/** Where the client Worker answers. */
export const API = "/clients/api/";
/** Local storage's key for the galleries opened on this browser. */
export const STORE = "clients.galleries";
/** The page every refused link lands on. */
const EXPIRED = "/link-expired/";
/** How long a toast stays, in ms. */
const TOAST_MS = 4000;
/** The gap between downloads started one per photo, in ms, so the browser keeps up. */
const DOWNLOAD_GAP_MS = 400;
/** How many photos a row in "Links you've made" shows. */
const LINK_THUMBS = 3;
/** Jump stops shown only with at least this many parts, as on Studio. */
const MIN_JUMPS = 3;
/** Wiggle room, in px, between the sticky line and the part it marks as in view. */
const IN_VIEW_PX = 60;

// ------------------------------------------------------------------ pure helpers (tested)

/** The value of a photo for a facet: always a list, empty when it has no tag. */
export const tagsOf = (p: Photo, facet: Facet): readonly string[] => {
  switch (facet) {
    case "part":
      return [p.part];
    case "delivery":
      return [p.delivery];
    case "who":
      return p.who ?? [];
    case "where":
      return p.where ? [p.where] : [];
    case "kind":
      return p.kind ? [p.kind] : [];
  }
};

/** An empty set of filters. */
export const noFilters = (): Filters => ({
  part: new Set(),
  who: new Set(),
  where: new Set(),
  kind: new Set(),
  delivery: new Set(),
});

/** Whether a photo shows: every facet with tags on must have one of them, and the search must match. */
export const matches = (p: Photo, f: Filters, words: string): boolean =>
  FACETS.every((facet) => f[facet].size === 0 || tagsOf(p, facet).some((t) => f[facet].has(t))) &&
  (words === "" || words.split(/\s+/).every((w) => searchText(p).includes(w)));

/** The labels a photo can be found by, lowercase. Set once per gallery by `labelPhotos`. */
const searchTexts = new WeakMap<Photo, string>();
const searchText = (p: Photo): string => searchTexts.get(p) ?? "";

/** Writes each photo's search text from its tags and the gallery's names for them. */
export const labelPhotos = (g: Gallery, deliveryLabel: (date: string) => string): void => {
  const parts = new Map(g.parts.map((p) => [p.id, p.title]));
  const deliveries = new Map(g.deliveries.map((d) => [d.id, deliveryLabel(d.date)]));
  for (const p of g.photos) {
    const words = [
      parts.get(p.part),
      deliveries.get(p.delivery),
      ...(p.who ?? []),
      p.where,
      p.kind,
    ];
    searchTexts.set(p, words.filter(Boolean).join(" ").toLowerCase());
  }
};

/**
 * Each facet's values and how many photos have each, in the order they first appear (parts and
 * deliveries in the gallery's order). A facet with fewer than two values is left out: there is
 * nothing to choose.
 */
export const facetValues = (g: Gallery): Map<Facet, Map<string, number>> => {
  const out = new Map<Facet, Map<string, number>>();
  for (const facet of FACETS) {
    const counts = new Map<string, number>();
    if (facet === "part") for (const p of g.parts) counts.set(p.id, 0);
    if (facet === "delivery") for (const d of g.deliveries) counts.set(d.id, 0);
    for (const p of g.photos)
      for (const t of tagsOf(p, facet)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [k, n] of counts) if (n === 0) counts.delete(k);
    if (counts.size >= 2) out.set(facet, counts);
  }
  return out;
};

/** "15:05:00" as "3:05 PM". */
export const clock = (taken: string): string => {
  const [h = 0, m = 0] = (taken.split("T")[1] ?? "").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** "2026-06-14" as "Jun 14, 2026". */
export const day = (date: string): string =>
  new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** The galleries saved on this browser, newest first; nothing when storage is off or garbled. */
export const loadSaved = (store: Pick<Storage, "getItem"> = localStorage): Saved[] => {
  try {
    const list = JSON.parse(store.getItem(STORE) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as Saved[]).filter((s) => typeof s?.token === "string") : [];
  } catch {
    return [];
  }
};

/** Saves a gallery, replacing an earlier link to the same gallery. Gives whether it is new. */
export const save = (
  entry: Saved,
  store: Pick<Storage, "getItem" | "setItem"> = localStorage,
): boolean => {
  const list = loadSaved(store);
  const isNew = !list.some((s) => s.gallery === entry.gallery);
  try {
    store.setItem(
      STORE,
      JSON.stringify([entry, ...list.filter((s) => s.gallery !== entry.gallery)]),
    );
  } catch {
    // Storage full or turned off: the gallery still opens, it just isn't remembered.
  }
  return isNew;
};

/** Forgets one gallery on this browser. */
export const forget = (
  gallery: string,
  store: Pick<Storage, "getItem" | "setItem"> = localStorage,
): void => {
  try {
    store.setItem(STORE, JSON.stringify(loadSaved(store).filter((s) => s.gallery !== gallery)));
  } catch {
    // Nothing to forget.
  }
};

// ------------------------------------------------------------------ the page

/** A lazily loaded image. */
const image = (src: string, alt: string, cls = ""): HTMLImageElement => {
  const img = document.createElement("img");
  img.src = src;
  img.alt = alt;
  img.loading = "lazy";
  img.decoding = "async";
  if (cls) img.className = cls;
  return img;
};

type Strings = Readonly<Record<string, string>>;

/** Asks the Worker about a token. Undefined when the link no longer works. */
const openSession = async (token: string): Promise<Session | undefined> => {
  const res = await fetch(`${API}session`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    credentials: "same-origin",
  });
  if (res.status === 403 || res.status === 429) return undefined;
  if (!res.ok) throw new Error(`session: ${res.status}`);
  return (await res.json()) as Session;
};

/** Wires the portal, if this page is it. */
export const initClients = (): void => {
  const root = $("[data-portal]");
  if (!root) return;
  const S = JSON.parse($("#cg-strings")?.textContent ?? "{}") as Strings;
  const t = (key: string, vars: Readonly<Record<string, string | number>> = {}): string =>
    (S[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
  const isShare = root.dataset["portal"] === "share";
  const el = <T extends HTMLElement = HTMLElement>(sel: string): T => $<T>(sel, root) as T;
  const tpl = (name: string): HTMLElement =>
    (
      $<HTMLTemplateElement>(`template[data-tpl="${name}"]`, root) as HTMLTemplateElement
    ).content.firstElementChild?.cloneNode(true) as HTMLElement;

  const show = (view: string): void => {
    for (const v of $$("[data-view]", root)) v.hidden = v.dataset["view"] !== view;
    // The selection bar belongs to the gallery; the selection waits there for the way back.
    el("[data-selbar]").hidden = view !== "gallery" || selected.size === 0;
    scrollTo(0, 0);
  };
  const toast = (text: string): void => {
    const box = el("[data-toast]");
    box.textContent = text;
    box.hidden = false;
    clearTimeout(Number(box.dataset["timer"]));
    box.dataset["timer"] = String(setTimeout(() => (box.hidden = true), TOAST_MS));
  };

  let session: Session | undefined;
  let token = "";
  let filters = noFilters();
  let words = "";
  const selected = new Set<string>();
  let tiles = new Map<string, HTMLElement>();

  const canDownload = (): boolean => Boolean(session?.link.download);
  const photoUrl = (id: string, size: "thumb" | "web" | "original"): string =>
    `${session?.base}photo/${id}/${size}`;
  const shown = (): Photo[] =>
    (session?.gallery.photos ?? []).filter((p) => matches(p, filters, words));
  const anyOn = (): boolean => words !== "" || FACETS.some((f) => filters[f].size > 0);
  const label = (facet: Facet, value: string): string => {
    const g = session?.gallery;
    if (facet === "part") return g?.parts.find((p) => p.id === value)?.title ?? value;
    if (facet === "delivery")
      return t("added", { date: day(g?.deliveries.find((d) => d.id === value)?.date ?? "") });
    return value;
  };

  // ---------------------------------------------------------------- rendering a gallery

  const renderGallery = (): void => {
    const s = session as Session;
    const g = s.gallery;
    labelPhotos(g, (date) => t("added", { date: day(date) }));
    const gal = el("[data-ptl]");
    gal.dataset["caption"] = g.title;
    el("[data-title]").textContent = g.title;
    // The page's images are made here: an image with no address yet isn't valid HTML.
    const heroBox = el("[data-view='gallery'] .media-hero");
    heroBox.querySelector(":scope > img")?.remove();
    const hero = image(photoUrl(g.cover, "web"), "", "cg-hero");
    hero.loading = "eager";
    heroBox.prepend(hero);
    const last = g.deliveries.at(-1)?.date;
    el("[data-meta]").textContent = [
      g.place,
      day(g.date),
      g.photos.length === 1 ? t("onePhoto") : t("photos", { n: g.photos.length }),
      s.link.whole && g.deliveries.length > 1 && last
        ? t("lastAdded", { date: day(last) })
        : undefined,
    ]
      .filter(Boolean)
      .join(" · ");
    el("[data-download-view]").hidden = !canDownload();

    // The Filter menu: one row of tags per facet that has something to choose.
    const values = facetValues(g);
    for (const box of $$("[data-facet]", root)) {
      const facet = box.dataset["facet"] as Facet;
      const counts = values.get(facet);
      box.hidden = !counts;
      ($("[data-chips]", box) as HTMLElement).replaceChildren(
        ...[...(counts ?? [])].map(([value, n]) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "chip";
          b.dataset["f"] = facet;
          b.dataset["v"] = value;
          b.setAttribute("aria-pressed", "false");
          b.append(label(facet, value), " ");
          const i = document.createElement("i");
          i.textContent = String(n);
          b.append(i);
          return b;
        }),
      );
    }
    // A share page always offers Filter, even with nothing to choose; a client page leaves it out.
    el("[data-filter]").hidden = !isShare && values.size === 0;
    el("[data-tags]").replaceChildren(
      ...[...values].flatMap(([facet, counts]) =>
        [...counts.keys()].map((v) =>
          Object.assign(document.createElement("option"), { value: label(facet, v) }),
        ),
      ),
    );

    // The timeline: one rail section per part of the day, its photos in capture order.
    tiles = new Map();
    const jumps = el("[data-jumps]");
    $$("a", jumps).forEach((a) => a.remove());
    gal.replaceChildren();
    for (const part of g.parts) {
      const photos = g.photos.filter((p) => p.part === part.id);
      if (!photos.length) continue;
      const section = document.createElement("section");
      section.className = "rail ptl-m";
      section.id = `part-${part.id}`;
      section.dataset["part"] = part.id;
      section.setAttribute("aria-label", part.title);
      const h = document.createElement("h2");
      h.className = "rail-y ptl-y";
      const span = document.createElement("small");
      const first = photos[0] as Photo;
      const lastPhoto = photos.at(-1) as Photo;
      span.textContent =
        first === lastPhoto
          ? clock(first.taken)
          : t("span", { from: clock(first.taken), to: clock(lastPhoto.taken) });
      const sub = document.createElement("small");
      sub.dataset["sub"] = "";
      h.append(part.title, span, sub);
      const ul = document.createElement("ul");
      ul.className = "gallery";
      ul.setAttribute("role", "list");
      for (const p of photos) {
        const li = tpl("tile");
        const n = g.photos.indexOf(p) + 1;
        li.className = ratioClass(p.w / p.h);
        li.dataset["photo"] = p.id;
        const a = $<HTMLAnchorElement>("a[data-lightbox]", li) as HTMLAnchorElement;
        a.href = photoUrl(p.id, "web");
        a.dataset["full"] = photoUrl(p.id, "web");
        a.dataset["caption"] = g.title;
        const img = image(photoUrl(p.id, "thumb"), "");
        a.append(img);
        img.alt = t("alt", { n, title: g.title });
        img.width = p.w;
        img.height = p.h;
        const pick = $<HTMLButtonElement>(".pick", li) as HTMLButtonElement;
        pick.hidden = isShare && !canDownload();
        pick.setAttribute("aria-label", t("pick", { n }));
        const shareBtn = $<HTMLButtonElement>("[data-photo-share]", li) as HTMLButtonElement;
        shareBtn.hidden = isShare;
        shareBtn.dataset["photo"] = p.id;
        shareBtn.setAttribute("aria-label", t("sharePhoto"));
        const dl = $<HTMLAnchorElement>("[data-photo-dl]", li) as HTMLAnchorElement;
        dl.hidden = !canDownload();
        if (canDownload()) {
          dl.href = photoUrl(p.id, "original");
          dl.download = p.file;
          dl.setAttribute("aria-label", t("downloadPhoto"));
        }
        ($(".cg-time", li) as HTMLElement).textContent = clock(p.taken);
        ul.append(li);
        tiles.set(p.id, li);
      }
      const wrap = document.createElement("div");
      wrap.append(ul);
      section.append(h, wrap);
      gal.append(section);
      const stop = document.createElement("a");
      stop.href = `#${section.id}`;
      stop.dataset["jump"] = section.id;
      const at = document.createElement("i");
      at.textContent = clock(first.taken);
      stop.append(part.title, at);
      jumps.append(stop);
    }
    jumps.hidden = $$("a", jumps).length < MIN_JUMPS;
    render();
  };

  /** Brings every count, tile, chip and button in step with the filters and the selection. */
  const render = (): void => {
    const g = session?.gallery;
    /* v8 ignore next -- a guard; the page always has it here */
    if (!g) return;
    const total = g.photos.length;
    const visible = new Set(shown().map((p) => p.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    for (const [id, li] of tiles) {
      li.hidden = !visible.has(id);
      const on = selected.has(id);
      li.classList.toggle("is-sel", on);
      $(".pick", li)?.setAttribute("aria-pressed", String(on));
    }
    const places = new Map<string, Set<string>>();
    for (const p of g.photos)
      if (visible.has(p.id) && p.where)
        places.set(p.part, (places.get(p.part) ?? new Set()).add(p.where));
    for (const section of $$("[data-part]", root)) {
      const n = $$("li:not([hidden])", section).length;
      section.hidden = n === 0;
      const where = [...(places.get(section.dataset["part"] as string) ?? [])];
      ($("[data-sub]", section) as HTMLElement).textContent =
        where.length > 0
          ? t("railPlaces", { n, places: where.join(where.length === 2 ? ` ${t("and")} ` : ", ") })
          : t("railPhotos", { n });
      const stop = $(`[data-jump="${section.id}"]`, root);
      stop?.classList.toggle("is-off", n === 0);
    }
    const n = visible.size;
    const on = anyOn();
    el("[data-empty]").hidden = n > 0;
    const count = el("[data-count]");
    count.replaceChildren(
      on ? t("countOf", { shown: n, total }) : n === 1 ? t("onePhoto") : t("photos", { n }),
    );
    if (on) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "link-btn";
      clear.dataset["clear"] = "";
      clear.textContent = t("clear");
      count.append(" ", clear);
    }
    el("[data-pop-count]").textContent = t("countOf", { shown: n, total });
    // Download all is the one ready-made zip only for the whole gallery, unfiltered.
    const zip = session?.link.whole === true && !on;
    el("[data-download-label]").textContent = zip
      ? t("downloadAll")
      : n === 1
        ? t("downloadOne")
        : t("downloadN", { n });
    const shareView = $("[data-share-view]", root);
    if (shareView) shareView.textContent = on ? t("shareThese", { n }) : t("share");

    const active: [Facet, string][] = FACETS.flatMap((f) =>
      [...filters[f]].map((v): [Facet, string] => [f, v]),
    );
    for (const chip of $$<HTMLButtonElement>(".cg-pop .chip", root)) {
      chip.setAttribute(
        "aria-pressed",
        String(filters[chip.dataset["f"] as Facet].has(chip.dataset["v"] as string)),
      );
    }
    const badge = el("[data-badge]");
    badge.hidden = active.length === 0;
    badge.textContent = String(active.length);
    const row = el("[data-active]");
    row.hidden = active.length === 0;
    row.replaceChildren(
      ...active.map(([f, v]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.setAttribute("aria-pressed", "true");
        b.dataset["off"] = `${f}\n${v}`;
        b.setAttribute("aria-label", t("remove", { name: label(f, v) }));
        const x = document.createElement("b");
        x.setAttribute("aria-hidden", "true");
        x.textContent = "×";
        b.append(label(f, v), x);
        return b;
      }),
    );

    root.classList.toggle("has-sel", selected.size > 0);
    const bar = el("[data-selbar]");
    bar.hidden = selected.size === 0;
    el("[data-sel-count]").textContent = t("selected", { n: selected.size });
    const selDl = el("[data-sel-download]");
    selDl.hidden = !canDownload();
    selDl.textContent =
      selected.size === 1 ? t("downloadOne") : t("downloadN", { n: selected.size });
    onScroll();
  };

  // ---------------------------------------------------------------- sticky line and progress

  const stick = el("[data-stick]");
  const sizes = (): void => {
    const head = $(".site-head");
    const top = head && getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0;
    root.style.setProperty("--cg-stick", `${top}px`);
  };
  const onScroll = (): void => {
    if (!session || el("[data-view='gallery']").hidden) return;
    const top = parseFloat(getComputedStyle(stick).top) || 0;
    stick.classList.toggle("is-stuck", stick.getBoundingClientRect().top <= top + 1);
    const line = top + stick.offsetHeight;
    const box = el("[data-ptl]").getBoundingClientRect();
    const done = Math.min(
      1,
      Math.max(0, (line - box.top) / Math.max(1, box.height - innerHeight / 2)),
    );
    el("[data-prog]").style.width = `${done * 100}%`;
    let current: string | undefined;
    for (const s of $$("[data-part]", root))
      if (!s.hidden && s.getBoundingClientRect().top <= line + IN_VIEW_PX) current = s.id;
    for (const a of $$("[data-jump]", root)) {
      if (a.dataset["jump"] === current) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", sizes);
  sizes();

  // ---------------------------------------------------------------- downloads and shares

  /** Starts one download per photo, a little apart, so the browser asks once and keeps up. */
  const downloadEach = (ids: readonly string[]): void => {
    const photos = session?.gallery.photos ?? [];
    toast(t("startDownloads", { n: ids.length }));
    ids.forEach((id, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = photoUrl(id, "original");
        a.download = photos.find((p) => p.id === id)?.file ?? id;
        document.body.append(a);
        a.click();
        a.remove();
      }, i * DOWNLOAD_GAP_MS);
    });
  };

  let shareSet: string[] | null = null;
  const openSheet = (photos: string[] | null): void => {
    const sheet = $<HTMLDialogElement>("[data-sheet]", root);
    /* v8 ignore next -- a guard; the page always has it here */
    if (!sheet) return;
    shareSet = photos;
    el("[data-sheet-title]").textContent =
      photos === null
        ? t("shareGallery")
        : photos.length === 1
          ? t("shareOne")
          : t("shareN", { n: photos.length });
    el("[data-sheet-dl]").hidden = !canDownload();
    el<HTMLInputElement>("[data-sheet-check]").checked = false;
    sheet.showModal();
  };
  const makeShare = async (): Promise<void> => {
    const download = canDownload() && el<HTMLInputElement>("[data-sheet-check]").checked;
    const res = await fetch(`${session?.base}shares`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ photos: shareSet, download }),
    });
    if (!res.ok) {
      toast(t("failed"));
      return;
    }
    const made = (await res.json()) as { url: string; download: boolean };
    const url = new URL(made.url, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      toast(made.download ? t("copiedDownload") : t("copiedView"));
    } catch {
      toast(t("copyFailed", { url }));
    }
    void countLinks();
  };

  // ---------------------------------------------------------------- links you've made

  interface MadeLink {
    readonly id: string;
    readonly url: string;
    readonly count: number | null;
    readonly download: boolean;
    readonly made: string;
    readonly photos: readonly string[];
  }
  const fetchLinks = async (): Promise<MadeLink[]> => {
    const res = await fetch(`${session?.base}shares`, { credentials: "same-origin" });
    if (!res.ok) throw new Error(`shares: ${res.status}`);
    return ((await res.json()) as { shares: MadeLink[] }).shares;
  };
  const countLinks = async (): Promise<void> => {
    const btn = $("[data-open-links]", root);
    if (!btn || session?.link.kind !== "client") return;
    try {
      btn.textContent = t("linksMade", { n: (await fetchLinks()).length });
    } catch {
      // The count is a nicety; the list itself says what went wrong.
    }
  };
  const showLinks = async (): Promise<void> => {
    show("links");
    el("[data-back]").textContent = t("back", { title: session?.gallery.title ?? "" });
    const list = el("[data-links]");
    list.replaceChildren();
    let links: MadeLink[];
    try {
      links = await fetchLinks();
    } catch {
      toast(t("failed"));
      return;
    }
    el("[data-no-links]").hidden = links.length > 0;
    for (const link of links) {
      const row = tpl("link");
      row.dataset["linkId"] = link.id;
      row.dataset["url"] = new URL(link.url, location.origin).href;
      const thumbs = $(".cg-lk-th", row) as HTMLElement;
      for (const id of link.photos.slice(0, LINK_THUMBS)) {
        const img = document.createElement("img");
        img.src = photoUrl(id, "thumb");
        img.alt = "";
        img.loading = "lazy";
        thumbs.append(img);
      }
      const main = $(".cg-lk-main", row) as HTMLElement;
      ($("strong", main) as HTMLElement).textContent =
        link.count === null
          ? t("whole")
          : link.count === 1
            ? t("onePhoto")
            : t("photos", { n: link.count });
      ($("span", main) as HTMLElement).textContent = t("made", { date: day(link.made) });
      ($(".cg-lk-url", row) as HTMLElement).textContent = `${location.host}/s/…`;
      const st = $(".cg-lk-st", row) as HTMLElement;
      st.textContent = link.download ? t("canDownload") : t("viewOnly");
      st.classList.toggle("is-dl", link.download);
      list.append(row);
    }
  };
  const deleteLink = async (button: HTMLElement): Promise<void> => {
    const row = button.closest<HTMLElement>("[data-link-id]");
    /* v8 ignore next -- a guard; the page always has it here */
    if (!row) return;
    // Delete is for good, so it asks once, on the button itself.
    if (!button.dataset["sure"]) {
      button.dataset["sure"] = "1";
      button.textContent = t("deleteSure");
      button.classList.remove("btn--quiet");
      button.classList.add("btn--danger");
      return;
    }
    const res = await fetch(`${session?.base}shares/${row.dataset["linkId"]}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (!res.ok) {
      toast(t("failed"));
      return;
    }
    row.remove();
    el("[data-no-links]").hidden = $$("[data-link-id]", root).length > 0;
    toast(t("deleted"));
    void countLinks();
  };

  // ---------------------------------------------------------------- the galleries on this browser

  const showList = (saved: readonly Saved[]): void => {
    show("list");
    const list = el("[data-gals]");
    list.replaceChildren(
      ...saved.map((s) => {
        const li = tpl("card");
        li.dataset["gallery"] = s.gallery;
        ($(".gc-main", li) as HTMLElement).prepend(
          image(`${API}t/${s.link}/photo/${s.cover}/web`, "", "cg-card-img"),
        );
        ($(".gc-eye", li) as HTMLElement).textContent = [s.place, day(s.date)]
          .filter(Boolean)
          .join(" · ");
        const a = $<HTMLAnchorElement>(".gc-title a", li) as HTMLAnchorElement;
        a.textContent = s.title;
        a.href = `#${s.token}`;
        ($(".shot-count", li) as HTMLElement).textContent = [
          s.count === 1 ? t("onePhoto") : t("photos", { n: s.count }),
          s.last ? t("lastAdded", { date: day(s.last) }) : undefined,
        ]
          .filter(Boolean)
          .join(" · ");
        return li;
      }),
    );
  };

  // ---------------------------------------------------------------- opening a link

  const open = async (raw: string, fromAddress: boolean): Promise<void> => {
    show("loading");
    let s: Session | undefined;
    try {
      s = await openSession(raw);
    } catch {
      toast(t("failed"));
      return;
    }
    if (!s) {
      if (!isShare) forget(loadSaved().find((x) => x.token === raw)?.gallery ?? "");
      location.replace(EXPIRED);
      return;
    }
    session = s;
    token = raw;
    filters = noFilters();
    words = "";
    selected.clear();
    el<HTMLInputElement>("#cg-q").value = "";
    if (!isShare) {
      const g = s.gallery;
      const isNew = save({
        token,
        link: s.link.id,
        gallery: g.id,
        title: g.title,
        ...(g.place ? { place: g.place } : {}),
        date: g.date,
        count: g.photos.length,
        cover: g.cover,
        ...(g.deliveries.length > 1 ? { last: g.deliveries.at(-1)?.date as string } : {}),
      });
      if (isNew && fromAddress) toast(t("stored"));
    }
    show("gallery");
    renderGallery();
    void countLinks();
  };

  /** The client page decides what to show from its address and what this browser remembers. */
  const route = async (): Promise<void> => {
    const fromHash = location.hash.slice(1);
    if (fromHash) {
      // The token leaves the address bar at once, so it isn't left on screen or in history.
      history.replaceState(null, "", location.pathname);
      await open(fromHash, true);
      return;
    }
    const saved = loadSaved();
    if (saved.length === 0) show("none");
    else if (saved.length === 1) await open((saved[0] as Saved).token, false);
    else showList(saved);
  };

  // ---------------------------------------------------------------- events

  el("[data-cg-search]").addEventListener("submit", (e) => e.preventDefault());
  el<HTMLInputElement>("#cg-q").addEventListener("input", (e) => {
    words = (e.target as HTMLInputElement).value.trim().toLowerCase();
    render();
  });
  // A click outside the open Filter menu closes it.
  document.addEventListener("click", (e) => {
    const menu = $<HTMLDetailsElement>("[data-filter]", root);
    if (menu?.open && !menu.contains(e.target as Node)) menu.open = false;
  });
  $("[data-sheet]", root)?.addEventListener("close", () => {
    if (($<HTMLDialogElement>("[data-sheet]", root) as HTMLDialogElement).returnValue === "go")
      void makeShare();
  });
  // The share and download buttons are also cloned into the photo viewer, so listen on the document.
  document.addEventListener("click", (e) => {
    if (!session) return;
    const share = closest(e, "[data-photo-share]");
    if (share) {
      e.preventDefault();
      openSheet([share.dataset["photo"] as string]);
    }
  });
  root.addEventListener("click", (e) => {
    const b = closest(e, "button, a");
    if (!b) return;
    if (b.matches("[data-clear]")) {
      filters = noFilters();
      words = "";
      el<HTMLInputElement>("#cg-q").value = "";
      render();
    } else if (b.matches(".cg-pop .chip")) {
      const set = filters[b.dataset["f"] as Facet];
      const v = b.dataset["v"] as string;
      if (set.has(v)) set.delete(v);
      else set.add(v);
      render();
    } else if (b.dataset["off"] !== undefined) {
      const [f, v] = (b.dataset["off"] as string).split("\n") as [Facet, string];
      filters[f].delete(v);
      render();
    } else if (b.matches(".pick")) {
      const id = b.closest<HTMLElement>("[data-photo]")?.dataset["photo"] as string;
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      render();
    } else if (b.matches("[data-sel-clear]")) {
      selected.clear();
      render();
    } else if (b.matches("[data-sel-share]")) {
      openSheet([...selected]);
    } else if (b.matches("[data-sel-download]")) {
      downloadEach([...selected]);
    } else if (b.matches("[data-share-view]")) {
      openSheet(anyOn() ? shown().map((p) => p.id) : null);
    } else if (b.matches("[data-download-view]")) {
      if (session?.link.whole && !anyOn()) location.assign(`${session.base}zip`);
      else downloadEach(shown().map((p) => p.id));
    } else if (b.matches("[data-open-links]")) {
      void showLinks();
    } else if (b.matches("[data-to-gallery]")) {
      e.preventDefault();
      show("gallery");
      render();
    } else if (b.matches("[data-to-list]")) {
      e.preventDefault();
      const saved = loadSaved();
      if (saved.length > 1) showList(saved);
    } else if (b.matches("[data-copy-link]")) {
      const url = b.closest<HTMLElement>("[data-url]")?.dataset["url"] ?? "";
      navigator.clipboard.writeText(url).then(
        () => toast(t("copied")),
        () => toast(t("copyFailed", { url })),
      );
    } else if (b.matches("[data-delete-link]")) {
      void deleteLink(b);
    } else if (b.matches("[data-forget]")) {
      const li = b.closest<HTMLElement>("[data-gallery]");
      forget(li?.dataset["gallery"] ?? "");
      li?.remove();
      toast(t("forgotten"));
      if (loadSaved().length === 0) show("none");
    } else if (b.matches(".gc-title a")) {
      e.preventDefault();
      void open((b as HTMLAnchorElement).hash.slice(1), false);
    } else if (b.matches("[data-jump]")) {
      e.preventDefault();
      const target = document.getElementById(b.dataset["jump"] as string);
      if (!target || target.hidden) return;
      const top = parseFloat(getComputedStyle(stick).top) + stick.offsetHeight + 12;
      scrollTo({ top: target.getBoundingClientRect().top + scrollY - top, behavior: "smooth" });
    }
  });
  addEventListener("hashchange", () => {
    if (!isShare && location.hash.length > 1) void route();
  });

  if (isShare) void open(location.pathname.split("/")[2] ?? "", true);
  else void route();
};
