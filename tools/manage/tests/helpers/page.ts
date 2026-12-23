// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's page in jsdom: a stand-in server answering the page's calls from a few albums, its
 * news stream, and the browser parts jsdom lacks (sizes, ResizeObserver, dialogs, scrolling).
 *
 * @module
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { createElement, type ReactElement, StrictMode } from "react";
import { vi } from "vitest";
import type { Album, AlbumMedia, AlbumRow, Change, Picture } from "../../src/app/albums/types.ts";
import type { JobView, News } from "../../src/app/jobs.ts";
import type { FolderView, Stack } from "../../src/app/scan.ts";
import type { Standing } from "../../src/app/status.ts";
import { createStore, type Store, StoreProvider } from "../../src/page/store/store.ts";

/** The width and height jsdom gives every element: four tiles to a row. */
export const SIZE = { width: 800, height: 600 };

/** A call the page made. */
export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly body: unknown;
}

/** An answer: its status and JSON body. */
export type Reply = readonly [number, unknown];

/** How the stand-in server answers a call, by method and path ("GET /albums"). */
export type Routes = Record<string, (call: Call) => Reply | Promise<Reply>>;

/** A stack for the grid. */
export const stack = (
  name: string,
  taken: string | undefined,
  more: { standings?: Standing[]; files?: string[]; alone?: string; alt?: string } = {},
): Stack => ({
  id: `/pics/trip/${name}`,
  files: [name, ...(more.files ?? [])].map((n) => ({
    file: `/pics/trip/${n}`,
    kind: n.endsWith(".CR3") ? "raw" : "image",
    name: n,
  })),
  why: (more.files ?? []).map(() => "RAW original of the same name"),
  facts: {
    ...(taken ? { taken } : {}),
    ...(more.alt ? { alt: more.alt } : {}),
    title: `Title of ${name}`,
    who: [],
    what: ["penguin"],
    scene: [],
    keywords: [],
  },
  sources: { title: "file" },
  ...(taken ? { day: taken.slice(0, 10) } : {}),
  standings: more.standings ?? [],
  ...(more.alone ? { alone: more.alone } : {}),
});

/** The album the page opens on. */
export const ANT = "studio/albums/antarctica";

/**
 * The trip folder: three pictures on one day, two on the next, one with no time. Rows of four:
 * [a b c] [d e] [f].
 */
export const TRIP: FolderView = {
  folder: "/pics/trip",
  stacks: [
    stack("a.jpg", "2024-12-28T09:00:00", {
      standings: [{ to: ANT, status: "public" }],
      files: ["a.CR3"],
      alt: "A penguin",
    }),
    stack("b.jpg", "2024-12-28T10:00:00", {
      standings: [
        { to: ANT, status: "changed", why: ["re-edited"] },
        { to: "studio/clients/lee", status: "client" },
      ],
    }),
    stack("c.jpg", "2024-12-28T11:00:00", {
      standings: [{ to: ANT, status: "ready" }],
    }),
    stack("d.jpg", "2024-12-29T09:00:00", { standings: [{ to: ANT, status: "ready" }] }),
    stack("e.jpg", "2024-12-29T10:00:00", {
      alone: "an export with no original",
      standings: [{ to: ANT, status: "ready" }],
    }),
    stack("f.jpg", undefined, { standings: [{ to: ANT, status: "ready" }] }),
  ],
  kept: ["broken.jpg: exiftool could not read it"],
  unsure: ["g.jpg and h.jpg may be one picture"],
  absent: [{ to: ANT, name: "gone.jpg" }],
  problems: ["e.jpg: an export with no original"],
  unchecked: [],
  duplicates: [],
};

/** The page's news stream, which a test speaks into. */
export class FakeEvents extends EventTarget {
  static last: FakeEvents | undefined;
  closed = false;
  readonly url: string;
  constructor(url: string) {
    super();
    this.url = url;
    FakeEvents.last = this;
  }
  close(): void {
    this.closed = true;
  }
  /** Sends the page a piece of news. */
  static tell(news: News): void {
    FakeEvents.last?.dispatchEvent(
      new MessageEvent(news.type, { data: JSON.stringify(news) }) as Event,
    );
  }
}

/** A job as the tray shows it. */
export const job = (id: number, state: JobView["state"], label = ""): JobView => ({
  id,
  title: `Job ${id}`,
  state,
  done: 1,
  total: 2,
  label,
  started: 0,
  ...(state === "running" ? {} : { ended: 0 }),
});

/** A picture from a stack: here and in the cloud unless told, with how the next Sync changes it. */
export const picture = (
  st: Stack,
  where: Picture["where"] = "both",
  mark?: Picture["mark"],
): Picture => ({
  id: st.id,
  where,
  facts: st.facts,
  ...(st.day ? { day: st.day } : {}),
  ...(mark ? { mark } : {}),
  stack: st,
  ...(where === "both"
    ? {
        cloud: {
          ref: { album: ANT, entry: st.id.slice(-5, -4) },
          name: st.files[0]?.name ?? "",
          kind: "image" as const,
        },
      }
    : {}),
});

/** A picture only the cloud has. */
export const cloudPicture = (n: number, taken?: string): Picture => ({
  id: `${ANT}#${n}`,
  where: "cloud",
  facts: {
    ...(taken ? { taken } : {}),
    title: `Cloud ${n}`,
    alt: "Ice",
    town: "Ushuaia",
    who: [],
    what: ["Ice"],
    scene: [],
    keywords: [],
  },
  ...(taken ? { day: taken.slice(0, 10) } : {}),
  width: 1600,
  height: 1067,
  cloud: {
    ref: { album: ANT, entry: String(n) },
    name: `IMG_${n}.jpg`,
    kind: "image",
    width: 1600,
    height: 1067,
    preview: "data:image/webp;base64,UklGRg==",
  },
});

/** The trip album's media: the trip's stacks, with one picture only the cloud has. */
export const TRIP_MEDIA: AlbumMedia = {
  album: ANT,
  pictures: [
    picture(TRIP.stacks[0] as Stack),
    picture(TRIP.stacks[1] as Stack, "both", "changed"),
    picture(TRIP.stacks[2] as Stack, "local"),
    cloudPicture(9, "2024-12-28 12:00:00"),
    picture(TRIP.stacks[3] as Stack, "local", "new"),
    picture(TRIP.stacks[4] as Stack, "local"),
    picture(TRIP.stacks[5] as Stack, "local"),
  ],
  absent: [{ to: ANT, name: "gone.jpg" }],
  offline: ["/drive/trip"],
  problems: ["e.jpg: an export with no original"],
  unsure: ["g.jpg and h.jpg may be one picture"],
  duplicates: [{ fingerprint: "f1", files: ["/pics/trip2/z.jpg", "/pics/trip/c.jpg"] }],
};

/** A project with nothing sent for it yet. */
export const BENCH = "lab/projects/bench";

/** The albums in the drop-down. */
export const ALBUMS: AlbumRow[] = [
  {
    id: ANT,
    section: "albums",
    kind: "album",
    title: "Antarctica",
    count: 4,
    draft: false,
    year: "2024",
    cover: { album: ANT, entry: "1" },
    attention: 1,
    folders: 2,
  },
  {
    id: "studio/clients/lee",
    section: "galleries",
    kind: "gallery",
    title: "Lee",
    count: 2,
    draft: false,
    folders: 0,
  },
  {
    id: BENCH,
    section: "projects",
    kind: "project",
    title: "Bench",
    count: 0,
    draft: false,
    empty: true,
    folders: 0,
  },
];

/** The trip album, with its folders. */
export const TRIP_ALBUM: Album = {
  ...(ALBUMS[0] as AlbumRow),
  attached: [
    { path: "/pics/trip", skip: [], subfolders: true, skipFolders: [], state: "connected" },
    { path: "/drive/trip", skip: [], subfolders: true, skipFolders: [], state: "offline" },
  ],
  siteRule: "3+ stars, not private",
};

/** The routes for the albums, with the trip album's media. */
export const albumRoutes = (): Routes => {
  let dev = false;
  return {
    "GET /mode": () => [200, { dev }],
    "PUT /dev": ({ body }) => {
      dev = (body as { dev: boolean }).dev;
      return [200, { dev }];
    },
    "GET /albums": () => [200, { albums: ALBUMS, problems: [] }],
    "GET /albums/one": ({ query }) => {
      if (query["id"] === ANT) return [200, TRIP_ALBUM];
      const row = ALBUMS.find((a) => a.id === query["id"]);
      return row ? [200, { ...row, attached: [] }] : [400, { error: `${query["id"]} is no album` }];
    },
    "GET /albums/media": ({ query }) =>
      query["id"] === ANT
        ? [200, TRIP_MEDIA]
        : query["id"] === BENCH
          ? [200, { ...TRIP_MEDIA, album: BENCH, pictures: [] }]
          : [400, { error: `${query["id"]} can't be read` }],
    "GET /items": () => [
      200,
      { items: [{ path: ANT, kind: "album", files: 4, draft: false }], galleries: ["lee"] },
    ],
    "GET /jobs": () => [200, []],
    "GET /timeline": () => [200, { files: [], picker: false }],
    "POST /jobs/1/stop": () => [200, { stopped: true }],
  };
};

/** A change to collect: Who gains Ana on one picture. */
export const change = (id: string, title = "Who: add Ana"): Change => ({
  id,
  title,
  set: {},
  add: ["who|Ana"],
  remove: [],
  targets: [{ ref: { files: ["/pics/trip/a.jpg"] }, was: { who: [] } }],
  source: "edit",
});

/** A store that keeps nothing between tests, open on an album when one is given. */
export const testStore = (album?: string): Store => {
  const store = createStore(null);
  if (album !== undefined) store.openAlbum(album);
  return store;
};

/** Renders a part of the page with a store and its own query cache, as main.tsx does. */
export const showWith = (store: Store, page: ReactElement): ReturnType<typeof render> =>
  show(createElement(StoreProvider, { store }, page));

/** A reply's body as plain text, not JSON: what a refused request or a proxy answers. */
export class Plain {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

/** Size reports held back until {@link releaseResizes}, as a browser sends them after layout. */
let held: (() => void)[] | undefined;

/** From now until the test ends, an element's size is reported only on {@link releaseResizes}. */
export const holdResizes = (): void => {
  held = [];
};

/** Reports the sizes held back, as the browser would once it has laid the page out. */
export const releaseResizes = (): void => {
  const now = held ?? [];
  held = [];
  act(() => {
    for (const report of now) report();
  });
};

/** A dialog opened, as jsdom can't. */
function showModal(this: HTMLDialogElement): void {
  this.open = true;
}

/**
 * Stands in for the server and the browser parts jsdom lacks.
 *
 * @returns The calls the page made, in order.
 */
export const fakeBrowser = (routes: Routes): Call[] => {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://127.0.0.1:5180");
    const call: Call = {
      method: init.method ?? "GET",
      path: url.pathname.replace(/^\/_manage\/api/, ""),
      query: Object.fromEntries(url.searchParams),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    const [status, body] = route ? await route(call) : [404, { error: "no such route" }];
    if (body instanceof Plain)
      return new Response(body.text, { status, headers: { "content-type": "text/plain" } });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("EventSource", FakeEvents);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly heard: ResizeObserverCallback;
      off = false;
      constructor(heard: ResizeObserverCallback) {
        this.heard = heard;
      }
      observe(target: Element): void {
        const box = [{ inlineSize: SIZE.width, blockSize: SIZE.height }];
        const report = (): void => {
          if (this.off) return;
          this.heard(
            [
              {
                target,
                contentRect: { ...SIZE, x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0 },
                borderBoxSize: box,
                contentBoxSize: box,
              } as unknown as ResizeObserverEntry,
            ],
            this as unknown as ResizeObserver,
          );
        };
        if (held) held.push(report);
        else report();
      }
      unobserve(): void {}
      disconnect(): void {
        this.off = true;
      }
    },
  );
  const proto = HTMLElement.prototype;
  vi.spyOn(proto, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, ...SIZE }),
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(SIZE.width);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(SIZE.height);
  vi.spyOn(proto, "offsetWidth", "get").mockReturnValue(SIZE.width);
  vi.spyOn(proto, "offsetHeight", "get").mockReturnValue(SIZE.height);
  proto.scrollIntoView = vi.fn<() => void>();
  proto.scrollTo = vi.fn<() => void>() as unknown as typeof proto.scrollTo;
  HTMLDialogElement.prototype.showModal = showModal;
  return calls;
};

/**
 * Renders a part of the page with its own query cache, as main.tsx does, and in StrictMode as
 * the app runs in development: effects run, are cleaned up and run again on mount.
 */
export const show = (page: ReactElement): ReturnType<typeof render> =>
  render(
    createElement(
      StrictMode,
      null,
      createElement(
        QueryClientProvider,
        {
          client: new QueryClient({
            defaultOptions: { queries: { staleTime: Infinity, retry: false } },
          }),
        },
        page,
      ),
    ),
  );

/** Undoes the stand-ins. */
export const tidyPage = (): void => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeEvents.last = undefined;
  held = undefined;
};
