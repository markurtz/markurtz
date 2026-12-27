// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Pictures row over a stand-in tool: the grid with each picture's states and the filters, a
// picture's details (words, tags, place, cover, off the page), several picked at once, Save edits
// (nothing goes into a photo file before it), Add pictures and Stage; where the focus goes, and
// what outlasts the site's reloads.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AlbumMedia, Change, Picture } from "../../../../src/app/albums/types.ts";
import type { Local } from "../../../../src/app/albums/local.ts";
import type { PageView, Row } from "../../../../src/site/panel/api.ts";
import type { EditorProps, InnerBack } from "../../../../src/site/panel/registry.ts";
import type { Dock } from "../../../../src/site/panel/kit/dock.ts";
import { PICTURE_WORDS } from "../../../../src/site/panel/words.ts";
import { pageLoad } from "../../../helpers/page-load.ts";

/** The panel's modules, as this page loaded them. */
const modules = async () => ({
  ...(await import("../../../../src/site/panel/live.tsx")),
  ...(await import("../../../../src/site/panel/kit/dock.ts")),
  ...(await import("../../../../src/site/panel/pictures.tsx")),
  ...(await import("../../../../src/site/panel/pictures/Add.tsx")),
  ...(await import("../../../../src/site/panel/pictures/Send.tsx")),
  ...(await import("../../../../src/site/panel/pictures/model.ts")),
});
let panel: Awaited<ReturnType<typeof modules>>;

/** The panel opens in a new tab: nothing the one before kept is left. */
const newTab = async (): Promise<void> => {
  sessionStorage.clear();
  panel = await pageLoad(modules);
};

const COPIES_WAIT = 800;

const ALBUM = "studio/albums/drake";

/** Discard edits, and yes to its question. */
const discard = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
  fireEvent.click(
    within(screen.getByRole("group", { name: /^Discard \d+ edits?\?$/ })).getByRole("button", {
      name: "Discard edits",
    }),
  );
};

/** A picture's facts, with these. */
const facts = (more: Record<string, unknown> = {}) =>
  ({ who: [], what: [], scene: [], keywords: [], ...more }) as Picture["facts"];

/** A picture's files here: one, with no standing on any page yet. */
const stackOf = (file: string, more: Record<string, unknown> = {}) =>
  ({
    files: [{ file, name: file.split("/").at(-1) }],
    facts: facts(),
    standings: [],
    sources: [],
    ...more,
  }) as unknown as NonNullable<Picture["stack"]>;

const PICTURES: Picture[] = [
  {
    id: "/f/a.jpg",
    where: "both",
    facts: facts({
      alt: "Ice",
      who: ["People|Ana"],
      town: "Ushuaia",
      country: "Argentina",
      lat: -54.8,
      lon: -68.3,
    }),
    stack: stackOf("/f/a.jpg"),
    standing: { state: "on", ticked: true },
    cloud: {
      ref: { album: ALBUM, entry: "1" },
      name: "a.jpg",
      kind: "image",
      preview: "data:image/webp;base64,AA",
    },
  },
  {
    id: "/f/b.jpg",
    where: "local",
    mark: "new",
    facts: facts(),
    stack: stackOf("/f/b.jpg"),
    standing: { state: "up", ticked: true },
  },
  {
    id: `${ALBUM}#2`,
    where: "cloud",
    facts: facts({ alt: "Sea" }),
    cloud: { ref: { album: ALBUM, entry: "2" }, name: "c.jpg", kind: "image", draft: true },
    standing: { state: "on", ticked: true },
  },
  {
    id: "/f/d.jpg",
    where: "local",
    facts: facts({ alt: "Rock" }),
    stack: stackOf("/f/d.jpg", { standings: [{ to: ALBUM, status: "not selected" }] }),
    standing: { state: "off", ticked: false, off: "unticked" },
  },
  {
    id: `${ALBUM}#gone`,
    where: "cloud",
    facts: facts({ alt: "Gone" }),
    standing: { state: "on", ticked: true },
  },
] as unknown as Picture[];

const MEDIA = {
  album: ALBUM,
  ticked: { stamp: "t1" },
  pictures: PICTURES,
  absent: [],
  offline: [],
  problems: [],
  unsure: [],
  duplicates: [],
  counts: { all: 5, ticked: 3 },
  skipped: { count: 0, names: [] },
} as unknown as AlbumMedia;

const LOCAL: Local = {
  albums: {
    [ALBUM]: [{ path: "/f" }, { path: "/g" }],
  },
  timeline: [],
};

const SYNC = (more: Record<string, unknown> = {}) => ({
  album: ALBUM,
  host: "h",
  send: [{}],
  update: [{}, {}],
  remove: [],
  writeBack: [],
  parts: [
    { kind: "item", path: ALBUM, leftOut: 4 },
    { kind: "gallery", path: "g" },
  ],
  offline: [],
  ...more,
});

/** The stand-in tool: its answers, and the calls it heard with their bodies. */
interface Tool {
  media: AlbumMedia | { error: string };
  paths: string[];
  sync: unknown;
  fail: Set<string>;
  calls: { at: string; body?: unknown }[];
  changes: unknown[];
  waiting: unknown[];
  /** The numbers of the page's pictures whose web copies wait for Publish. */
  staged: number[];
  local: Local;
  wrote: unknown;
  fill: unknown[];
  /** Why each location history file the fill couldn't read wasn't used. */
  unread?: string[];
  /** How many edits a write says the tool passed over. */
  passed?: { passed: number };
  /** How many tick writes the album's list refuses as changed elsewhere first. */
  tickConflict: number;
  /** The edits held for Publish, as this machine keeps them. */
  disk: { held: unknown; carried: unknown; version?: string };
  /** What the site answers a run of its own edits with. */
  ran: unknown;
  /** What a read of the edits held waits for before it answers, with what it read at the start. */
  late: Promise<void> | null;
}
let tool: Tool;
/** Whether each write of the edits held asked to outlive its page. */
let keepalives: boolean[] = [];

beforeEach(async () => {
  await newTab();
  keepalives = [];
  // What measures itself (the list's width, the time table's headers) is told nothing here.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  tool = {
    media: MEDIA,
    paths: ["/new"],
    sync: SYNC(),
    fail: new Set(),
    calls: [],
    changes: [{ file: "/f/a.jpg", field: "alt", from: "Ice", to: "Pack ice" }],
    waiting: [],
    staged: [],
    local: LOCAL,
    wrote: { written: 1, failed: [] },
    fill: [],
    tickConflict: 0,
    disk: { held: [], carried: [] },
    late: null,
    ran: { failed: [] },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "").split("?")[0] as string;
    const at = `${init?.method ?? "GET"} ${path}`;
    tool.calls.push({ at, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (at === "PUT /held") keepalives.push(init?.keepalive === true);
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    if (path === "/held") {
      if (init?.method === "PUT") {
        const { held, carried, over } = JSON.parse(String(init.body)) as Tool["disk"] & {
          over: string;
        };
        if (over !== (tool.disk.version ?? "")) return Response.json(tool.disk, { status: 409 });
        tool.disk = { held, carried, version: `v${tool.calls.length}` };
        return Response.json({ kept: true, version: tool.disk.version, ...tool.passed });
      }
      const read = tool.disk;
      await tool.late;
      return Response.json(read);
    }
    if (path === "/albums/ticked") {
      if (tool.tickConflict > 0) {
        tool.tickConflict -= 1;
        return Response.json({ stamp: "t2", ticked: [] }, { status: 409 });
      }
      return Response.json({ stamp: "t3" });
    }
    if (path === "/albums/media")
      return "error" in tool.media
        ? Response.json(tool.media, { status: 500 })
        : Response.json(tool.media);
    if (path === "/local") return Response.json({ local: tool.local, stamp: "s" });
    if (path === "/edits") return Response.json({ id: "e1", changes: tool.changes });
    if (path === "/previews/e1/run") return Response.json({ done: tool.wrote });
    if (path.endsWith("/life"))
      return Response.json({
        pictures: [{ n: 1, address: "/", title: "Home", as: "card", where: "home/01" }],
      });
    // The panel's one count of changes is read again as tags and settings change.
    if (path === "/site/changes")
      return Response.json({
        changes: [],
        failed: [],
        warnings: [],
        clashes: [],
        code: false,
        dev: true,
        staged: 0,
        held: [],
      });
    if (path === "/places/fill")
      return Response.json({ suggestions: tool.fill, gaps: [], unread: tool.unread });
    if (path === "/places/path") return Response.json({ points: [] });
    if (path === "/places/search")
      return Response.json({
        places: [{ kind: "town", name: "Ushuaia", country: "Argentina", lat: -54.8, lon: -68.3 }],
      });
    if (path === "/pick-folders") return Response.json({ paths: tool.paths });
    if (path === "/cloud-edit/waiting") return Response.json(tool.waiting);
    if (path === "/site/staged") return Response.json({ numbers: tool.staged });
    if (path === "/album-sync/preview") return Response.json({ id: "c1", sync: tool.sync });
    if (path === "/cloud-edit/preview")
      return Response.json({
        id: "ce1",
        pictures: [{ entry: "2", name: "c.jpg", changes: [{ field: "alt", from: "", to: "Ice" }] }],
      });
    if (path === "/previews/ce1/run") return Response.json({ done: tool.ran });
    return Response.json({});
  });
});

afterEach(async () => {
  cleanup();
  // Edits just kept for Publish have the panel's count of changes read again: let that read end
  // while the tool still answers.
  await new Promise((r) => setTimeout(r, 20));
  vi.unstubAllGlobals();
});

const PAGE = { address: `/${ALBUM}/`, folder: ALBUM, stamp: "p1" } as PageView;

/** Draws the row with these covers. */
/** The panel's read of the page again, as the row's editor asks for it. */
const reread = vi.fn<() => void>();

const draw = (covers: number[] = [1], page: PageView = PAGE, dock: Dock = "panel") => {
  const save = vi.fn<(edits: readonly unknown[]) => void>();
  const go = vi.fn<(to: unknown) => void>();
  reread.mockClear();
  const row: Row = { id: "pictures", kind: "pictures", text: "", count: 4, covers };
  render(
    createElement(
      panel.DockContext.Provider,
      { value: dock },
      createElement(Framed, { page, row, save, go }),
    ),
  );
  return { save, go };
};

/** The row's editor as the panel draws it: the panel's one Back steps out of its own screens. */
const Framed = (props: Pick<EditorProps, "page" | "row" | "save" | "go">) => {
  const [inner, setInner] = useState<InnerBack>();
  return createElement(
    "div",
    null,
    inner
      ? createElement(
          "button",
          { type: "button", "aria-label": `Back to ${inner.to}`, onClick: inner.back },
          "Back",
        )
      : null,
    createElement(panel.Pictures, {
      ...props,
      again: reread,
      typing: undefined,
      onTyping: () => undefined,
      inner: setInner,
    }),
  );
};

/** What the tool heard at a route, last first. */
const heard = (at: string) => tool.calls.filter((c) => c.at === at).toReversed();

/** The names of the pictures shown, by their Open buttons. */
const shown = () => screen.getAllByRole("button", { name: /^Open / }).map((b) => b.title);

/** The stage's views. */
const views = () => screen.getByRole("radiogroup", { name: "View" });

/** Waits for the workspace's views. */
const grid = () => screen.findByRole("toolbar", { name: "View" });

/** The element with the focus, by its role and name. */
const focused = (role: string, name: string | RegExp) =>
  waitFor(() => expect(document.activeElement).toBe(screen.getByRole(role, { name })));

/** The site reloads, as it does after a write of a page file: the row is drawn again. */
const reload = async (covers: number[] = [1]) => {
  cleanup();
  panel = await pageLoad(modules);
  return draw(covers);
};

/** Lets the reads a write set off answer: the pictures and the site's edits waiting. */
const idle = () => act(() => new Promise((r) => setTimeout(r, 20)));

/** A picture's row, by its name. */
const rowOf = (name: string) =>
  (screen.getByRole("button", { name: `Open ${name}` }).closest("li, tr") as HTMLElement) ?? null;

/** The tag picker's options, as they read. */
const options = () => screen.getAllByRole("option").map((o) => o.textContent);

/** The row the tag menus are tried on. */
const rowA = () => rowOf("a.jpg");

/** A tag's or keyword's menu, opened from its chip in that row. */
const menuOf = (name: string) => {
  fireEvent.click(within(rowA()).getByRole("button", { name }));
  return within(screen.getByRole("dialog"));
};

/** The tag picker's box, opened from a row's Add button. */
const picker = (name: string): HTMLInputElement => {
  fireEvent.click(within(rowOf(name)).getByRole("button", { name: `Add a tag to ${name}` }));
  return screen.getByRole("combobox", { name: `Add a tag to ${name}` }) as HTMLInputElement;
};

/** Sets a picture's words from its row: they wait for Publish. */
const wordsOf = (name: string, value: string) => {
  const box = screen.getByLabelText(`Words for ${name}`);
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};

/** A picture's tick. */
const tick = (name: string) =>
  screen.getByRole("checkbox", { name: `${name} goes on the site` }) as HTMLInputElement;

/** The group heads shown, by their titles. */
const heads = () =>
  [...document.querySelectorAll(".pw-group")].map((g) => g.getAttribute("aria-label"));

/** A stage's button on the strip, by its name. */
const stage = (name: "Choose" | "Fill in" | "Check") =>
  within(screen.getByRole("navigation", { name: "Stages" })).getByRole("button", {
    name: new RegExp(`^${name}: `),
  });

/** Opens a stage. */
const toStage = (name: "Choose" | "Fill in" | "Check") => fireEvent.click(stage(name));

/** Draws the row opened on a stage, as the panel keeps it. */
const drawIn = (at: "choose" | "fill" | "check", ...args: Parameters<typeof draw>) => {
  panel.keep(ALBUM, (k) => ({ ...k, stage: at }));
  return draw(...args);
};

/** When a picture was taken, as its line in Choose's list says it. */
const whenOf = (name: string): string =>
  [...rowOf(name).querySelectorAll(".pw-row-top > small")].at(-1)?.textContent ?? "";

/** The words of the choice a filter's menu shows as picked. */
const picked = (label: string): string => {
  const menu = screen.getByLabelText(label) as HTMLSelectElement;
  return menu.selectedOptions[0]?.textContent ?? "";
};

/** Draws a client gallery, on the stage given. */
const gallery = (at: "choose" | "fill" | "check" = "fill") => {
  panel.keep("studio/clients/lee", (k) => ({ ...k, stage: at }));
  return render(
    createElement(panel.PictureGrid, {
      album: "studio/clients/lee",
      stamp: "s",
      covers: [],
      send: true,
    }),
  );
};

/** Selects a picture's row by a click on it: alone, ⌘ for one more, ⇧ for a run. */
const select = (name: string, how: "alone" | "add" | "range" = "alone") =>
  fireEvent.click(rowOf(name), { metaKey: how === "add", shiftKey: how === "range" });

/** Picks one of Fill in's filters. */
const showFill = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));

describe("the workspace", { tags: ["smoke"] }, () => {
  test("three stages with their counts; Choose shows what a tick needs, Fill in the rest", async () => {
    draw();
    expect(screen.getByText("Reading the pictures…")).toBeTruthy();
    await grid();
    const stages = screen.getByRole("navigation", { name: "Stages" });
    expect(
      within(stages)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Choose: 4 ticked", "Fill in: 4 need you", "Check: Nothing new"]);
    expect(stage("Choose").getAttribute("aria-current")).toBe("step");
    // Ticked as the album's list has them; where each lives.
    expect(["a.jpg", "b.jpg", "c.jpg", "d.jpg", "gone"].map((n) => tick(n).checked)).toEqual([
      true,
      true,
      true,
      false,
      true,
    ]);
    expect(
      within(rowOf("a.jpg")).getByRole("button", { name: "On this Mac and the site" }),
    ).toBeTruthy();
    expect(within(rowOf("b.jpg")).getByRole("button", { name: "On this Mac only" })).toBeTruthy();
    expect(within(rowOf("c.jpg")).getByRole("button", { name: "On the site only" })).toBeTruthy();
    // Choose changes ticks alone: no words, places or what a picture needs.
    expect(screen.queryByLabelText("Words for a.jpg")).toBeNull();
    expect(within(rowOf("b.jpg")).queryByText(/^Needs/)).toBeNull();
    // Its own file's thumbnail, else the site's copy, over the blurred preview.
    const imgs = [...document.querySelectorAll(".pw-thumb img")].map((i) => i.getAttribute("src"));
    expect(imgs).toContain("/_manage/api/thumb?file=%2Ff%2Fa.jpg&size=thumb");
    expect(imgs).toContain(`/_manage/api/albums/thumb?album=${encodeURIComponent(ALBUM)}&entry=2`);
    fireEvent.error(document.querySelector(".pw-thumb img") as Element);
    // A stage of its own: Fill in has no Folders, Choose has.
    expect(screen.getByRole("button", { name: "Folders" })).toBeTruthy();
    toStage("Fill in");
    expect(screen.queryByRole("button", { name: "Folders" })).toBeNull();
    expect(stage("Fill in").getAttribute("aria-current")).toBe("step");
    // Fill in: the ticked pictures alone, each with what it needs.
    expect(screen.queryByLabelText("Words for d.jpg")).toBeNull();
    // At a glance a few words; the reasons whole are on the hover.
    expect(within(rowOf("b.jpg")).getByText("Needs a time +1")).toBeTruthy();
    expect(
      within(rowOf("b.jpg")).getByRole("button", { name: /Needs a time and words/ }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Words for b.jpg").hasAttribute("data-need")).toBe(true);
    expect(screen.getByLabelText("Words for a.jpg").hasAttribute("data-need")).toBe(false);
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Ice");
    expect(within(rowOf("a.jpg")).getByText("Ushuaia, Argentina · 54.8°S 68.3°W")).toBeTruthy();
    expect(within(rowOf("a.jpg")).getByText("Ana")).toBeTruthy();
  });

  test("none yet; a drive not plugged in; pictures that can't be read", async () => {
    tool.media = { ...MEDIA, pictures: [], offline: ["/Volumes/Card"] };
    draw();
    await grid();
    expect(screen.getByText("No pictures yet. Folders attaches one of yours.")).toBeTruthy();
    expect(screen.getByText("Not plugged in: /Volumes/Card")).toBeTruthy();
    cleanup();
    tool.media = { error: "no record" };
    draw();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The pictures can't be read: no record",
    );
  });

  test("a post's folder is its page path less its month", () => {
    expect(panel.albumOf("blog/posts/2023-03-a-post")).toBe("blog/posts/a-post");
    expect(panel.albumOf(ALBUM)).toBe(ALBUM);
    expect(panel.albumOf("")).toBe("home");
  });

  test("storage that can't be kept: the workspace works on, for this page's life", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("no");
      },
      setItem: () => {
        throw new Error("no");
      },
      clear: () => {
        throw new Error("no");
      },
    });
    panel = await pageLoad(modules);
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    expect(await screen.findByText("Words of a.jpg: saved for Publish")).toBeTruthy();
  });
});

/** The words the machine keeps, as the last write left them. */
const kept = () => (tool.disk.held as { title: string }[]).map((h) => h.title);

/** An edit a tab made, as it keeps one. */
const MINE = { title: "Words of b.jpg", edit: { files: ["/f/b.jpg"], set: { alt: "Seal" } } };
/** Where a tab keeps the edits it hasn't seen the machine keep. */
const pendingKey = `manage.pending.${ALBUM}`;
/** The edits the tab keeps itself, by their words. */
const pending = () =>
  (
    JSON.parse(sessionStorage.getItem(pendingKey) ?? '{"held":[]}') as {
      held: { title: string }[];
    }
  ).held.map((h) => h.title);
/** How many times the edits held were read from the machine. */
const reads = () => tool.calls.filter((c) => c.at === "GET /held").length;
/** The tab comes to the front, or is told it did. */
const front = () => act(() => document.dispatchEvent(new Event("visibilitychange")));

/** An edit of the same picture for each letter. */
const edits = (titles: string) =>
  [...titles].map((title) => ({ title, edit: { files: ["/f/a.jpg"], set: { alt: title } } }));

describe("the edits waiting, kept on this Mac", { tags: ["smoke"] }, () => {
  test("asking what an album's web copies carry reads its edits, where they aren't read yet", async () => {
    const before = reads();
    expect(panel.carriedFor("studio/albums/never-opened")).toEqual([]);
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  test("outlast a closed tab, show in another, and go once discarded", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    // The tab is closed and another opened: nothing of the first tab's own is left.
    cleanup();
    await newTab();
    drawIn("fill");
    await grid();
    await waitFor(() =>
      expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Pack ice"),
    );
    // Another tab changed them meanwhile: this one reads them again as it comes to the front.
    tool.disk = { held: [], carried: [] };
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Ice"),
    );
    // Sent to the back, it reads nothing.
    const before = reads();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(reads()).toBe(before);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    // Words typed while the read is out stand over what it brings back.
    tool.disk = { held: [], carried: [] };
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      wordsOf("a.jpg", "Brash ice");
    });
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Brash ice");
  });

  test("a read that comes late keeps both the machine's edits and this tab's", async () => {
    tool.disk = {
      held: [{ title: "Words of b.jpg", edit: { files: ["/f/b.jpg"], set: { alt: "Seal" } } }],
      carried: [],
    };
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(kept()).toEqual(["Words of b.jpg", "Words of a.jpg"]));
  });

  test("two windows on one album: neither writes over the other's edits", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    // Another window, never brought to the front here, adds its own words over what it read.
    const other = { title: "Words of b.jpg", edit: { files: ["/f/b.jpg"], set: { alt: "Seal" } } };
    tool.disk = { held: [...(tool.disk.held as unknown[]), other], carried: [], version: "theirs" };
    // This one changes its words: refused as made over an older copy, joined, written again.
    wordsOf("a.jpg", "Sea ice");
    await waitFor(() =>
      expect(kept()).toEqual(["Words of a.jpg", "Words of b.jpg", "Words of a.jpg"]),
    );
    expect(JSON.stringify(tool.disk.held)).toContain("Sea ice");
    expect(JSON.stringify(tool.disk.held)).toContain("Seal");
    expect(tool.calls.filter((c) => c.at === "PUT /held").length).toBeGreaterThanOrEqual(3);
  });

  test.each([
    // What this tab took away goes, what it added comes in, the rest stays.
    { read: "ab", mine: "bc", theirs: "abz", kept: "bzc" },
    // What the machine already has of this tab's isn't added twice.
    { read: "a", mine: "ab", theirs: "ab", kept: "ab" },
    // Words set to a, then b, then a again stay last, beside another tab's c.
    { read: "a", mine: "aba", theirs: "ac", kept: "acba" },
    // One of two the same taken away takes one away.
    { read: "aa", mine: "a", theirs: "aac", kept: "ac" },
  ])("$read made $mine here and $theirs elsewhere is kept as $kept", async (tabs) => {
    tool.disk = { held: edits(tabs.read), carried: [], version: "first" };
    await panel.loadHeld(ALBUM);
    tool.disk = { held: edits(tabs.theirs), carried: [], version: "theirs" };
    panel.keep(ALBUM, (k) => ({ ...k, held: edits(tabs.mine) }));
    await waitFor(() => expect(kept()?.join("")).toBe(tabs.kept));
  });

  test("a tab's edits the machine never had are joined to what it keeps now, at the next load", async () => {
    const mine = { title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } };
    const theirs = { title: "Words of b.jpg", edit: { files: ["/f/b.jpg"], set: { alt: "Seal" } } };
    // This tab kept its words, then closed before the machine had them; another tab wrote since.
    sessionStorage.setItem(
      `manage.pending.${ALBUM}`,
      JSON.stringify({ base: { held: [], carried: [], version: "" }, held: [mine], carried: [] }),
    );
    tool.disk = { held: [theirs], carried: [], version: "theirs" };
    draw();
    await grid();
    await waitFor(() => expect(kept()).toEqual(["Words of b.jpg", "Words of a.jpg"]));
    await waitFor(() => expect(sessionStorage.getItem(`manage.pending.${ALBUM}`)).toBeNull());
  });

  test("a read as the tab comes back never undoes a change made while it was asked", async () => {
    drawIn("fill");
    await grid();
    const before = reads();
    // Hidden: nothing is read.
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(reads()).toBe(before);
    hidden.mockRestore();
    // Back in front, and words typed before the machine answers: they stand.
    tool.disk = { held: [], carried: [], version: "" };
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    expect(reads()).toBe(before + 1);
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Pack ice");
  });

  test("a machine that refuses them says so", async () => {
    tool.fail.add("PUT /held");
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    expect(await screen.findByText("Edits not kept on this Mac: PUT /held refused")).toBeTruthy();
  });

  test("an edit the machine can't read is said, once for as many", async () => {
    tool.passed = { passed: 1 };
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    const said = "1 edit not kept on this Mac: the Site manager can't read it";
    expect(await screen.findByText(said)).toBeTruthy();
    tool.passed = { passed: 2 };
    wordsOf("a.jpg", "Pack ice, blue");
    expect(
      await screen.findByText("2 edits not kept on this Mac: the Site manager can't read them"),
    ).toBeTruthy();
  });

  test("a ticked list started again, and history that can't be read, are said", async () => {
    tool.media = { ...MEDIA, ticked: { stamp: "t1", restarted: true } };
    tool.unread = ["couldn't read Timeline.json"];
    drawIn("fill");
    await grid();
    expect(
      await screen.findByText("Location history not used: couldn't read Timeline.json"),
    ).toBeTruthy();
    toStage("Choose");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The list of ticked pictures couldn't be read",
    );
  });

  test("everything that asks at once shares one read, so none comes back older", async () => {
    // A reload while a save was unfinished: the tab still has what the machine never got.
    sessionStorage.setItem(
      pendingKey,
      JSON.stringify({ base: { held: [], carried: [], version: "" }, held: [MINE], carried: [] }),
    );
    const { promise, resolve: answer } = Promise.withResolvers<void>();
    tool.late = promise;
    draw();
    // More of the page asks while the first read is out, as each section card does.
    await act(async () => {
      void panel.loadHeld(ALBUM);
      void panel.loadHeld(ALBUM);
    });
    expect(reads()).toBe(1);
    answer();
    tool.late = null;
    await grid();
    await waitFor(() => expect(kept()).toEqual(["Words of b.jpg"]));
    await waitFor(() => expect(sessionStorage.getItem(pendingKey)).toBeNull());
    // Read again with nothing changed since: the tab's edits are still the machine's.
    await act(() => panel.loadHeld(ALBUM));
    expect(kept()).toEqual(["Words of b.jpg"]);
    expect(panel.heldFor(ALBUM).map((h) => h.title)).toEqual(["Words of b.jpg"]);
  });

  test("a first read that fails loses nothing: the tab keeps its edits until the machine answers", async () => {
    sessionStorage.setItem(
      pendingKey,
      JSON.stringify({ base: { held: [], carried: [], version: "" }, held: [MINE], carried: [] }),
    );
    tool.fail.add("GET /held");
    drawIn("fill");
    await grid();
    // What the tab kept before shows at once, and words typed now join it in the tab.
    await waitFor(() =>
      expect((screen.getByLabelText("Words for b.jpg") as HTMLInputElement).value).toBe("Seal"),
    );
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(pending()).toEqual(["Words of b.jpg", "Words of a.jpg"]));
    expect(kept()).toEqual([]);
    // A reload before the machine could be read: both are still the tab's.
    await reload();
    await waitFor(() => expect(panel.heldFor(ALBUM)).toHaveLength(2));
    // The machine answers once the tab is back in front: it gets both, and the tab lets go.
    tool.fail.delete("GET /held");
    front();
    await waitFor(() => expect(kept()).toEqual(["Words of b.jpg", "Words of a.jpg"]));
    await waitFor(() => expect(sessionStorage.getItem(pendingKey)).toBeNull());
  });

  test("a save that failed is not undone by the next read, and is made again", async () => {
    drawIn("fill");
    await grid();
    tool.fail.add("PUT /held");
    wordsOf("a.jpg", "Pack ice");
    expect(await screen.findByText("Edits not kept on this Mac: PUT /held refused")).toBeTruthy();
    expect(pending()).toEqual(["Words of a.jpg"]);
    // The tab comes back to the front: the machine still has none, and the tab's words stand.
    tool.fail.delete("PUT /held");
    front();
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Pack ice");
    await waitFor(() => expect(sessionStorage.getItem(pendingKey)).toBeNull());
  });

  test("a save that failed is made again as the tab is left", async () => {
    drawIn("fill");
    await grid();
    tool.fail.add("PUT /held");
    wordsOf("a.jpg", "Pack ice");
    expect(await screen.findByText("Edits not kept on this Mac: PUT /held refused")).toBeTruthy();
    tool.fail.delete("PUT /held");
    const before = reads();
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => globalThis.dispatchEvent(new Event("pagehide")));
    hidden.mockRestore();
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    expect(reads()).toBe(before);
    // A write small enough is let outlive its page.
    expect(keepalives.at(-1)).toBe(true);
  });

  test("a read this tab's own write overtook is made again, not laid over the tab's edits", async () => {
    drawIn("fill");
    await grid();
    const { promise, resolve: answer } = Promise.withResolvers<void>();
    tool.late = promise;
    const before = reads();
    // The read sees the machine with nothing; the tab's words are written while it is out.
    front();
    tool.late = null;
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(kept()).toEqual(["Words of a.jpg"]));
    await act(async () => answer());
    await waitFor(() => expect(reads()).toBe(before + 2));
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Pack ice");
    expect(kept()).toEqual(["Words of a.jpg"]);
  });
});

describe("the bar", { tags: ["smoke"] }, () => {
  test("Fill in filters by what each needs; Choose by tick, tag, camera and folder; a search", async () => {
    drawIn("fill");
    await grid();
    expect(shown()).toEqual(["a.jpg", "b.jpg", "c.jpg", "gone"]);
    showFill(/^Needs you/);
    expect(shown()).toEqual(["a.jpg", "b.jpg", "c.jpg", "gone"]);
    showFill(/^Done/);
    expect(screen.getByText("None match. Clear filters to see every picture.")).toBeTruthy();
    // The words' own button puts every ticked picture back.
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(shown()).toEqual(["a.jpg", "b.jpg", "c.jpg", "gone"]);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    showFill(/^Done/);
    showFill(/^All/);
    // A search, by name or words; Escape clears it.
    const search = screen.getByRole("searchbox", { name: "Search pictures" });
    fireEvent.change(search, { target: { value: "sea" } });
    expect(shown()).toEqual(["c.jpg"]);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(shown()).toHaveLength(4);
    // The bar is kept across the site's reload.
    showFill(/^Needs you/);
    await reload();
    await grid();
    expect((screen.getByRole("radio", { name: /^Needs you/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    // Choose: by tick, by tag.
    toStage("Choose");
    fireEvent.click(screen.getByRole("radio", { name: /^Not ticked/ }));
    expect(shown()).toEqual(["d.jpg"]);
    fireEvent.click(screen.getByRole("radio", { name: /^All/ }));
    fireEvent.change(screen.getByLabelText("People"), { target: { value: "who|People|Ana" } });
    expect(shown()).toEqual(["a.jpg"]);
    fireEvent.change(screen.getByLabelText("People"), { target: { value: "" } });
    expect(shown()).toHaveLength(5);
  });

  test("each stage's views: Grid and List in Choose; List and Time and place in Fill in", async () => {
    draw();
    await grid();
    expect(document.querySelectorAll(".pw-tile")).toHaveLength(5);
    // The cover wears its star in the grid and in the list alike.
    expect(document.querySelectorAll(".pw-tile-cover")).toHaveLength(1);
    fireEvent.click(within(views()).getByRole("radio", { name: "List" }));
    expect(document.querySelectorAll(".pw-tile")).toHaveLength(0);
    expect(document.querySelectorAll(".pw-line-cover")).toHaveLength(1);
    // Choose's List ticks a row as its Grid ticks a tile.
    fireEvent.click(tick("d.jpg"));
    await waitFor(() => expect(heard("POST /albums/ticked")).toHaveLength(1));
    // The page is read again, for its own count of its pictures.
    await waitFor(() => expect(reread).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Open d.jpg" }));
    expect(await screen.findByRole("region", { name: "d.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    toStage("Fill in");
    expect(within(views()).queryByRole("radio", { name: "Grid" })).toBeNull();
    fireEvent.click(within(views()).getByRole("radio", { name: "Time and place" }));
    const group = screen.getByRole("button", { name: "Group by" }) as HTMLButtonElement;
    expect(group.disabled).toBe(true);
    expect(group.title).toBe("Time and place has a column per camera, with time going down");
    fireEvent.click(within(views()).getByRole("radio", { name: "List" }));
    expect((screen.getByRole("button", { name: "Group by" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    await idle();
  });

  test("grouped by place, then by none; sorted by name", async () => {
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Group by" }));
    fireEvent.click(screen.getByRole("radio", { name: "Place" }));
    expect(heads()).toContain("No place");
    expect(heads().some((h) => h?.startsWith("Ushuaia"))).toBe(true);
    // A group is selected whole from its head.
    fireEvent.click(screen.getByRole("checkbox", { name: "Select No place" }));
    expect(screen.getByRole("region", { name: /selected$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Group by" }));
    fireEvent.click(screen.getByRole("radio", { name: "None" }));
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(screen.getByRole("radio", { name: "Name" }));
    expect(screen.getAllByRole("button", { name: /^Open / }).map((b) => b.title)).toEqual([
      "a.jpg",
      "b.jpg",
      "c.jpg",
      "gone",
    ]);
  });
});

describe("filling in", { tags: ["smoke"] }, () => {
  test("words and tags wait for Publish; nothing goes into a file before it", async () => {
    drawIn("fill");
    await grid();
    const box = screen.getByLabelText("Words for a.jpg") as HTMLInputElement;
    // The first Escape puts the words back as they were.
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Oops" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("Ice");
    wordsOf("a.jpg", " Pack ice ");
    expect(await screen.findByText("Words of a.jpg: saved for Publish")).toBeTruthy();
    expect(box.value).toBe("Pack ice");
    // The same words again hold nothing new.
    wordsOf("a.jpg", "Pack ice");
    // Tags: one taken off, one added with its group typed in front.
    fireEvent.click(within(rowOf("a.jpg")).getByRole("button", { name: "Tag Ana" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Who › People › Ana" })).getByRole("button", {
        name: "Remove",
      }),
    );
    expect(within(rowOf("a.jpg")).queryByText("Ana")).toBeNull();
    const tag = picker("a.jpg");
    fireEvent.change(tag, { target: { value: "Scene: Glacier" } });
    expect(screen.getByRole("option", { name: "New tag Scene › Glacier" })).toBeTruthy();
    // Enter that ends a composed word picks the word, adding nothing.
    fireEvent.keyDown(tag, { key: "Enter", isComposing: true });
    expect(within(rowOf("a.jpg")).queryByText("Glacier")).toBeNull();
    fireEvent.keyDown(tag, { key: "Enter" });
    expect(within(rowOf("a.jpg")).getByText("Glacier")).toBeTruthy();
    expect(heard("POST /edits")).toHaveLength(0);
    expect(heard("POST /previews/e1/run")).toHaveLength(0);
    expect(stage("Check").getAttribute("aria-label")).toBe("Check: Nothing new");
    // The site reloads: the edits still wait.
    await reload();
    await grid();
    expect((screen.getByLabelText("Words for a.jpg") as HTMLInputElement).value).toBe("Pack ice");
    toStage("Check");
    expect(screen.getByText("3 edits to write into 1 file")).toBeTruthy();
    // Save originals only: each file's change shown first, then one press writes them all.
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    await focused("heading", "Save edits");
    // Grouped by what changes, each file's change under it.
    expect(await screen.findByText("Alt text set on 1 file")).toBeTruthy();
    expect(screen.getByText("a.jpg: Ice → Pack ice")).toBeTruthy();
    expect(heard("POST /edits")[0]?.body).toEqual({
      title: "3 edits to pictures",
      edits: [
        { files: ["/f/a.jpg"], set: { alt: "Pack ice" } },
        { files: ["/f/a.jpg"], remove: ["who|People|Ana"] },
        { files: ["/f/a.jpg"], add: ["scene|Glacier"] },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Write into 1 file" }));
    expect(await screen.findByText("Written into 1 photo file.")).toBeTruthy();
    expect(heard("POST /previews/e1/run")).toHaveLength(1);
    expect(screen.getByText("No edits waiting")).toBeTruthy();
    // The web copies follow the files.
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(1), {
      timeout: COPIES_WAIT * 8,
    });
  });

  test("Check has no Publish: Save originals only, or Discard edits, asked once more", async () => {
    drawIn("fill");
    await grid();
    toStage("Check");
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    // Nothing to write: Save originals only is off.
    expect(
      (screen.getByRole("button", { name: "Save originals only" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText("No edits waiting")).toBeTruthy();
    toStage("Fill in");
    wordsOf("a.jpg", "Berg");
    toStage("Check");
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
    // Asked first: Keep leaves the edits, focus back on Discard edits.
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    // The question opens on its safe answer.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Discard edits" }));
    discard();
    expect(await screen.findByText("Edits discarded")).toBeTruthy();
    expect(screen.getByText("No edits waiting")).toBeTruthy();
  });

  test("Check says what goes up, what is blocked and what leaves; Fill in opens on the blocked", async () => {
    tool.media = {
      ...MEDIA,
      pictures: [
        ...PICTURES,
        {
          ...(PICTURES[0] as Picture),
          id: "/f/e.jpg",
          mark: "leaving",
          stack: stackOf("/f/e.jpg"),
          standing: { state: "off", ticked: false, off: "leaving" },
        },
        {
          ...(PICTURES[0] as Picture),
          id: "/f/n.jpg",
          where: "local",
          mark: "new",
          facts: facts({
            alt: "Seal",
            town: "Ushuaia",
            taken: "2024-01-02T10:00:00-03:00",
            zone: "-03:00",
          }),
          stack: stackOf("/f/n.jpg"),
          standing: { state: "up", ticked: true },
        },
        { ...(PICTURES[1] as Picture), id: "/f/m.jpg", stack: stackOf("/f/m.jpg") },
      ],
    } as AlbumMedia;
    drawIn("check");
    await screen.findByRole("region", { name: "Check" });
    const goes = screen.getByRole("region", { name: "Goes up" });
    expect(within(goes).getByText("1 picture")).toBeTruthy();
    const leaves = screen.getByRole("region", { name: "Leaves the site" });
    expect(within(leaves).getByText("e.jpg")).toBeTruthy();
    const blocked = screen.getByRole("region", { name: "Blocked" });
    expect(within(blocked).getByText("2 pictures, off the site until filled in")).toBeTruthy();
    // Fill in all: Fill in opens on what needs you, and the filter clears as it is left.
    fireEvent.click(within(blocked).getByRole("button", { name: "Fill in all 2" }));
    expect(stage("Fill in").getAttribute("aria-current")).toBe("step");
    expect((screen.getByRole("radio", { name: /^Needs you/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    toStage("Choose");
    toStage("Fill in");
    expect((screen.getByRole("radio", { name: /^All/ }) as HTMLInputElement).checked).toBe(true);
    // One blocked picture: Fill in opens on it.
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Fill in b.jpg" }));
    // At Panel, its own screen.
    expect(await screen.findByRole("heading", { name: "b.jpg" })).toBeTruthy();
  });

  test("with nothing blocked, what goes up takes Check's whole width", async () => {
    tool.media = { ...MEDIA, pictures: [PICTURES[0] as Picture] };
    drawIn("check", [1], PAGE, "wide");
    await screen.findByRole("region", { name: "Check" });
    const one = document.querySelector(".pw-check-grid") as HTMLElement;
    expect(one.dataset["one"]).toBe("");
    expect(one.children).toHaveLength(1);
    cleanup();
    await newTab();
    // A blocked picture has the column beside it.
    tool.media = MEDIA;
    drawIn("check", [1], PAGE, "wide");
    await screen.findByRole("region", { name: "Blocked" });
    const two = document.querySelector(".pw-check-grid") as HTMLElement;
    expect(two.dataset["one"]).toBeUndefined();
    expect(two.children).toHaveLength(2);
  });

  test("a picture with no gear has no empty Gear heading; one with gear names it", async () => {
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p, i) =>
        p.stack ? { ...p, stack: { ...p.stack, gear: i === 0 ? cameraGear("R8") : [] } } : p,
      ) as Picture[],
    };
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open a.jpg" }));
    const first = await screen.findByRole("region", { name: "a.jpg" });
    expect(within(first).getByText("Gear")).toBeTruthy();
    fireEvent.click(within(first).getByRole("button", { name: "Next" }));
    const next = await screen.findByRole("region", { name: "b.jpg" });
    expect(within(next).queryByText("Gear")).toBeNull();
  });

  test("a picture whose web copies wait for Publish still goes up", async () => {
    tool.staged = [1];
    drawIn("check");
    await screen.findByRole("region", { name: "Check" });
    // a.jpg is made and waits; b.jpg is blocked; neither is on the live site yet.
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Goes up" })).getByText("1 picture"),
      ).toBeTruthy(),
    );
    expect(stage("Check").getAttribute("aria-label")).toBe("Check: 1 go up");
    expect(heard("GET /site/staged")).toHaveLength(1);
  });

  test("what waits can't be read: the pictures stand as the album has them", async () => {
    tool.fail.add("GET /site/staged");
    drawIn("check");
    await screen.findByRole("region", { name: "Check" });
    await idle();
    expect(stage("Check").getAttribute("aria-label")).toBe("Check: Nothing new");
  });

  test("the row with the focus as the site's page goes has it again once the pictures are back", async () => {
    drawIn("fill");
    await grid();
    const row = rowOf("b.jpg");
    row.focus();
    globalThis.dispatchEvent(new Event("pagehide"));
    cleanup();
    drawIn("fill");
    await grid();
    await waitFor(() => expect(document.activeElement).toBe(rowOf("b.jpg")));
    // Kept once: drawn again later, the list takes no focus of its own.
    cleanup();
    drawIn("fill");
    await grid();
    await idle();
    expect(document.activeElement).toBe(document.body);
  });

  test("a row kept that the list no longer has is forgotten", async () => {
    sessionStorage.setItem(
      "manage:picture-row",
      JSON.stringify({ album: ALBUM, id: "/f/gone.jpg", at: Date.now() }),
    );
    drawIn("fill");
    await grid();
    await waitFor(() => expect(sessionStorage.getItem("manage:picture-row")).toBeNull());
  });

  test("a picture only the site has: its words are written on the site", async () => {
    drawIn("fill");
    await grid();
    wordsOf("c.jpg", "Ice floe");
    wordsOf("a.jpg", "Pack ice");
    toStage("Check");
    expect(screen.getByText("2 edits to write into 2 files")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    expect(await screen.findByText("Alt text of c.jpg: nothing → Ice")).toBeTruthy();
    expect(heard("POST /edits")[0]?.body).toMatchObject({ edits: [{ files: ["/f/a.jpg"] }] });
    expect(heard("POST /cloud-edit/preview")[0]?.body).toMatchObject({
      album: ALBUM,
      changes: [
        {
          set: { alt: "Ice floe" },
          targets: [{ ref: { files: [], cloud: { album: ALBUM, entry: "2" } }, was: {} }],
        },
      ],
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Write into 1 file and on the site for 1" }),
    );
    expect(
      await screen.findByText("Written into 1 photo file, and on the site for 1 picture."),
    ).toBeTruthy();
    expect(heard("POST /previews/ce1/run")).toHaveLength(1);
  });

  test("files exiftool couldn't write are named, and only their edits still wait", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Ice");
    wordsOf("b.jpg", "Seal");
    tool.changes = [
      { file: "/f/a.jpg", field: "alt", from: "", to: "Ice" },
      { file: "/f/b.jpg", field: "alt", from: "", to: "Seal" },
    ];
    tool.wrote = { written: 1, failed: [{ file: "/f/b.xmp", error: "Can't write the sidecar" }] };
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    fireEvent.click(await screen.findByRole("button", { name: "Write into 2 files" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "1 file couldn't be written; the other 1 was. The edits to it still wait for Publish:",
    );
    expect(within(alert).getByText("b.xmp: Can't write the sidecar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Check" }));
    expect(await screen.findByText("1 edit to write into 1 file")).toBeTruthy();
  });

  test("an edit that joins while Save originals is open is not written, and still waits", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    const write = await screen.findByRole("button", { name: "Write into 1 file" });
    // Another window's edit joins the list after the write was looked at.
    act(() => panel.keep(ALBUM, (k) => ({ ...k, held: [...k.held, MINE] })));
    fireEvent.click(write);
    expect(await screen.findByText("Written into 1 photo file.")).toBeTruthy();
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
    await waitFor(() => expect(kept()).toEqual(["Words of b.jpg"]));
  });

  test("the site failing after the files were written brings no written edit back", async () => {
    tool.waiting = [waiting("w1", "1", { alt: "Berg" })];
    drawIn("fill");
    await grid();
    await screen.findByDisplayValue("Berg");
    wordsOf("c.jpg", "Ice floe");
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    tool.fail.add("POST /previews/ce1/run");
    fireEvent.click(
      await screen.findByRole("button", { name: "Write into 1 file and on the site for 1" }),
    );
    expect(await screen.findByText("POST /previews/ce1/run refused")).toBeTruthy();
    // The edit in the files came off the site's waiting list before the site was written.
    expect(heard("POST /cloud-edit/waiting/drop")[0]?.body).toEqual({ album: ALBUM, ids: ["w1"] });
    await waitFor(() => expect(kept()).toEqual(["Words of c.jpg"]));
  });

  test("web copies the site couldn't stamp are named, not reported as saved", async () => {
    tool.ran = { failed: ["a/2-800.webp: it isn't on the host"] };
    drawIn("fill");
    await grid();
    wordsOf("c.jpg", "Ice floe");
    tool.changes = [];
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    fireEvent.click(await screen.findByRole("button", { name: "Write on the site for 1" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The site has the edits, but 1 web copy keeps the old facts until the next Publish:",
    );
    expect(within(alert).getByText("a/2-800.webp: it isn't on the host")).toBeTruthy();
    await waitFor(() => expect(kept()).toEqual([]));
  });

  test("edits that change nothing say so, and can be cleared", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    tool.changes = [];
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    expect(
      await screen.findByText("These edits change nothing: the files already say the same."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Write/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear these edits" }));
    expect(await screen.findByText("Edits that changed nothing cleared.")).toBeTruthy();
    await waitFor(() => expect(kept()).toEqual([]));
  });

  test("of each held edit, the files that failed, and its site pictures unless they ran", async () => {
    const a = { title: "A", edit: { files: ["/f/a.CR3", "/f/b.jpg"], set: { alt: "x" } } };
    const c = {
      title: "C",
      edit: { files: [], cloud: [{ album: ALBUM, entry: "2" }], set: { alt: "y" } },
      waiting: "w1",
    };
    const files = { id: "e1", changes: [] };
    const both = { files, cloud: { id: "ce1", pictures: [] } };
    /** What still waits of these edits, once written with these files refused. */
    const left = async (
      held: readonly (typeof a | typeof c)[],
      looked: Parameters<typeof panel.writeHeld>[1],
      ...refused: string[]
    ) => {
      tool.wrote = { written: 1, failed: refused.map((file) => ({ file, error: "locked" })) };
      let waits: Parameters<typeof panel.writeHeld>[2] = held;
      await panel.writeHeld(ALBUM, looked, held, (change) => {
        waits = change(waits);
      });
      return waits;
    };
    // A RAW's sidecar failing is its RAW failing, by either sidecar name.
    expect(await left([a, c], { files }, "/f/a.xmp")).toEqual([
      { title: "A", edit: { files: ["/f/a.CR3"], set: { alt: "x" } } },
      c,
    ]);
    expect(await left([a, c], both, "/f/b.jpg.xmp")).toEqual([
      { title: "A", edit: { files: ["/f/b.jpg"], set: { alt: "x" } } },
    ]);
    expect(await left([a, c], both)).toEqual([]);
  });

  test("a fact cleared on a picture only the site has is sent empty, its file edits apart", async () => {
    const cloud = [{ album: ALBUM, entry: "2" }];
    await panel.previewHeld(ALBUM, [
      { title: "t", edit: { files: [], cloud, set: { alt: "x" }, clear: ["caption"] } },
      { title: "f", edit: { files: ["/f/a.jpg"], set: { alt: "y" } } },
    ]);
    expect(heard("POST /cloud-edit/preview")[0]?.body).toMatchObject({
      changes: [{ id: "held-0", set: { alt: "x", caption: "" }, add: [], remove: [] }],
    });
    expect(heard("POST /edits")[0]?.body).toMatchObject({ edits: [{ files: ["/f/a.jpg"] }] });
  });

  test("an edit of other files leaves a picture as it is", () => {
    const a = PICTURES[0] as Picture;
    expect(
      panel.withHeld(a, [{ title: "t", edit: { files: ["/f/b.jpg"], set: { alt: "x" } } }]),
    ).toBe(a);
    const cloud = PICTURES[2] as Picture;
    expect(
      panel.withHeld(cloud, [{ title: "t", edit: { files: ["/f/a.jpg"], add: ["what|x"] } }]),
    ).toBe(cloud);
    expect(
      panel.withHeld(a, [{ title: "t", edit: { files: ["/f/a.jpg"], add: ["who|People|Ana"] } }])
        .facts.who,
    ).toEqual(["People|Ana"]);
  });
});

describe("best guesses", { tags: ["regression"] }, () => {
  test("a place guessed as degrees alone shows in the row once accepted; focus stays on it", async () => {
    // What the files lack is asked for: b.jpg alone has no place.
    // The same for every picture asked; only b.jpg's row is looked at.
    tool.fill = [0, 1, 2, 3].map((target) => ({
      target,
      set: { lat: "-64.8", lon: "-62.9" },
      reasons: ["from a.jpg, 2 min after"],
      notes: [{ reason: "from a.jpg, 2 min after", facts: ["place"] }],
    }));
    drawIn("fill");
    await grid();
    const accept = await within(rowOf("b.jpg")).findByRole("button", { name: "Accept Place" });
    accept.focus();
    // Asked again with the place held, the fill has nothing more to say.
    tool.fill = [];
    fireEvent.click(accept);
    expect(await screen.findByText(/saved for Publish$/)).toBeTruthy();
    // The guess gone, the place held shows as the row's own.
    await waitFor(() =>
      expect(within(rowOf("b.jpg")).queryByRole("button", { name: "Accept Place" })).toBeNull(),
    );
    expect(within(rowOf("b.jpg")).getByText("64.8°S 62.9°W")).toBeTruthy();
    // A point is a place: no town is asked for.
    expect(within(rowOf("b.jpg")).queryByText(/town/)).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open b.jpg" })),
    );
  });
});

describe("one picture", { tags: ["smoke"] }, () => {
  test("at Panel, a screen of its own: words, a separate caption, its place; stepped and closed", async () => {
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open a.jpg" }));
    const one = await screen.findByRole("region", { name: "a.jpg" });
    expect(within(one).getByLabelText("Words for a.jpg").tagName).toBe("TEXTAREA");
    expect(within(one).getByText("Ushuaia, Argentina · 54.80°S 68.30°W")).toBeTruthy();
    // Where the site uses it, each a link to that page.
    const used = await within(one).findByRole("region", { name: "Used in" });
    expect(within(used).getByRole("link").getAttribute("href")).toBe("/");
    expect(within(one).queryByLabelText("Caption of a.jpg")).toBeNull();
    fireEvent.click(within(one).getByRole("button", { name: "Separate caption" }));
    const caption = within(one).getByLabelText("Caption of a.jpg");
    fireEvent.focus(caption);
    fireEvent.change(caption, { target: { value: "On the pack" } });
    fireEvent.blur(caption);
    expect(await screen.findByText("Caption of a.jpg: saved for Publish")).toBeTruthy();
    // The arrows step through the pictures in the views' order.
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(await screen.findByRole("region", { name: "b.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByRole("region", { name: "a.jpg" })).toBeTruthy();
    // The panel's Back, or Escape, returns to the views, on the picture.
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    await waitFor(() => expect(document.activeElement).toBe(rowOf("a.jpg")));
    fireEvent.click(screen.getByRole("button", { name: "Open a.jpg" }));
    const outer = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", outer);
    fireEvent.keyDown(await screen.findByRole("region", { name: "a.jpg" }), { key: "Escape" });
    document.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(rowOf("a.jpg")));
  });

  test("a cover not sent yet, named by its fingerprint, stays as the covers change", async () => {
    const print = "ab".repeat(32);
    const { save } = drawIn("fill", [1], { ...PAGE, doc: { ...PAGE.doc, covers: [print, 1] } });
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open c.jpg" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the covers" }));
    expect(save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [print, 1, 2] }]);
  });

  test("a cover is set, added to the slideshow or taken off", async () => {
    const { save } = drawIn("fill", [1]);
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open c.jpg" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the covers" }));
    expect(save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [1, 2] }]);
    // The site reloads with the page's new covers: the picture stays open.
    const again = await reload([1, 2]);
    // The cover's star is a round button with no words in it, pressed while it is a cover.
    const star = await screen.findByRole("button", { name: "Take off as cover" });
    expect([star.getAttribute("aria-pressed"), star.textContent]).toEqual(["true", ""]);
    fireEvent.click(star);
    expect(again.save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [1] }]);
    const last = await reload([2]);
    fireEvent.click(await screen.findByRole("button", { name: "Take off as cover" }));
    // The last cover off takes the list off: an empty one isn't a page's covers.
    expect(last.save).toHaveBeenLastCalledWith([{ path: ["covers"] }]);
    const none = await reload([]);
    expect(
      (await screen.findByRole("button", { name: "Set as cover" })).getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.click(await screen.findByRole("button", { name: "Set as cover" }));
    expect(none.save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [2] }]);
    expect(panel.coversWith([3, 2], 2, "first")).toEqual([2, 3]);
    expect(panel.coversWith([3, 2], 2, "only")).toEqual([2]);
  });

  test("at Wide, it opens in place under its row; at Full, in the drawer beside the list", async () => {
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    expect(document.querySelector("table.pw-table")).toBeTruthy();
    // As the sheet draws them: a cell's value is a span in its button, a group's heading an h3.
    expect(document.querySelector(".pw-cell-edit > span")).toBeTruthy();
    expect(document.querySelector(".pw-group-head h4")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    const inline = await screen.findByRole("region", { name: "b.jpg" });
    // One picture has room for its reasons whole, on a line of their own.
    expect(inline.querySelector(".pw-one-blocked")?.textContent).toBe("Needs a time and words");
    expect(
      inline
        .closest("tr")
        ?.previousElementSibling?.contains(screen.getByRole("button", { name: "Open b.jpg" })),
    ).toBe(true);
    fireEvent.click(within(inline).getByRole("button", { name: "Close b.jpg" }));
    await waitFor(() => expect(document.activeElement).toBe(rowOf("b.jpg")));
    cleanup();
    await newTab();
    drawIn("fill", [1], PAGE, "full");
    await grid();
    expect(screen.getByRole("columnheader", { name: "Gear" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    const drawer = await screen.findByRole("region", { name: "b.jpg" });
    expect(drawer.closest("aside.pw-drawer")).toBeTruthy();
    // With the drawer open the list keeps its Tags column, not the four of Full.
    expect(screen.queryByRole("columnheader", { name: "Gear" })).toBeNull();
    fireEvent.keyDown(drawer, { key: "ArrowRight" });
    expect(await screen.findByRole("region", { name: "c.jpg" })).toBeTruthy();
  });

  test("a film plays from its own file, its thumbnail the still", async () => {
    tool.media = {
      ...MEDIA,
      pictures: [
        {
          ...(PICTURES[1] as Picture),
          id: "/f/m.mov",
          stack: {
            ...stackOf("/f/m.mov"),
            files: [{ file: "/f/m.mov", name: "m.mov", kind: "video" }],
          } as unknown as NonNullable<Picture["stack"]>,
        },
      ],
    };
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open m.mov" }));
    const film = (await screen.findByLabelText("m.mov, played from its file")) as HTMLVideoElement;
    expect(film.localName).toBe("video");
    expect(film.getAttribute("src")).toBe("/_manage/api/film?file=%2Ff%2Fm.mov");
    expect(film.getAttribute("poster")).toBe("/_manage/api/thumb?file=%2Ff%2Fm.mov&size=thumb");
    // The card's crop is marked on a still only, and one picture has nowhere to step to.
    const one = screen.getByRole("region", { name: "m.mov" });
    expect(one.querySelector(".pw-crop")).toBeNull();
    expect(
      (within(one).getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((within(one).getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  test("one picture shows whole in its own shape; an empty caption opens no box; ends don't step", async () => {
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p, i) =>
        i === 0
          ? { ...p, width: 2000, height: 3000, facts: { ...p.facts, alt: "A berg", caption: "" } }
          : p,
      ),
    };
    drawIn("fill");
    await grid();
    const first = shown()[0] as string;
    fireEvent.click(screen.getByRole("button", { name: `Open ${first}` }));
    const one = await screen.findByRole("region", { name: first });
    expect(
      (within(one).getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((within(one).getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open a.jpg" }));
    const tall = await screen.findByRole("region", { name: "a.jpg" });
    // A portrait keeps its shape, with the card's crop marked across it.
    const frame = tall.querySelector(".pw-big") as HTMLElement;
    expect(frame.style.aspectRatio).toBe("2000 / 3000");
    expect(frame.querySelector(".pw-crop")).not.toBeNull();
    // Its caption is empty, so the words stand alone until a caption is asked for.
    expect(within(tall).queryByLabelText("Caption of a.jpg")).toBeNull();
    expect(within(tall).getByRole("button", { name: "Separate caption" })).toBeTruthy();
  });

  test("a film with the focus keeps the arrow keys, to seek; elsewhere they step", async () => {
    tool.media = {
      ...MEDIA,
      pictures: [
        {
          ...(PICTURES[1] as Picture),
          id: "/f/m.mov",
          stack: {
            ...stackOf("/f/m.mov"),
            files: [{ file: "/f/m.mov", name: "m.mov", kind: "video" }],
          } as unknown as NonNullable<Picture["stack"]>,
        },
        PICTURES[2] as Picture,
      ],
    };
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open m.mov" }));
    const film = await screen.findByLabelText("m.mov, played from its file");
    const seek = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    film.dispatchEvent(seek);
    expect(seek.defaultPrevented).toBe(false);
    expect(screen.getByRole("region", { name: "m.mov" })).toBeTruthy();
    // From anywhere else on the picture, the same key steps on.
    fireEvent.keyDown(screen.getByRole("region", { name: "m.mov" }), { key: "ArrowRight" });
    expect(await screen.findByRole("region", { name: "c.jpg" })).toBeTruthy();
  });

  test("a site's record with no keywords draws in Choose's grid", async () => {
    const { keywords: _none, ...bare } = (PICTURES[0] as Picture).facts;
    tool.media = {
      ...MEDIA,
      pictures: [{ ...(PICTURES[0] as Picture), facts: bare as unknown as Picture["facts"] }],
    };
    drawIn("choose");
    await grid();
    expect(await screen.findByRole("button", { name: "Open a.jpg" })).toBeTruthy();
  });

  test("a picture gone since it was opened goes back to the views", async () => {
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    await screen.findByRole("region", { name: "b.jpg" });
    tool.media = { ...MEDIA, pictures: [PICTURES[0] as Picture] };
    await reload();
    await grid();
    expect(screen.queryByRole("region", { name: "b.jpg" })).toBeNull();
  });
});

describe("the site shows the edits now", { tags: ["smoke"] }, () => {
  test("the web copies carry the edits waiting for Publish; a Discard makes them again without", async () => {
    drawIn("fill");
    await grid();
    // Opening the page makes no copies: nothing changed.
    await idle();
    expect(heard("POST /album-sync/preview")).toHaveLength(0);
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(1), {
      timeout: COPIES_WAIT * 8,
    });
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({
      album: ALBUM,
      held: [{ files: ["/f/a.jpg"], set: { alt: "Pack ice" } }],
    });
    // The site's own copy has no files here: its edit goes to the site at Publish instead.
    wordsOf("c.jpg", "Sea ice");
    toStage("Check");
    discard();
    expect(await screen.findByText("Edits discarded")).toBeTruthy();
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(2), {
      timeout: COPIES_WAIT * 8,
    });
    // The words the site's copies carry come off them too: from the file again.
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({
      album: ALBUM,
      // None wait now, and that is said: the tool never falls back to the list it keeps.
      held: [],
      dropped: [{ files: ["/f/a.jpg"], set: { alt: "Pack ice" } }],
    });
    // No file was written for any of it.
    expect(heard("POST /edits")).toHaveLength(0);
  });
});

describe("the site shows the edits now, across a reload", { tags: ["regression"] }, () => {
  test("words the copies carried come off at a Discard after the page reloaded", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(1), {
      timeout: COPIES_WAIT * 8,
    });
    // The copies reload the page: the workspace is drawn anew, its edits still waiting.
    cleanup();
    draw();
    await grid();
    // The edits it opens with are the ones the copies carry: nothing is made again for them.
    const before = heard("POST /album-sync/preview").length;
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    expect(heard("POST /album-sync/preview")).toHaveLength(before);
    toStage("Check");
    discard();
    expect(await screen.findByText("Edits discarded")).toBeTruthy();
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(before + 1), {
      timeout: COPIES_WAIT * 8,
    });
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({
      album: ALBUM,
      // None wait now, and that is said: the tool never falls back to the list it keeps.
      held: [],
      dropped: [{ files: ["/f/a.jpg"], set: { alt: "Pack ice" } }],
    });
  });
});

describe("choosing", { tags: ["smoke"] }, () => {
  test("a tick goes to the album's ticked list, by file and fingerprint; web copies follow", async () => {
    draw();
    await grid();
    fireEvent.click(tick("a.jpg"));
    expect(await screen.findByText("1 picture unticked")).toBeTruthy();
    expect(heard("POST /albums/ticked")[0]?.body).toEqual({
      album: ALBUM,
      stamp: "t1",
      off: [{ name: "a.jpg", file: "/f/a.jpg" }],
    });
    fireEvent.click(tick("d.jpg"));
    expect(await screen.findByText("1 picture ticked")).toBeTruthy();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      on: [{ name: "d.jpg", file: "/f/d.jpg" }],
    });
    // One run of the copies for both ticks, once they settle.
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(1), {
      timeout: COPIES_WAIT * 8,
    });
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({ album: ALBUM, held: [] });
    await waitFor(() => expect(heard("POST /previews/c1/run")).toHaveLength(1));
    // A list that can't be written: said, and the tick goes back.
    tool.fail.add("POST /albums/ticked");
    fireEvent.click(tick("b.jpg"));
    expect(await screen.findByText("POST /albums/ticked refused")).toBeTruthy();
    expect(tick("b.jpg").checked).toBe(true);
  });

  test("a list another window changed is read again and the tick made over it", async () => {
    tool.tickConflict = 1;
    draw();
    await grid();
    fireEvent.click(tick("d.jpg"));
    expect(await screen.findByText("1 picture ticked")).toBeTruthy();
    const posts = heard("POST /albums/ticked");
    expect(posts).toHaveLength(2);
    expect(posts[0]?.body).toMatchObject({ stamp: "t2" });
  });

  test("a list changed again and again by other windows is tried five times, then says so", async () => {
    tool.tickConflict = 3;
    draw();
    await grid();
    fireEvent.click(tick("d.jpg"));
    expect(await screen.findByText("1 picture ticked")).toBeTruthy();
    expect(heard("POST /albums/ticked")).toHaveLength(4);
    cleanup();
    await newTab();
    // Refused every time: it stops at the fifth.
    tool.calls = [];
    tool.tickConflict = 9;
    draw();
    await grid();
    fireEvent.click(tick("d.jpg"));
    await waitFor(() => expect(tool.tickConflict).toBe(4));
    await idle();
    expect(heard("POST /albums/ticked")).toHaveLength(5);
  });

  test("Tab out of a small editor closes it; a move inside it or back to its button doesn't", async () => {
    drawIn("fill");
    await grid();
    const box = picker("b.jpg");
    const opener = within(rowOf("b.jpg")).getByRole("button", { name: "Add a tag to b.jpg" });
    fireEvent.focusOut(box, { relatedTarget: screen.getByRole("radio", { name: "Scene" }) });
    fireEvent.focusOut(box, { relatedTarget: opener });
    fireEvent.focusOut(box, { relatedTarget: null });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.focusOut(box, { relatedTarget: rowOf("a.jpg") });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("web copies that can't be made say why", async () => {
    tool.fail.add("POST /album-sync/preview");
    draw();
    await grid();
    fireEvent.click(screen.getByRole("checkbox", { name: "a.jpg goes on the site" }));
    expect(
      await screen.findByText("Web copies stopped: POST /album-sync/preview refused", undefined, {
        timeout: COPIES_WAIT * 8,
      }),
    ).toBeTruthy();
  });
});

describe("several selected", { tags: ["smoke"] }, () => {
  test("selected by row: words or a tag for all wait for Publish; unticked together; cleared", async () => {
    drawIn("fill");
    await grid();
    select("a.jpg");
    // ⇧ picks the run up to it.
    select("c.jpg", "range");
    const bulk = screen.getByRole("region", { name: "3 selected" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Words" }));
    // Words that are there already are replaced: how many is said before Apply.
    const worded = ["a.jpg", "b.jpg", "c.jpg"].filter(
      (name) => (screen.getByLabelText(`Words for ${name}`) as HTMLInputElement).value,
    ).length;
    expect(worded).toBeGreaterThan(0);
    expect(
      within(bulk).getByText(
        worded === 1
          ? "1 of them has words already: these take their place."
          : `${worded} of them have words already: these take their place.`,
      ),
    ).toBeTruthy();
    fireEvent.change(within(bulk).getByLabelText("Words for 3 pictures"), {
      target: { value: "Ice " },
    });
    fireEvent.click(within(bulk).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Words for 3 pictures: saved for Publish")).toBeTruthy();
    // Shown at once in each row.
    expect((screen.getByLabelText("Words for b.jpg") as HTMLInputElement).value).toBe("Ice");
    fireEvent.click(within(bulk).getByRole("button", { name: "Tags" }));
    fireEvent.click(within(bulk).getByRole("radio", { name: "Who" }));
    fireEvent.change(within(bulk).getByLabelText("Tag 3 pictures"), { target: { value: "Bo" } });
    fireEvent.keyDown(within(bulk).getByLabelText("Tag 3 pictures"), { key: "Enter" });
    expect(await screen.findByText("Tag Bo added: saved for Publish")).toBeTruthy();
    expect(within(rowOf("b.jpg")).getByText("Bo")).toBeTruthy();
    expect(heard("POST /edits")).toHaveLength(0);
    toStage("Check");
    expect(screen.getByText("2 edits to write into 3 files")).toBeTruthy();
    // Choose: its own bar, Tick and Untick; a new stage starts with nothing selected.
    toStage("Choose");
    expect(screen.queryByRole("region", { name: /selected$/ })).toBeNull();
    select("a.jpg");
    select("b.jpg", "add");
    // ⌘ takes one back off, and puts it back.
    select("b.jpg", "add");
    expect(screen.getByRole("region", { name: "1 selected" })).toBeTruthy();
    select("b.jpg", "add");
    const chosen = screen.getByRole("region", { name: "2 selected" });
    expect(within(chosen).queryByRole("button", { name: "Words" })).toBeNull();
    fireEvent.click(within(chosen).getByRole("button", { name: "Untick" }));
    expect(await screen.findByText("2 pictures unticked")).toBeTruthy();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      off: [
        { name: "a.jpg", file: "/f/a.jpg" },
        { name: "b.jpg", file: "/f/b.jpg" },
      ],
    });
    // Escape clears the selection; so does its button.
    fireEvent.keyDown(rowOf("a.jpg"), { key: "Escape" });
    expect(screen.queryByRole("region", { name: /selected$/ })).toBeNull();
    select("d.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: /selected$/ })).toBeNull();
    await idle();
  });
});

describe("a bulk tool", { tags: ["regression"] }, () => {
  test("Escape on the words tool's Apply closes the tool alone; its words stay as the selection grows", async () => {
    drawIn("fill");
    await grid();
    select("a.jpg");
    let bulk = screen.getByRole("region", { name: "1 selected" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Words" }));
    const box = within(bulk).getByRole<HTMLInputElement>("textbox");
    fireEvent.change(box, { target: { value: "Pack ice" } });
    // One more picture selected: what was typed is still there.
    select("b.jpg", "add");
    bulk = screen.getByRole("region", { name: "2 selected" });
    expect(within(bulk).getByRole<HTMLInputElement>("textbox").value).toBe("Pack ice");
    fireEvent.keyDown(within(bulk).getByRole("button", { name: "Apply" }), { key: "Escape" });
    expect(within(bulk).queryByRole("button", { name: "Apply" })).toBeNull();
    expect(screen.getByRole("region", { name: "2 selected" })).toBeTruthy();
    expect(document.activeElement).toBe(within(bulk).getByRole("button", { name: "Words" }));
  });

  test("Escape in Shift time closes it alone: the selection stays, focus back on its button", async () => {
    const timed = { taken: "2024-12-24 10:00:00", zone: "-03:00" };
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p) =>
        p.id === "/f/a.jpg"
          ? Object.assign({}, p, { facts: Object.assign({}, p.facts, timed) })
          : p,
      ),
    };
    drawIn("fill");
    await grid();
    select("a.jpg");
    const bulk = screen.getByRole("region", { name: "1 selected" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Time" }));
    const form = await within(bulk).findByRole("form");
    const field = within(form).getAllByRole("textbox")[0] ?? form;
    field.focus();
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(within(bulk).queryByRole("form")).toBeNull());
    expect(screen.getByRole("region", { name: "1 selected" })).toBe(bulk);
    expect(document.activeElement).toBe(within(bulk).getByRole("button", { name: "Time" }));
    // The workspace is still on its views.
    expect(screen.getByRole("button", { name: "Open a.jpg" })).toBeTruthy();
  });

  test("a tick that can't change says why to the keyboard too", async () => {
    draw();
    await grid();
    expect(tick("c.jpg").disabled).toBe(true);
    expect(
      within(rowOf("c.jpg")).getByRole("button", {
        name: "On the site only: attach its folder to untick it",
      }),
    ).toBeTruthy();
    expect(within(rowOf("a.jpg")).queryByRole("button", { name: /^On the site only/ })).toBeNull();
  });
});

describe("a client gallery", { tags: ["smoke"] }, () => {
  test("another gallery's photos never stand in while this one's are read", async () => {
    const view = gallery();
    await grid();
    view.rerender(
      createElement(panel.PictureGrid, {
        album: "studio/clients/kim",
        stamp: "s",
        covers: [],
        send: true,
      }),
    );
    // At once, before the read answers: the reading line, not the last gallery's photos.
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
    expect(screen.getByText("Reading the pictures…")).toBeTruthy();
    await grid();
  });

  test("asks for no words; its Publish is panel.Send, straight to the client", async () => {
    gallery();
    await grid();
    expect(screen.queryByLabelText("Words for b.jpg")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /goes on the site$/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    expect(await screen.findByRole("region", { name: "b.jpg" })).toBeTruthy();
    expect(screen.queryByLabelText("Words for b.jpg")).toBeNull();
    expect(screen.queryByRole("button", { name: "Set as cover" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Stages" })).getByRole("button", {
        name: /^Send: /,
      }),
    );
    expect(await screen.findByRole("button", { name: /^Send/ })).toBeTruthy();
    // No web copies are made for a gallery.
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    expect(heard("POST /album-sync/preview").length).toBeLessThanOrEqual(1);
  });
});

describe("Folders", { tags: ["smoke"] }, () => {
  test("the folders attached are listed; one detached, one picked once; refusals said", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Folders" }));
    await focused("heading", "Folders");
    const list = await screen.findByRole("list", { name: "Folders attached" });
    expect([...list.querySelectorAll(".pic-path")].map((e) => e.textContent)).toEqual(["/f", "/g"]);
    // Detach asks first; Keep it writes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Detach /f" }));
    const ask = screen.getByRole("group", { name: /^Detach \/f\?/ });
    expect(ask.querySelector("legend")?.textContent).toBe(
      "Detach /f? Its pictures leave the page; the files stay where they are.",
    );
    expect(document.activeElement).toBe(within(ask).getByRole("button", { name: "Keep it" }));
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("group", { name: /^Detach / })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Detach /f" }));
    // Another key leaves the question open; Escape keeps the folder, on this screen.
    fireEvent.keyDown(screen.getByRole("group", { name: /^Detach \/f\?/ }), { key: "Tab" });
    expect(screen.getByRole("group", { name: /^Detach \/f\?/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("group", { name: /^Detach \/f\?/ }), { key: "Escape" });
    expect(screen.getByRole("heading", { name: "Folders" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: /^Detach / })).toBeNull();
    expect(heard("PUT /local")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Detach /f" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: /^Detach \/f\?/ })).getByRole("button", {
        name: "Detach",
      }),
    );
    expect(
      (await screen.findAllByText("/f detached. Its pictures leave the page.")).length,
    ).toBeGreaterThan(0);
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/g" }] } },
    });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pick a folder" }));
    // Attach it again: back where it was.
    fireEvent.click(screen.getByRole("button", { name: "Attach /f again" }));
    expect(await screen.findByText("/f attached again.")).toBeTruthy();
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/f" }, { path: "/g" }] } },
    });
    expect(screen.queryByRole("button", { name: "Attach /f again" })).toBeNull();
    expect(PICTURE_WORDS.detachAsk("/h")).toBe(
      "Detach /h? Its pictures leave the page; the files stay where they are.",
    );
    tool.paths = ["/new", "/f"];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect(await screen.findByText("Folder attached. Its pictures join the page.")).toBeTruthy();
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/f" }, { path: "/g" }, { path: "/new" }] } },
    });
    tool.paths = [];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Pick a folder" }).getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    expect(heard("PUT /local")).toHaveLength(3);
    tool.fail.add("POST /pick-folders");
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /pick-folders refused");
    // Escape: back to the views, on Folders.
    fireEvent.keyDown(screen.getByRole("button", { name: "Pick a folder" }), { key: "Escape" });
    await focused("button", "Folders");
  });

  test("an album new to the settings gets its first folder; settings that can't be read", async () => {
    draw([], { ...PAGE, folder: "studio/albums/new" });
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Folders" }));
    expect(await screen.findByText("No folder is attached yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(1));
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { "studio/albums/new": [{ path: "/new" }] } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    tool.fail.add("GET /local");
    fireEvent.click(await screen.findByRole("button", { name: "Folders" }));
    expect((await screen.findByRole("alert")).textContent).toBe("GET /local refused");
  });
});

/** Detaches /f, answering its question. */
const detachF = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Detach /f" }));
  fireEvent.click(
    within(screen.getByRole("group", { name: /^Detach \/f\?/ })).getByRole("button", {
      name: "Detach",
    }),
  );
};

/** The Folders screen of an album, on its own. */
const foldersOf = (album: string) =>
  createElement(panel.Add, { album, onBack: () => undefined, onDone: () => undefined });

describe("Folders, when a write is refused or has nothing to do", { tags: ["sanity"] }, () => {
  test("a detach refused offers no undo; an attach-again refused keeps its offer", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Folders" }));
    await screen.findByRole("list", { name: "Folders attached" });
    tool.fail.add("PUT /local");
    detachF();
    expect((await screen.findByRole("alert")).textContent).toBe("PUT /local refused");
    // Still attached: nothing says it went, and nothing offers it back.
    expect(screen.queryByRole("button", { name: "Attach /f again" })).toBeNull();
    expect(screen.queryByText("/f detached. Its pictures leave the page.")).toBeNull();
    tool.fail.delete("PUT /local");
    detachF();
    const back = await screen.findByRole("button", { name: "Attach /f again" });
    tool.fail.add("PUT /local");
    fireEvent.click(back);
    expect((await screen.findByRole("alert")).textContent).toBe("PUT /local refused");
    expect(screen.getByRole("button", { name: "Attach /f again" })).toBeTruthy();
  });

  test("picking only folders attached already writes and says nothing", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Folders" }));
    await screen.findByRole("list", { name: "Folders attached" });
    tool.paths = ["/f", "/g"];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() => expect(heard("POST /pick-folders")).toHaveLength(1));
    await idle();
    expect(heard("PUT /local")).toHaveLength(0);
    expect(screen.queryByText("Folder attached. Its pictures join the page.")).toBeNull();
  });

  test("another album's question, undo and failure are not carried over", async () => {
    const view = render(foldersOf(ALBUM));
    await screen.findByRole("list", { name: "Folders attached" });
    detachF();
    await screen.findByRole("button", { name: "Attach /f again" });
    fireEvent.click(screen.getByRole("button", { name: "Detach /g" }));
    tool.fail.add("POST /pick-folders");
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await screen.findByRole("alert");
    view.rerender(foldersOf("studio/albums/new"));
    expect(await screen.findByText("No folder is attached yet.")).toBeTruthy();
    await idle();
    expect(screen.queryByRole("button", { name: "Attach /f again" })).toBeNull();
    expect(screen.queryByRole("group", { name: /^Detach / })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/** A waiting edit for a picture's site copy. */
const waiting = (id: string, entry: string, set: Change["set"]): Change => ({
  id,
  title: `Edit ${id}`,
  set,
  add: [],
  remove: [],
  targets: [{ ref: { files: [], cloud: { album: ALBUM, entry } }, was: {} }],
  source: "edit",
});

describe("edits made on the site while a folder was away", { tags: ["smoke"] }, () => {
  test("as an edit of the files: facts set and cleared, tag groups as tags added and taken away", () => {
    const [a] = PICTURES as [Picture];
    expect(
      panel.heldOfWaiting(
        waiting("w1", "1", { alt: "Berg", caption: "", taken: 5 as never, who: ["People|Bo"] }),
        a,
      ),
    ).toEqual({
      title: "Edit w1",
      waiting: "w1",
      edit: {
        files: ["/f/a.jpg"],
        set: { alt: "Berg", taken: "5" },
        clear: ["caption"],
        add: ["who|People|Bo"],
        remove: ["who|People|Ana"],
      },
    });
    const { stack: _stack, ...rest } = a;
    const bare: Picture = { ...rest, facts: facts() };
    expect(panel.heldOfWaiting(waiting("w2", "1", { what: undefined as never }), bare)).toEqual({
      title: "Edit w2",
      waiting: "w2",
      edit: { files: [] },
    });
  });

  test("each whose picture is here waits for Publish, the rest say they wait; written, dropped", async () => {
    tool.waiting = [
      waiting("w1", "1", { alt: "Berg" }),
      waiting("w2", "2", { alt: "Away" }),
      { ...waiting("w3", "9", {}), targets: [] },
    ];
    drawIn("fill");
    await grid();
    expect(await screen.findByDisplayValue("Berg")).toBe(screen.getByLabelText("Words for a.jpg"));
    // Read again, the one already held isn't held twice.
    toStage("Choose");
    fireEvent.click(tick("d.jpg"));
    await waitFor(() => expect(heard("GET /cloud-edit/waiting").length).toBeGreaterThan(1));
    toStage("Check");
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
    expect(
      screen.getByText(
        "2 edits made on the site wait for their pictures' folder: Publish offers them once the folder is attached and plugged in.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    await screen.findByRole("button", { name: "Write into 1 file" });
    expect(heard("POST /edits")[0]?.body).toMatchObject({
      edits: [{ files: ["/f/a.jpg"], set: { alt: "Berg" } }],
    });
    tool.waiting = [waiting("w2", "2", { alt: "Away" })];
    fireEvent.click(screen.getByRole("button", { name: "Write into 1 file" }));
    await waitFor(() => expect(heard("POST /cloud-edit/waiting/drop")).toHaveLength(1));
    expect(heard("POST /cloud-edit/waiting/drop")[0]?.body).toEqual({ album: ALBUM, ids: ["w1"] });
    expect(await screen.findByText("No edits waiting")).toBeTruthy();
  });

  test("discarded, they wait no more; a drop or a list that can't be read", async () => {
    tool.waiting = [waiting("w1", "1", { alt: "Berg" })];
    drawIn("fill");
    await grid();
    await screen.findByDisplayValue("Berg");
    toStage("Check");
    tool.fail.add("POST /cloud-edit/waiting/drop");
    discard();
    expect(await screen.findByText("POST /cloud-edit/waiting/drop refused")).toBeTruthy();
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
    tool.fail.delete("POST /cloud-edit/waiting/drop");
    tool.waiting = [];
    discard();
    expect(await screen.findByText("Edits discarded")).toBeTruthy();
    expect(heard("POST /cloud-edit/waiting/drop")[0]?.body).toEqual({ album: ALBUM, ids: ["w1"] });
    cleanup();
    await newTab();
    tool.fail.add("GET /cloud-edit/waiting");
    draw();
    await grid();
    await waitFor(() => expect(heard("GET /cloud-edit/waiting").length).toBeGreaterThan(0));
    toStage("Check");
    expect(screen.getByText("No edits waiting")).toBeTruthy();
  });
});

describe("every way through the views", { tags: ["sanity"] }, () => {
  test("Choose's Grid: select, open and tick a tile", async () => {
    drawIn("choose");
    await grid();
    fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
    select("a.jpg");
    expect(screen.getByRole("region", { name: "1 selected" })).toBeTruthy();
    fireEvent.click(tick("b.jpg"));
    await idle();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      off: [{ name: "b.jpg", file: "/f/b.jpg" }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    expect(await screen.findByRole("region", { name: "b.jpg" })).toBeTruthy();
  });

  test("at Wide: the table's menu and words; a group's tools; Escape in a box keeps the selection", async () => {
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    // Fill in has no tick: Untick is in the picture's menu.
    expect(screen.queryByRole("checkbox", { name: /goes on the site$/ })).toBeNull();
    fireEvent.click(within(rowOf("b.jpg")).getByRole("button", { name: "b.jpg: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Untick" }));
    await idle();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      off: [{ name: "b.jpg", file: "/f/b.jpg" }],
    });
    wordsOf("a.jpg", "");
    expect(await screen.findByText("Words of a.jpg: saved for Publish")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Tag" })[0] as HTMLElement);
    const bulk = await screen.findByRole("region", { name: /selected$/ });
    const box = within(bulk).getByRole("combobox");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(within(bulk).queryByRole("combobox")).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("Words for a.jpg"), { key: "Escape" });
    expect(screen.getByRole("region", { name: /selected$/ })).toBeTruthy();
    expect(within(bulk).queryByRole("button", { name: "Tick" })).toBeNull();
    await idle();
  });

  test("at Panel: a group's tools are a menu", async () => {
    drawIn("fill");
    await grid();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Shift times, set place, tag all" })[0] as HTMLElement,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Set place" }));
    const bulk = await screen.findByRole("region", { name: /selected$/ });
    expect(within(bulk).getByRole("button", { name: "Place" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(bulk).getByRole("button", { name: "Place" }));
  });

  test("one picture: Next, its tick and its words", async () => {
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open a.jpg" }));
    let one = await screen.findByRole("region", { name: "a.jpg" });
    fireEvent.click(within(one).getByRole("button", { name: "Next" }));
    one = await screen.findByRole("region", { name: "b.jpg" });
    const words = within(one).getByLabelText("Words for b.jpg");
    fireEvent.focus(words);
    fireEvent.change(words, { target: { value: "Seal" } });
    // Enter keeps what was typed; Shift-Enter is a new line.
    fireEvent.keyDown(words, { key: "Enter" });
    expect(await screen.findByText("Words of b.jpg: saved for Publish")).toBeTruthy();
    // Escape from the box, with nothing to put back, steps out to the picture's name: the
    // picture stays open, and the screen behind it.
    const heardOutside = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", heardOutside);
    fireEvent.keyDown(words, { key: "Escape" });
    fireEvent.keyDown(words, { key: "Escape" });
    document.removeEventListener("keydown", heardOutside);
    expect(heardOutside).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "b.jpg" })).toBe(one);
    expect(document.activeElement?.classList.contains("pw-one-name")).toBe(true);
    // Fill in ticks nothing, on one picture too; in Choose the picture open has its tick.
    expect(within(one).queryByRole("checkbox")).toBeNull();
    fireEvent.keyDown(one, { key: "Escape" });
    toStage("Choose");
    fireEvent.click(await screen.findByRole("button", { name: "Open b.jpg" }));
    one = await screen.findByRole("region", { name: "b.jpg" });
    fireEvent.click(within(one).getByRole("checkbox", { name: "b.jpg goes on the site" }));
    await idle();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      off: [{ name: "b.jpg", file: "/f/b.jpg" }],
    });
  });

  test("the tag picker: finds tags in use, narrows to a root, makes a new one, offers the last used", async () => {
    localStorage.removeItem("manage:recent-tags");
    drawIn("fill");
    await grid();
    let box = picker("b.jpg");
    // Every tag in use on the page's pictures but its own, the most used first, with how many.
    expect(options()).toEqual(["Who › People › Ana1"]);
    // Escape with words typed empties the box; with none, it closes the picker.
    fireEvent.change(box, { target: { value: "Seal" } });
    expect(options()).toEqual(["New tag What › Seal"]);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    // A root narrows the list and is where a new tag goes; levels are split by ›.
    box = picker("b.jpg");
    fireEvent.click(screen.getByRole("radio", { name: "Scene" }));
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.change(box, { target: { value: "Ice > Brash" } });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Tag Brash added: saved for Publish")).toBeTruthy();
    expect(within(rowOf("b.jpg")).getByRole("button", { name: "Tag Brash" }).title).toBe(
      "Scene › Ice › Brash",
    );
    // The picker stays for the next; a tag in use is found by a part of its name, and pressed.
    fireEvent.click(screen.getByRole("radio", { name: "Any" }));
    fireEvent.change(box, { target: { value: "an" } });
    expect(options()).toEqual(["Who › People › Ana1", "New tag What › an"]);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "New tag What › an" }).ariaSelected).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: /Who › People › Ana/ }));
    expect(within(rowOf("b.jpg")).getByRole("button", { name: "Tag Ana" })).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    // The last used are offered to the next picture, one press each.
    picker("c.jpg");
    const recent = screen.getByText("Recent").parentElement as HTMLElement;
    expect(
      within(recent)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Who › People › Ana", "Scene › Ice › Brash"]);
    fireEvent.click(within(recent).getByRole("button", { name: "Scene › Ice › Brash" }));
    expect(within(rowOf("c.jpg")).getByRole("button", { name: "Tag Brash" })).toBeTruthy();
  });

  test("a tag's menu: changed here, moved to another root, removed; a plain keyword filed", async () => {
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p) =>
        p.id === "/f/a.jpg"
          ? Object.assign({}, p, {
              facts: Object.assign({}, p.facts, { keywords: ["ice", "boat"] }),
            })
          : p,
      ),
    };
    const { go: went } = drawIn("fill");
    await grid();
    // One picture has a Keywords group of its own while it has any.
    fireEvent.click(screen.getByRole("button", { name: "Open a.jpg" }));
    const one = await screen.findByRole("region", { name: "a.jpg" });
    expect(within(one).getByText("Keywords")).toBeTruthy();
    expect(within(one).getByRole("button", { name: "Keyword boat" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    // Renaming it for every picture is Settings' Tags: the menu goes there.
    fireEvent.click(menuOf("Tag Ana").getByRole("button", { name: "Rename everywhere…" }));
    expect(went).toHaveBeenCalledWith({ name: "tool", tool: "tags" });
    expect(screen.queryByRole("dialog")).toBeNull();
    // Moved to another root, its path kept.
    fireEvent.click(menuOf("Tag Ana").getByRole("button", { name: "Move to Scene" }));
    expect(await screen.findByText("Tag Ana moved to Scene: saved for Publish")).toBeTruthy();
    expect(within(rowA()).getByRole("button", { name: "Tag Ana" }).title).toBe(
      "Scene › People › Ana",
    );
    // Changed on this picture: the picker opens on its root, and what is picked takes its place.
    fireEvent.click(menuOf("Tag Ana").getByRole("button", { name: "Change to…" }));
    const box = screen.getByRole("combobox", { name: "Change Ana to" });
    expect((screen.getByRole("radio", { name: "Scene" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(box, { target: { value: "Glacier" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Tag Ana changed to Glacier: saved for Publish")).toBeTruthy();
    expect(within(rowA()).queryByRole("button", { name: "Tag Ana" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Its chip is gone, so the focus goes to the cell's add button, not out of the panel.
    await waitFor(() => expect(document.activeElement).toBe(rowA().querySelector(".pw-tag-add")));
    // A plain keyword shows after the tags; filed under a root it becomes a tag there.
    fireEvent.click(menuOf("Keyword ice").getByRole("button", { name: "File under Scene" }));
    expect(
      await screen.findByText("Keyword ice filed under Scene: saved for Publish"),
    ).toBeTruthy();
    expect(within(rowA()).getByRole("button", { name: "Tag ice" }).title).toBe("Scene › ice");
    expect(within(rowA()).queryByRole("button", { name: "Keyword ice" })).toBeNull();
    // Or taken off the picture.
    fireEvent.click(menuOf("Keyword boat").getByRole("button", { name: "Remove" }));
    expect(within(rowA()).queryByRole("button", { name: "Keyword boat" })).toBeNull();
    expect(heard("POST /edits")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Open c.jpg" }));
    await screen.findByRole("region", { name: "c.jpg" });
    expect(screen.queryByText("Keywords")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
  });

  test("the bar: a camera picked and back to any; a search and back to all", async () => {
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p, i) =>
        p.stack
          ? Object.assign({}, p, {
              stack: Object.assign({}, p.stack, { gear: cameraGear(i ? "R8" : "GoPro") }),
            })
          : p,
      ),
    };
    draw();
    await grid();
    fireEvent.change(screen.getByLabelText("Camera"), { target: { value: "GoPro" } });
    expect(screen.getAllByRole("button", { name: /^Open / }).map((b) => b.title)).toEqual([
      "a.jpg",
    ]);
    fireEvent.change(screen.getByLabelText("Camera"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Open d.jpg" })).toBeTruthy();
    // The search box stays: what it finds, then every picture again.
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "d.jpg" } });
    expect(screen.queryByRole("button", { name: "Open a.jpg" })).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Open a.jpg" })).toBeTruthy();
  });
});

describe("every way through the stages", { tags: ["sanity"] }, () => {
  test("a client gallery's Send: Send's own words, no album parts, the lost Download all; refusals", async () => {
    // Even if a plan named an album's parts, a gallery's Send says none of them.
    tool.sync = SYNC({
      send: [{ name: "b.jpg", held: ["no alt text"] }],
      parts: [
        { kind: "item", path: ALBUM, leftOut: 4, newTags: ["scene|Harbor"], blocked: "no" },
        { kind: "gallery", path: "g", ticked: { ticked: 2, of: 3 }, noZip: true },
      ],
    });
    const back = vi.fn<() => void>();
    render(
      createElement(panel.Send, {
        album: "studio/clients/lee",
        onBack: back,
        onDone: () => undefined,
      }),
    );
    expect(screen.getByText("Looking at what Send would do…")).toBeTruthy();
    expect(await screen.findByText("2 of its 3 photos are ticked to go.")).toBeTruthy();
    expect(
      screen.getByText(
        'A photo is left out, so this gallery has no "Download all" until every photo is sent.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Stage|draft/i);
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({ album: "studio/clients/lee" });
    tool.fail.add("POST /previews/c1/run");
    fireEvent.click(await screen.findByRole("button", { name: /^Send/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /previews/c1/run refused");
    fireEvent.keyDown(screen.getByRole("heading"), { key: "Escape" });
    expect(back).toHaveBeenCalled();
    cleanup();
    tool.fail.add("POST /album-sync/preview");
    render(
      createElement(panel.Send, {
        album: "studio/clients/lee",
        onBack: back,
        onDone: () => undefined,
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe("POST /album-sync/preview refused");
  });

  test("a gallery's Send steps back to Fill in", async () => {
    gallery();
    await grid();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Stages" })).getByRole("button", {
        name: /^Send: /,
      }),
    );
    expect(await screen.findByRole("button", { name: /^Send/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("heading", { name: "Send" }), { key: "Escape" });
    expect(await screen.findByRole("button", { name: /^Fill in/, current: "step" })).toBeTruthy();
  });

  test("Save originals has its own Back without the panel's; a preview or a write refused", async () => {
    panel.keep(ALBUM, (k) => ({ ...k, stage: "fill" }));
    render(createElement(panel.PictureGrid, { album: ALBUM, stamp: "s", covers: [1] }));
    await grid();
    wordsOf("a.jpg", "Pack ice");
    toStage("Check");
    tool.fail.add("POST /edits");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    expect((await screen.findByRole("alert")).textContent).toContain("POST /edits refused");
    fireEvent.click(screen.getByRole("button", { name: "Back to Check" }));
    tool.fail.delete("POST /edits");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    tool.fail.add("POST /previews/e1/run");
    fireEvent.click(await screen.findByRole("button", { name: "Write into 1 file" }));
    expect((await screen.findByRole("alert")).textContent).toContain("refused");
    fireEvent.keyDown(screen.getByRole("heading", { name: /^Save/ }), { key: "Escape" });
    expect(await screen.findByRole("button", { name: "Save originals only" })).toBeTruthy();
  });

  test("Escape on Discard's question keeps the edits", async () => {
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    const ask = screen.getByRole("group", { name: "Discard 1 edit?" });
    fireEvent.keyDown(within(ask).getByRole("button", { name: "Discard edits" }), { key: "Tab" });
    fireEvent.keyDown(within(ask).getByRole("button", { name: "Discard edits" }), {
      key: "Escape",
    });
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Keep" }), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Keep" }), { key: "Escape" });
    expect(screen.getByText("1 edit to write into 1 file")).toBeTruthy();
  });
});

/** The first group's own box, that selects it whole. */
const whole = () =>
  screen
    .getAllByRole("checkbox", { name: /^Select / })
    .find((c) => !c.getAttribute("aria-label")?.endsWith(".jpg")) as HTMLElement;

/** A camera as a picture's gear names it. */
const cameraGear = (name: string) => [{ kind: "camera", name }];

/** The pictures with files here, each taken at this time. */
const timed = (): AlbumMedia => ({
  ...MEDIA,
  pictures: MEDIA.pictures.map((p, i) =>
    p.stack
      ? Object.assign({}, p, {
          facts: Object.assign({}, p.facts, { taken: `2024-12-24 1${i}:00:00`, zone: "-03:00" }),
        })
      : p,
  ),
});

describe("every way through the tools", { tags: ["sanity"] }, () => {
  test("Time and place opens a picture; Shift time and Set place close once they hold", async () => {
    tool.media = timed();
    drawIn("fill");
    await grid();
    fireEvent.click(screen.getByRole("radio", { name: "Time and place" }));
    const thumbs = await screen.findAllByRole("button", { name: /^a\.jpg, / });
    const img = document.querySelector(".tp-img img");
    if (img) fireEvent.error(img);
    fireEvent.doubleClick(thumbs[0] as HTMLElement);
    expect(await screen.findByRole("region", { name: "a.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    await grid();
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    select("a.jpg");
    const bulk = screen.getByRole("region", { name: "1 selected" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Time" }));
    fireEvent.change(within(bulk).getByLabelText("Shift by"), { target: { value: "+1h" } });
    fireEvent.submit(within(bulk).getByRole("form"));
    await waitFor(() => expect(within(bulk).queryByRole("form")).toBeNull());
    fireEvent.click(within(bulk).getByRole("button", { name: "Place" }));
    fireEvent.change(within(bulk).getByRole("combobox"), { target: { value: "Ushuaia" } });
    fireEvent.click(await within(bulk).findByRole("button", { name: /^Ushuaia.*Town/ }));
    fireEvent.click(within(bulk).getByRole("button", { name: "Set place" }));
    await waitFor(() => expect(within(bulk).queryByRole("form")).toBeNull());
    // Escape in Set place closes it as well.
    fireEvent.click(within(bulk).getByRole("button", { name: "Place" }));
    fireEvent.keyDown(within(bulk).getByRole("combobox"), { key: "Escape" });
    expect(within(bulk).queryByRole("form")).toBeNull();
  });

  test("at Wide, a picture opened as a screen goes in place under its row", async () => {
    panel.keep(ALBUM, (k) => ({ ...k, view: { name: "one", id: "/f/b.jpg" } }));
    drawIn("fill", [1], PAGE, "wide");
    expect(await screen.findByRole("region", { name: "b.jpg" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open b.jpg" })).toBeTruthy();
  });

  test("a word typed in a line goes on Enter; guesses filled for you, and times guessed", async () => {
    tool.fill = [0, 1, 2, 3].map((target) => ({
      target,
      set: { town: "Ushuaia", country: "Argentina", taken: "2024-12-24 10:00:00", zone: "-03:00" },
      reasons: ["from a.jpg"],
      notes: [
        { reason: "from a.jpg", facts: ["place"], sure: true },
        { reason: "near", facts: ["taken"] },
      ],
    }));
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    await within(rowOf("b.jpg")).findByRole("button", { name: "Accept Time" });
    const words = screen.getByLabelText("Words for b.jpg");
    fireEvent.focus(words);
    fireEvent.change(words, { target: { value: "Seal" } });
    fireEvent.keyDown(words, { key: "Enter" });
    expect(await screen.findByText("Words of b.jpg: saved for Publish")).toBeTruthy();
    cleanup();
    draw();
    await grid();
    await within(rowOf("b.jpg")).findByRole("button", { name: "Accept Time" });
  });
});

describe("the room the list has", { tags: ["sanity"] }, () => {
  test("rows where a table would be tight; every column where Full has the room", async () => {
    type Seen = (e: { contentRect: { width: number } }[]) => void;
    // Every box watched for its width (the list's among them) is told the same.
    const watching: Seen[] = [];
    const wide = (width: number): void =>
      act(() => {
        for (const seen of watching.slice()) seen([{ contentRect: { width } }]);
      });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(f: Seen) {
          watching.push(f);
        }
        observe() {}
        disconnect() {}
      },
    );
    // The list measures itself as it is first drawn: a narrow one is rows from the start.
    const size = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 700 } as DOMRect);
    drawIn("fill", [1], PAGE, "full");
    await grid();
    expect(screen.queryByRole("table")).toBeNull();
    size.mockRestore();
    wide(700);
    expect(screen.queryByRole("table")).toBeNull();
    expect(rowOf("a.jpg").tagName).toBe("LI");
    // The rows take the arrow keys, as the table did before the list changed shape.
    rowOf("a.jpg").focus();
    fireEvent.keyDown(rowOf("a.jpg"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(rowOf("b.jpg"));
    wide(1200);
    expect(screen.getByRole("columnheader", { name: "Gear" })).toBeTruthy();
    rowOf("a.jpg").focus();
    fireEvent.keyDown(rowOf("a.jpg"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(rowOf("b.jpg"));
    wide(900);
    expect(screen.queryByRole("columnheader", { name: "Gear" })).toBeNull();
  });

  test("a row's thumbnail closes the picture it opened in place, as a table's line does", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const size = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 700 } as DOMRect);
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    size.mockRestore();
    expect(rowOf("b.jpg").tagName).toBe("LI");
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    expect(await screen.findByRole("region", { name: "b.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "b.jpg" })).toBeNull());
  });
});

describe("the copies' memory", { tags: ["sanity"] }, () => {
  test("what they carried, unreadable, is none; a change while they run is made next", async () => {
    tool.disk = { held: "not a list", carried: "not a list" };
    let answer: (() => void) | undefined;
    const slow = new Promise<void>((r) => {
      answer = r;
    });
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/album-sync/preview") && heard("POST /album-sync/preview").length === 0)
        await slow;
      return plain(url, init);
    });
    drawIn("fill");
    await grid();
    wordsOf("a.jpg", "Pack ice");
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    wordsOf("a.jpg", "Berg");
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    answer?.();
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(2), {
      timeout: COPIES_WAIT * 8,
    });
    expect(heard("POST /album-sync/preview")[0]?.body).toMatchObject({
      held: [{ set: { alt: "Pack ice" } }, { set: { alt: "Berg" } }],
    });
  });

  test("never replace the site's words in the background: those files wait for Send", async () => {
    tool.sync = SYNC({
      send: [],
      update: [
        {
          name: "a.jpg",
          file: "/f/a.jpg",
          outcome: "details changed",
          replaces: [{ field: "alt", site: "Typed", file: "Ice" }],
        },
        { name: "b.jpg", file: "/f/b.jpg", outcome: "re-edited" },
        { name: "c.jpg", outcome: "details changed", replaces: [] },
      ],
    });
    draw();
    await grid();
    fireEvent.click(screen.getByRole("checkbox", { name: "a.jpg goes on the site" }));
    await waitFor(() => expect(heard("POST /album-sync/preview")).toHaveLength(2), {
      timeout: COPIES_WAIT * 8,
    });
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({
      album: ALBUM,
      held: [],
      leave: ["/f/a.jpg"],
    });
    await waitFor(() => expect(heard("POST /previews/c1/run")).toHaveLength(1));
    // Discarded, an edit's words do come from the file again: nothing waits.
    tool.calls = [];
    toStage("Fill in");
    wordsOf("a.jpg", "Pack ice");
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    toStage("Check");
    discard();
    await waitFor(() => expect(heard("POST /previews/c1/run").length).toBeGreaterThan(1), {
      timeout: COPIES_WAIT * 8,
    });
    const last = heard("POST /album-sync/preview")[0]?.body as {
      dropped?: unknown;
      leave?: unknown;
    };
    expect(last.dropped).toBeTruthy();
    expect(last).not.toHaveProperty("leave");
  });
});

describe("every way's other turn", { tags: ["sanity"] }, () => {
  test("keys besides Escape leave each box be; a selection undone; grouped by camera", async () => {
    drawIn("fill");
    await grid();
    select("a.jpg");
    const bulk = screen.getByRole("region", { name: "1 selected" });
    fireEvent.click(within(bulk).getByRole("button", { name: "Time" }));
    fireEvent.keyDown(within(bulk).getByRole("form"), { key: "a" });
    expect(within(bulk).getByRole("form")).toBeTruthy();
    // Escape in the words box closes it alone.
    fireEvent.click(within(bulk).getByRole("button", { name: "Words" }));
    fireEvent.keyDown(within(bulk).getByLabelText("Words for 1 picture"), { key: "a" });
    fireEvent.keyDown(within(bulk).getByLabelText("Words for 1 picture"), { key: "Escape" });
    expect(within(bulk).queryByLabelText("Words for 1 picture")).toBeNull();
    fireEvent.click(within(bulk).getByRole("button", { name: "Tags" }));
    fireEvent.keyDown(within(bulk).getByRole("combobox"), { key: "a" });
    expect(within(bulk).getByRole("combobox")).toBeTruthy();
    // ⌘ on the one selected takes it off.
    select("a.jpg", "add");
    expect(screen.queryByRole("region", { name: /selected$/ })).toBeNull();
    fireEvent.click(whole());
    fireEvent.click(whole());
    expect(screen.queryByRole("region", { name: /selected$/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "a" });
    expect(screen.getByRole("searchbox")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Group by" }));
    fireEvent.click(screen.getByRole("radio", { name: "Camera" }));
    expect(heads()).toContain("No camera");
  });

  test("an empty tag adds nothing; Next past the last stays; a cover set alone; ticks of the site's own", async () => {
    drawIn("fill");
    await grid();
    const empty = picker("b.jpg");
    fireEvent.click(screen.getByRole("radio", { name: "Scene" }));
    fireEvent.keyDown(empty, { key: "Enter" });
    fireEvent.keyDown(empty, { key: "ArrowDown" });
    fireEvent.keyDown(empty, { key: "Escape" });
    expect(screen.queryByText(/saved for Publish/)).toBeNull();
    const names = screen.getAllByRole("button", { name: /^Open / }).map((b) => b.title);
    fireEvent.click(screen.getByRole("button", { name: `Open ${names.at(-1)}` }));
    const one = await screen.findByRole("region", { name: names.at(-1) as string });
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(screen.getByRole("region", { name: names.at(-1) as string })).toBe(one);
    await idle();
  });

  test("at Wide, a picture opened in place closes; Write and Send pressed twice go once", async () => {
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    fireEvent.click(await screen.findByRole("button", { name: "Close b.jpg" }));
    expect(screen.queryByRole("region", { name: "b.jpg" })).toBeNull();
    // Its Open, pressed again, closes it as well.
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    await screen.findByRole("region", { name: "b.jpg" });
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "b.jpg" })).toBeNull());
    wordsOf("a.jpg", "Pack ice");
    toStage("Check");
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    const write = await screen.findByRole("button", { name: "Write into 1 file" });
    fireEvent.click(write);
    fireEvent.click(write);
    expect(await screen.findByText("Written into 1 photo file.")).toBeTruthy();
    expect(heard("POST /previews/e1/run")).toHaveLength(1);
    cleanup();
    render(
      createElement(panel.Send, {
        album: "studio/clients/lee",
        onBack: () => undefined,
        onDone: () => undefined,
      }),
    );
    const send = await screen.findByRole("button", { name: /^Send/ });
    fireEvent.click(send);
    fireEvent.click(send);
    await idle();
    expect(heard("POST /previews/c1/run")).toHaveLength(1);
  });

  test("a client gallery is ticked like an album: Choose ticks, Fill in has the ticked, Send their edits", async () => {
    // Choose shows each photo's tick, and a tick goes to the gallery's own list.
    gallery("choose");
    await grid();
    fireEvent.click(tick("d.jpg"));
    expect(await screen.findByText("1 picture ticked")).toBeTruthy();
    expect(heard("POST /albums/ticked")[0]?.body).toMatchObject({
      album: "studio/clients/lee",
      on: [{ name: "d.jpg", file: "/f/d.jpg" }],
    });
    // Selected photos are ticked from the bar too.
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a.jpg" }));
    expect(
      within(screen.getByRole("region", { name: "1 selected" })).getByRole("button", {
        name: "Untick",
      }),
    ).toBeTruthy();
    cleanup();
    await newTab();
    // Fill in lists only the ticked: a photo not sent needs nothing filled in.
    gallery("fill");
    await grid();
    expect(shown()).not.toContain("d.jpg");
    expect(shown()).toContain("b.jpg");
    // A tag set there waits for the files: Send's stage writes it or lets it go.
    const box = picker("b.jpg");
    fireEvent.change(box, { target: { value: "Seal" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Stages" })).getByRole("button", {
        name: /^Send: /,
      }),
    );
    expect(await screen.findByRole("button", { name: "Send now" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Discard edits" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save originals only" }));
    fireEvent.click(await screen.findByRole("button", { name: "Write into 1 file" }));
    expect(await screen.findByText("Written into 1 photo file.")).toBeTruthy();
    // Written: nothing waits, so the stage is the Send alone, read again.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Discard edits" })).toBeNull());
    expect(await screen.findByRole("button", { name: "Send now" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save originals only" })).toBeNull();
    await idle();
  });

  test("a client gallery's tag makes no copies; a guess's time in full at Full", async () => {
    gallery();
    await grid();
    const box = picker("b.jpg");
    fireEvent.change(box, { target: { value: "Seal" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await act(() => new Promise((r) => setTimeout(r, COPIES_WAIT * 1.5)));
    expect(heard("POST /album-sync/preview")).toHaveLength(0);
    cleanup();
    tool.fill = [0, 1, 2, 3].map((target) => ({
      target,
      set: { taken: "2024-12-24 10:00:00", zone: "-03:00" },
      reasons: ["near"],
      notes: [{ reason: "near", facts: ["taken"] }],
    }));
    drawIn("fill", [1], PAGE, "full");
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    expect(await screen.findAllByRole("button", { name: "Accept Time" })).toBeTruthy();
  });
});

/** The album's pictures with stars, tags and a second folder. */
const rated = () => {
  const more: Record<string, Record<string, unknown>> = {
    "/f/a.jpg": { rating: 5, what: ["Penguins"], taken: "2024-12-24 10:18:00" },
    "/f/b.jpg": { scene: ["Ice"] },
    "/f/d.jpg": { rating: 2 },
  };
  tool.media = {
    ...MEDIA,
    pictures: MEDIA.pictures.map((p) =>
      Object.assign({}, p, {
        facts: Object.assign({}, p.facts, more[p.id]),
        ...(p.id === "/f/b.jpg" ? { stack: stackOf("/g/b.jpg") } : {}),
      }),
    ),
  };
};

describe("every way's last turn", { tags: ["sanity"] }, () => {
  test("Choose's bar: by rating, by stars, by a tag of either group, by folder; none match", async () => {
    rated();
    drawIn("choose");
    await grid();
    // The list by day says a clock alone, under its day's head; by rating, with no day's head,
    // each line says its date.
    fireEvent.click(within(views()).getByRole("radio", { name: "List" }));
    expect(whenOf("a.jpg")).toMatch(/^\d\d:\d\d$/);
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "rating" } });
    expect(shown()[0]).toBe("a.jpg");
    expect(whenOf("a.jpg")).toMatch(/^[A-Z][a-z]{2} \d+, \d\d:\d\d/);
    fireEvent.click(within(views()).getByRole("radio", { name: "Grid" }));
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Stars"), { target: { value: "4" } });
    expect(shown()).toEqual(["a.jpg"]);
    // No stars at all is a choice of its own.
    fireEvent.change(screen.getByLabelText("Stars"), { target: { value: "0" } });
    expect(shown()).not.toContain("a.jpg");
    fireEvent.change(screen.getByLabelText("Stars"), { target: { value: "" } });
    const tag = screen.getByLabelText("Tag");
    expect([...tag.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Scene", "What"]);
    fireEvent.change(tag, { target: { value: "scene|Ice" } });
    expect(shown()).toEqual(["b.jpg"]);
    fireEvent.change(tag, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "/g" } });
    expect(shown()).toEqual(["b.jpg"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing" } });
    expect(screen.getByText("None match. Clear filters to see every picture.")).toBeTruthy();
    // Clear filters drops the folder and the search at once; the view and its order stay.
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(shown()).toContain("a.jpg");
    expect((screen.getByLabelText("Folder") as HTMLSelectElement).value).toBe("");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });

  test("a filter no picture has any more still shows in its menu, and clears there", async () => {
    // Kept from before: a tag since removed, a person, a camera and a folder since detached.
    panel.keep(ALBUM, (k) => ({
      ...k,
      stage: "choose",
      choose: {
        view: "grid",
        sort: "day",
        pick: "all",
        tag: "what|Whales",
        person: "people|Ada",
        camera: "Old one",
        folder: "/gone/away",
      },
    }));
    draw();
    await screen.findByText("None match. Clear filters to see every picture.");
    expect(picked("Tag")).toBe("Whales");
    expect(picked("People")).toBe("Ada");
    expect(picked("Camera")).toBe("Old one");
    expect(picked("Folder")).toBe("away");
    // Each goes back to Any in its own menu, and the value no picture has leaves the menu.
    fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("People"), { target: { value: "" } });
    expect(within(screen.getByLabelText("People")).queryByText("Ada")).toBeNull();
    fireEvent.change(screen.getByLabelText("Camera"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "" } });
    expect(shown()).toContain("a.jpg");
    // The list of edits that wait is read once the pictures are: on a busy machine its answer
    // can come after these lines, so the test ends once it has been asked for and taken in.
    await waitFor(() => expect(heard("GET /cloud-edit/waiting").length).toBeGreaterThan(0));
  });

  test("Choose's tools: a tile's circle, a day ticked whole, Tick for those selected", async () => {
    drawIn("choose");
    await grid();
    // Tick for pictures already ticked asks nothing.
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a.jpg" }));
    fireEvent.click(
      within(screen.getByRole("region", { name: "1 selected" })).getByRole("button", {
        name: "Tick",
      }),
    );
    expect(heard("POST /albums/ticked")).toHaveLength(0);
    fireEvent.click(screen.getByRole("radio", { name: /^Ticked/ }));
    expect(shown()).not.toContain("d.jpg");
    fireEvent.click(screen.getByRole("radio", { name: /^All/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a.jpg" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select d.jpg" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select b.jpg" }), { shiftKey: true });
    expect(screen.getByRole("region", { name: /selected$/ })).toBeTruthy();
    const bulk = screen.getByRole("region", { name: /selected$/ });
    fireEvent.click(within(bulk).getByRole("button", { name: "Tick" }));
    await waitFor(() => expect(heard("POST /albums/ticked")).toHaveLength(1));
    // A ⇧ press on a tile selects no words on the way.
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, shiftKey: true });
    rowOf("d.jpg").dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const day = screen.getAllByRole("checkbox", { name: /^Tick / })[0] as HTMLElement;
    fireEvent.click(day);
    await waitFor(() => expect(heard("POST /albums/ticked").length).toBeGreaterThan(1));
    // Space on a tile selects it; Enter opens it.
    fireEvent.keyDown(rowOf("d.jpg"), { key: " " });
    expect(screen.getByRole("region", { name: "1 selected" })).toBeTruthy();
    fireEvent.keyDown(rowOf("d.jpg"), { key: "Enter" });
    expect(await screen.findByRole("region", { name: "d.jpg" })).toBeTruthy();
  });

  test("the arrows: ↓ and ↑ between rows, → and ← inside one; a text box keeps its own", async () => {
    drawIn("fill");
    await grid();
    const a = rowOf("a.jpg");
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowDown" });
    expect(document.activeElement).toBe(rowOf("b.jpg"));
    fireEvent.keyDown(rowOf("b.jpg"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: "ArrowUp" });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: "ArrowRight" });
    const first = document.activeElement as HTMLElement;
    expect(a.contains(first) && first !== a).toBe(true);
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).not.toBe(first);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: "End" });
    expect(document.activeElement).toBe(rowOf("gone"));
    fireEvent.keyDown(rowOf("gone"), { key: "Home" });
    expect(document.activeElement).toBe(a);
    const words = screen.getByLabelText("Words for a.jpg");
    words.focus();
    fireEvent.keyDown(words, { key: "ArrowDown" });
    fireEvent.keyDown(words, { key: "ArrowRight" });
    expect(document.activeElement).toBe(words);
  });

  test("a cell's place and time open beside it: Escape back to it, a press outside, a time held", async () => {
    const clock = { taken: "2024-12-24 10:00:00", zone: "-03:00" };
    tool.media = {
      ...MEDIA,
      pictures: MEDIA.pictures.map((p) =>
        p.id === "/f/a.jpg"
          ? Object.assign({}, p, { facts: Object.assign({}, p.facts, clock) })
          : p,
      ),
    };
    drawIn("fill", [1], PAGE, "wide");
    await grid();
    const place = within(rowOf("a.jpg")).getByRole("button", {
      name: /^Change the place of a.jpg/,
    });
    fireEvent.click(place);
    const box = await screen.findByRole("dialog", { name: "Place of a.jpg" });
    expect(box.contains(document.activeElement)).toBe(true);
    // Other keys, or an Escape something inside it took, leave it open.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "a" });
    const taken = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    taken.preventDefault();
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(taken);
    });
    expect(screen.getByRole("dialog", { name: "Place of a.jpg" })).toBe(box);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Place of a.jpg" })).toBeNull();
    expect(document.activeElement).toBe(place);
    fireEvent.click(place);
    await screen.findByRole("dialog", { name: "Place of a.jpg" });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Place of a.jpg" })).toBeNull();
    fireEvent.click(
      within(rowOf("a.jpg")).getByRole("button", { name: /^Change the time of a.jpg/ }),
    );
    const time = await screen.findByRole("dialog", { name: "Time of a.jpg" });
    // The picture's own time fields, and Shift time from them.
    expect(within(time).getByLabelText("Time of day")).toHaveProperty("value", "10:00:00");
    fireEvent.click(within(time).getByRole("button", { name: "Shift or change zone" }));
    const form = within(time).getByRole("form", { name: "Shift time" });
    fireEvent.change(within(form).getAllByRole("textbox")[0] as HTMLElement, {
      target: { value: "+1h" },
    });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Time of a.jpg" })).toBeNull());
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Change the time of a.jpg/);
    // At Panel, a row's cells open them too; so does one picture's.
    cleanup();
    await newTab();
    drawIn("fill");
    await grid();
    fireEvent.click(within(rowOf("b.jpg")).getByRole("button", { name: "Add a place to b.jpg" }));
    expect(await screen.findByRole("dialog", { name: "Place of b.jpg" })).toBeTruthy();
    // A picture with no time is given one: typed, held, and the fields close.
    fireEvent.click(within(rowOf("b.jpg")).getByRole("button", { name: "Add a time to b.jpg" }));
    const none = await screen.findByRole("dialog", { name: "Time of b.jpg" });
    fireEvent.change(within(none).getByLabelText("Date"), { target: { value: "2024-12-24" } });
    fireEvent.change(within(none).getByLabelText("Time of day"), { target: { value: "9:05" } });
    fireEvent.click(within(none).getByRole("button", { name: "Set time" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Time of b.jpg" })).toBeNull());
    expect(
      within(rowOf("b.jpg")).getByRole("button", { name: /^Change the time of b.jpg/ }),
    ).toBeTruthy();
    fireEvent.click(within(rowOf("b.jpg")).getByRole("button", { name: "b.jpg: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    const one = await screen.findByRole("region", { name: "b.jpg" });
    fireEvent.click(within(one).getByRole("button", { name: "Add a place to b.jpg" }));
    expect(await screen.findByRole("dialog", { name: "Place of b.jpg" })).toBeTruthy();
    fireEvent.click(within(one).getByRole("button", { name: /^Change the time of b.jpg/ }));
    expect(await screen.findByRole("dialog", { name: "Time of b.jpg" })).toBeTruthy();
    // At Full, the table's.
    cleanup();
    await newTab();
    drawIn("fill", [1], PAGE, "full");
    await grid();
    fireEvent.click(within(rowOf("b.jpg")).getByRole("button", { name: "Add a place to b.jpg" }));
    expect(await screen.findByRole("dialog", { name: "Place of b.jpg" })).toBeTruthy();
    fireEvent.click(
      within(rowOf("b.jpg")).getByRole("button", { name: /^Change the time of b.jpg/ }),
    );
    expect(await screen.findByRole("dialog", { name: "Time of b.jpg" })).toBeTruthy();
    await idle();
  });

  test("a list of choices opens on the one that is on, stays open for the arrows, closes on Enter", async () => {
    drawIn("fill");
    await grid();
    const sort = screen.getByRole("button", { name: "Sort" });
    expect(sort.hasAttribute("aria-controls")).toBe(false);
    fireEvent.click(sort);
    expect(document.getElementById(sort.getAttribute("aria-controls") ?? "")).toBeTruthy();
    const time = screen.getByRole<HTMLInputElement>("radio", { name: "Time" });
    expect(time.checked).toBe(true);
    expect(document.activeElement).toBe(time);
    // As a browser does it: the arrow moves to the next choice and picks it.
    fireEvent.keyDown(time, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("radio", { name: "Name" }));
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Name" }).checked).toBe(true);
    fireEvent.keyDown(screen.getByRole("radio", { name: "Name" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("radio", { name: "Rating" }));
    fireEvent.keyDown(screen.getByRole("radio", { name: "Rating" }), { key: "Enter" });
    expect(screen.queryByRole("radio", { name: "Rating" })).toBeNull();
    expect(document.activeElement).toBe(sort);
    // A press picks and closes.
    fireEvent.click(sort);
    fireEvent.click(screen.getByRole("radio", { name: "Time" }));
    expect(screen.queryByRole("radio", { name: "Time" })).toBeNull();
    // At the panel's left edge the box hangs from the button's left side.
    const bars = document.querySelector(".pw-bars") as HTMLElement;
    vi.spyOn(bars, "getBoundingClientRect").mockReturnValue({ left: 10 } as DOMRect);
    fireEvent.click(sort);
    expect(screen.getByRole("dialog", { name: "Sort" }).dataset["side"]).toBe("start");
  });

  test("a disclosure closes on Escape, its button focused, or on a press outside", async () => {
    drawIn("fill");
    await grid();
    const group = screen.getByRole("button", { name: "Group by" });
    fireEvent.click(group);
    const camera = screen.getByRole("radio", { name: "Camera" });
    fireEvent.keyDown(camera, { key: "a" });
    fireEvent.keyDown(camera, { key: "Escape" });
    expect(screen.queryByRole("radio", { name: "Camera" })).toBeNull();
    expect(document.activeElement).toBe(group);
    fireEvent.click(group);
    fireEvent.pointerDown(group);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("radio", { name: "Camera" })).toBeNull();
  });

  test("pages far off the screen are stand-ins; the bars give their height", async () => {
    let near: ((e: { isIntersecting: boolean }[]) => void)[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(f: (e: { isIntersecting: boolean }[]) => void) {
          near.push(f);
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "ResizeObserver",
      class {
        readonly f: (e: unknown[]) => void;
        constructor(f: (e: unknown[]) => void) {
          this.f = f;
        }
        observe() {
          this.f([{ contentRect: { width: 400, height: 300 } }]);
        }
        disconnect() {}
      },
    );
    drawIn("fill");
    await grid();
    expect(
      document.querySelector<HTMLElement>(".pw-root")?.style.getPropertyValue("--pw-bars"),
    ).toMatch(/px$/);
    // Not yet seen near the screen: nothing is drawn but its stand-in.
    expect(document.querySelector("[data-page=empty]")).toBeTruthy();
    expect(document.querySelector("[data-row]")).toBeNull();
    act(() => {
      for (const f of near) f([{ isIntersecting: true }]);
    });
    // Drawn, each row is a stop of its own.
    await waitFor(() => expect(rowOf("a.jpg").tabIndex).toBe(0));
    rowOf("a.jpg").focus();
    // Off the screen, a page that holds the focus stays drawn.
    act(() => {
      for (const f of near) f([{ isIntersecting: false }]);
    });
    expect(rowOf("a.jpg")).toBe(document.activeElement);
    near = [];
  });

  test("what was said clears a while after; files that can't be listed are counted", async () => {
    tool.media = { ...MEDIA, skipped: { count: 2 } } as AlbumMedia;
    drawIn("choose");
    await grid();
    expect(screen.getByText("2 files not shown")).toBeTruthy();
    toStage("Fill in");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      wordsOf("a.jpg", "Pack ice");
      expect(screen.getByText("Words of a.jpg: saved for Publish")).toBeTruthy();
      act(() => vi.advanceTimersByTime(8000));
      expect(screen.queryByText("Words of a.jpg: saved for Publish")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
