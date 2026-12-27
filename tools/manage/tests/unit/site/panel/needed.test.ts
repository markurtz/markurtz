// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Needs you's pictures: each page with a folder here says how many pictures are blocked and why,
// judged with its held edits, and how many best guesses wait; galleries and pages with no folder
// are left out.
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import type { Need } from "../../../../src/site/needs.ts";
import { pageLoad } from "../../../helpers/page-load.ts";

const modules = () => import("../../../../src/site/panel/needed.ts");
/** The panel's code as the page has it. */
let panel: Awaited<ReturnType<typeof modules>>;

const NEEDS_PAUSE_MS = 1500;

const ALBUM = "studio/albums/drake";
const PAGE = { album: ALBUM, address: "/studio/albums/drake/", title: "Drake" };

/** A picture with files here, new to the site, with these facts. */
const picture = (id: string, given: Record<string, unknown> = {}): Picture => {
  const facts = { who: [], what: [], scene: [], keywords: [], ...given };
  return {
    id: `/f/${id}`,
    where: "local",
    mark: "new",
    facts,
    stack: { files: [{ file: `/f/${id}`, name: id }], standings: [], sources: [], facts },
  } as unknown as Picture;
};

const FULL = { alt: "Ice", taken: "2024:12:24 10:18:00", zone: "-03:00", town: "Ushuaia" };

/** The albums, each with how many folders it has here. */
let albums = [{ id: ALBUM, folders: 1 }];
let held: unknown[] = [];
let fills: unknown[] = [];
/** The pages with pictures, as the site lists them. */
let served = [PAGE];
/** Whether an album's pictures take a moment to come. */
let slow = false;
/** Whether the guesses can't be read. */
let fillsDown = false;
/** The paths asked for, in order. */
let asked: string[] = [];

beforeEach(async () => {
  panel = await pageLoad(modules);
  albums = [{ id: ALBUM, folders: 1 }];
  held = [];
  fills = [];
  asked = [];
  fillsDown = false;
  served = [PAGE];
  slow = false;
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.replace(/^.*\/_manage\/api/, "");
    asked.push(path);
    if (path.startsWith("/site/needs/pages")) return Response.json(served);
    if (path === "/albums") return Response.json({ albums });
    if (path.startsWith("/held")) return Response.json({ held, carried: [], version: 1 });
    if (path.startsWith("/albums/media")) {
      // Over a wire, each album's answer comes in its own time.
      if (slow) await new Promise((done) => setTimeout(done, 10));
      return Response.json({
        pictures: [
          picture("a.jpg", FULL),
          picture("b.jpg", { ...FULL, alt: undefined }),
          picture("c.jpg", { ...FULL, alt: undefined }),
          picture("d.jpg", { ...FULL, town: undefined }),
          picture("e.jpg", { alt: "Sea" }),
        ],
      });
    }
    if (path.startsWith("/places/fill"))
      return fillsDown
        ? Response.json({ error: "no gazetteer" }, { status: 500 })
        : Response.json({ suggestions: fills });
    return Response.json({ error: "no route" }, { status: 404 });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What Needs you finds as it opens, once it has read every page's pictures. */
const found = async () => {
  const hook = renderHook(() => panel.usePictureNeeds(0));
  await waitFor(() => expect(hook.result.current.reading).toBe(false));
  return hook.result.current.needs ?? [];
};

describe("what the pictures need", { tags: ["smoke"] }, () => {
  test("blocked pictures by what they need, judged with the edits held for them", async () => {
    held = [{ title: "Words of c.jpg", edit: { files: ["/f/c.jpg"], set: { alt: "Seals" } } }];
    expect((await found()).map((n) => [n.kind, n.message, n.row])).toEqual([
      ["blocked", "1 picture · Needs words", "pictures"],
      ["blocked", "1 picture · Needs a time", "pictures"],
    ]);
  });

  test("the best guesses still to check, counted once for the page", async () => {
    // One guessed from a neighbor (to check), one from the track (sure, not counted).
    fills = [
      {
        target: 0,
        set: { country: "Argentina" },
        reasons: [],
        notes: [{ reason: "from a picture 40 min before", facts: ["country"] }],
      },
      {
        target: 1,
        set: { country: "Argentina" },
        reasons: [],
        notes: [{ reason: "from the track at its time", facts: ["country"], sure: true }],
      },
    ];
    const needs = await found();
    expect(needs.filter((n) => n.kind === "guess").map((n) => n.message)).toEqual([
      "1 best guess to check",
    ]);
  });

  test("pictures held back are still said when the guesses can't be read", async () => {
    fillsDown = true;
    const needs = await found();
    expect(needs.map((n) => n.kind)).toContain("blocked");
    expect(needs.map((n) => n.kind)).not.toContain("guess");
  });

  test("only pages with a folder here, never a client gallery", async () => {
    const [away, client] = ["studio/albums/away", "studio/clients/x"];
    served = [PAGE, { ...PAGE, album: away }, { ...PAGE, album: client }];
    albums = [
      { id: ALBUM, folders: 1 },
      { id: away, folders: 0 },
      { id: client, folders: 2 },
    ];
    await found();
    expect(asked.filter((path) => path.startsWith("/albums/media"))).toEqual([
      `/albums/media?${new URLSearchParams({ id: ALBUM })}`,
    ]);
  });

  test("the server's needs and the pictures', page by page, Home first", () => {
    const site = [
      { address: "/b/", title: "B", row: "details", message: "x", kind: "failed" },
      { address: "/", title: "Home", row: "details", message: "y", kind: "held" },
    ] as Need[];
    const pictures = [
      {
        address: "/a/",
        title: "A",
        row: "pictures",
        message: "2 pictures · Needs words",
        kind: "blocked",
      },
      {
        address: "/b/",
        title: "B",
        row: "pictures",
        message: "1 best guess to check",
        kind: "guess",
      },
    ] as const;
    expect(panel.allNeeds(site, pictures).map((n) => [n.address, n.kind])).toEqual([
      ["/", "held"],
      ["/a/", "blocked"],
      ["/b/", "failed"],
      ["/b/", "guess"],
    ]);
  });
});

/** How many times the album's pictures were read. */
const reads = (): number => asked.filter((path) => path.startsWith("/albums/media")).length;

/** Lets React draw what was set, with the clock held still. */
const drawn = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    // oxlint-disable-next-line no-await-in-loop -- one turn of the loop after another
    await new Promise((done) => setImmediate(done));
};

describe("the pictures' needs as the site changes", { tags: ["sanity"] }, () => {
  test("are read at once as the screen opens, then only once the changes have rested", async () => {
    vi.useFakeTimers();
    const hook = renderHook(({ changed }) => panel.usePictureNeeds(changed), {
      initialProps: { changed: 0 },
    });
    expect(hook.result.current.reading).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(hook.result.current.reading).toBe(false);
    expect(hook.result.current.needs?.map((n) => n.kind)).toContain("blocked");
    expect(reads()).toBe(1);
    // A run of writes, each a pause apart that is shorter than the wait: nothing is read yet.
    for (const changed of [1, 2, 3]) {
      hook.rerender({ changed });
      // oxlint-disable-next-line no-await-in-loop -- one write after another, as typing goes
      await act(() => vi.advanceTimersByTimeAsync(NEEDS_PAUSE_MS - 100));
    }
    expect(reads()).toBe(1);
    // Rested: read once for the whole run.
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(reads()).toBe(2);
    // Closed while a read waits: it never starts.
    hook.rerender({ changed: 4 });
    hook.unmount();
    await vi.advanceTimersByTimeAsync(NEEDS_PAUSE_MS);
    expect(reads()).toBe(2);
  });

  test("a later read keeps the list shown until the new one is whole", async () => {
    served = [PAGE, { ...PAGE, address: "/b/", title: "B" }];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    /** How many needs each drawing showed. */
    const shown: number[] = [];
    const hook = renderHook(
      ({ changed }) => {
        const got = panel.usePictureNeeds(changed);
        shown.push(got.needs?.length ?? 0);
        return got;
      },
      { initialProps: { changed: 0 } },
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    const whole = hook.result.current.needs?.length ?? 0;
    expect(whole).toBeGreaterThan(1);
    const from = shown.length;
    hook.rerender({ changed: 1 });
    // Each page's answer is drawn as it comes, as in the browser, not all at the end.
    const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    react.IS_REACT_ACT_ENVIRONMENT = false;
    slow = true;
    try {
      // The first page's pictures are in, the second's still out: what is shown is drawn.
      await vi.advanceTimersByTimeAsync(NEEDS_PAUSE_MS + 10);
      expect(reads()).toBe(4);
      await drawn();
      expect(hook.result.current.reading).toBe(true);
      await vi.advanceTimersByTimeAsync(10);
      await vi.waitFor(() => expect(hook.result.current.reading).toBe(false));
    } finally {
      react.IS_REACT_ACT_ENVIRONMENT = true;
    }
    // Never the first page's alone on the way.
    expect(shown.slice(from).every((n) => n === whole)).toBe(true);
  });

  test("with the tool stopped there are none, and reading is over", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    const hook = renderHook(() => panel.usePictureNeeds(0));
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.reading).toBe(false);
    expect(hook.result.current.needs).toEqual([]);
  });
});
