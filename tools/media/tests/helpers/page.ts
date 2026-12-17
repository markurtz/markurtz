// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's page in jsdom: a stand-in server answering the page's calls from a small library, its
 * news stream, and the browser parts jsdom lacks (sizes, ResizeObserver, dialogs, scrolling).
 *
 * @module
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { vi } from "vitest";
import type { JobView, News } from "../../src/app/jobs.ts";
import type { FolderView, Stack } from "../../src/app/scan.ts";
import type { Standing } from "../../src/app/status.ts";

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

/** How the stand-in server answers a call, by method and path ("GET /library"). */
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

const ANT = "studio/albums/antarctica";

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
      standings: [{ to: ANT, status: "blocked", why: ["no alt text"] }],
    }),
    stack("d.jpg", "2024-12-29T09:00:00", { standings: [{ to: ANT, status: "ready" }] }),
    stack("e.jpg", "2024-12-29T10:00:00", { alone: "an export with no original" }),
    stack("f.jpg", undefined),
  ],
  kept: ["broken.jpg: exiftool could not read it"],
  unsure: ["g.jpg and h.jpg may be one picture"],
  absent: [{ to: ANT, name: "gone.jpg" }],
  problems: ["e.jpg: an export with no original"],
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
});

/** The routes for a library with the trip in it. */
export const libraryRoutes = (): Routes => {
  let library = { folders: ["/pics"], timeline: [] as string[], gone: ["/drive"], dev: false };
  return {
    "GET /library": () => [200, library],
    "PUT /library": ({ body }) => {
      const asked = body as { folders: string[]; timeline: string[] };
      if (asked.folders.some((f) => f.includes("bad")))
        return [400, { error: "bad: no such folder" }];
      library = { ...library, ...asked };
      return [200, library];
    },
    "PUT /dev": ({ body }) => {
      library = { ...library, dev: (body as { dev: boolean }).dev };
      return [200, library];
    },
    "POST /pick-folders": () => [200, { paths: ["/picked", "/pics", "/picked/too"] }],
    "GET /tree": () => [
      200,
      [
        {
          root: "/pics",
          folders: [
            { path: "/pics", name: "", files: 0 },
            { path: "/pics/trip", name: "trip", files: 6 },
            { path: "/pics/bad", name: "bad", files: 1 },
          ],
        },
      ],
    ],
    "GET /items": () => [
      200,
      { items: [{ path: ANT, kind: "album", files: 4, draft: false }], galleries: ["lee"] },
    ],
    "GET /folder": ({ query }) =>
      query["path"] === "/pics/trip"
        ? [200, TRIP]
        : [400, { error: `${query["path"]} can't be read` }],
    "GET /jobs": () => [200, []],
    "POST /jobs/1/stop": () => [200, { stopped: true }],
  };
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
      path: url.pathname.replace(/^\/api/, ""),
      query: Object.fromEntries(url.searchParams),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    const [status, body] = route ? await route(call) : [404, { error: "no such route" }];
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
      constructor(heard: ResizeObserverCallback) {
        this.heard = heard;
      }
      observe(target: Element): void {
        const box = [{ inlineSize: SIZE.width, blockSize: SIZE.height }];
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
      }
      unobserve(): void {}
      disconnect(): void {}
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

/** Renders a part of the page with its own query cache, as main.tsx does. */
export const show = (page: ReactElement): ReturnType<typeof render> =>
  render(
    createElement(
      QueryClientProvider,
      {
        client: new QueryClient({
          defaultOptions: { queries: { staleTime: Infinity, retry: false } },
        }),
      },
      page,
    ),
  );

/** Undoes the stand-ins. */
export const tidyPage = (): void => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeEvents.last = undefined;
};
