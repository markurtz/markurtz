// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's live side, over a stand-in tool: Changes and Publish at the foot, Changes with Undo
// and Undo all, Publish from what goes live to its pull request being live, and Needs you,
// History and Activity, each opening its place.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentType, createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CatchUp, ChangesView, Publishing, Standing } from "../../../../src/site/panel/api.ts";
import type { ToolProps } from "../../../../src/site/panel/registry.ts";
import { readPlace } from "../../../../src/site/panel/state.ts";
import { pageLoad } from "../../../helpers/page-load.ts";

/** The panel's modules, as this page loaded them. */
const modules = async () => ({
  ...(await import("../../../../src/site/panel/live.tsx")),
  ...(await import("../../../../src/site/panel/registry.ts")),
  ...(await import("../../../../src/site/panel/pictures/model.ts")),
  ...(await import("../../../../src/site/panel/publishAs.ts")),
});
let panel: Awaited<ReturnType<typeof modules>>;

/** The page loads: what the tab stored is still there. */
const reload = async (): Promise<void> => {
  panel = await pageLoad(modules);
  panel.addLive();
};

/** The page opens in a new tab: nothing of the one before is left. */
const newTab = async (): Promise<void> => {
  sessionStorage.clear();
  await reload();
};

const TALK = "/professional/speaking/a-talk/";

/** What the foot's Publish says it sends of the changes below: About and the settings. */
const SENDS = "Publish 1 page and the site settings";

const VIEW: ChangesView = {
  changes: [
    {
      folder: "about",
      address: "/about/",
      title: "About me",
      files: [
        {
          file: "about/page.yaml",
          how: "changed",
          stamp: "s1",
          fields: [
            { path: ["title"], name: "Title", how: "changed" },
            {
              path: ["body"],
              name: "Text",
              how: "changed",
              rows: { added: 1, changed: 0, removed: 2 },
            },
            // A field with row counts of none is said by its change alone. Each field's path is
            // its own, as the tool lists them.
            {
              path: ["lede"],
              name: "Body",
              how: "changed",
              rows: { added: 0, changed: 0, removed: 0 },
            },
          ],
        },
        { file: "about/media.yaml", how: "added", stamp: "s2" },
      ],
    },
    { folder: undefined, title: "site.yaml", files: [{ file: "site.yaml", how: "removed" }] },
  ],
  failed: [
    {
      row: "details",
      message: "facts.org: unknown",
      page: "professional/speaking/a-talk",
      address: TALK,
      title: "A talk",
    },
  ],
  warnings: [
    {
      row: "body.0",
      message: "line 2: ⟦x⟧ is held",
      warn: true,
      page: "about",
      address: "/about/",
      title: "About me",
    },
  ],
  staged: 2,
  clashes: [],
  code: [],
  dev: false,
};

/** The stand-in tool: each route's answer, and the calls it heard. */
interface Tool {
  changes: ChangesView | { error: string };
  undo: number;
  publishing: Publishing[];
  standing: Standing[];
  catching: CatchUp | undefined;
  caught: CatchUp | undefined;
  calls: string[];
  bodies: unknown[];
  /** Holds each undo's answer until it settles. */
  hold?: Promise<void>;
}
let tool: Tool;
const assigned: string[] = [];

beforeEach(async () => {
  await newTab();
  tool = {
    changes: VIEW,
    undo: 200,
    publishing: [{ state: "idle" }],
    standing: [],
    catching: { state: "current" },
    caught: undefined,
    calls: [],
    bodies: [],
  };
  vi.stubGlobal("location", { ...globalThis.location, assign: (a: string) => assigned.push(a) });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api/site", "");
    tool.calls.push(`${init?.method ?? "GET"} ${path}`);
    if (init?.body) tool.bodies.push(JSON.parse(String(init.body)));
    if (path.startsWith("/publish/take-back/"))
      return tool.undo === 200
        ? Response.json({
            number: 3,
            title: "content: update About",
            files: [
              { file: "about/page.yaml", added: false },
              { file: "lab/new/page.yaml", added: true },
            ],
          })
        : Response.json({ error: "pull request #3 isn't live" }, { status: 400 });
    if (path === "/publish/take-back")
      return tool.undo === 200
        ? Response.json({ number: 9, url: "https://github.com/x/y/pull/9" })
        : Response.json({ error: "pull request #3 isn't live" }, { status: 400 });
    if (path === "/needs/pages")
      return Response.json([
        { album: "studio/albums/ice", address: "/studio/albums/ice/", title: "Ice" },
        { album: "studio/albums/torn", address: "/studio/albums/torn/", title: "Torn" },
      ]);
    if (path === "/_manage/api/albums")
      return Response.json({
        albums: [
          { id: "studio/albums/ice", folders: 1 },
          { id: "studio/albums/torn", folders: 1 },
        ],
      });
    if (path === "/_manage/api/albums/media?id=studio%2Falbums%2Fice")
      return Response.json({ pictures: [] });
    if (path === "/_manage/api/held" && init?.method === "PUT")
      return Response.json({ kept: true, version: "v1" });
    if (path.startsWith("/_manage/api/held?"))
      return Response.json({ held: [], carried: [], version: "" });
    if (path === "/changes")
      return "error" in tool.changes
        ? Response.json(tool.changes, { status: 500 })
        : Response.json(tool.changes);
    if (path === "/changes/delete-page" || path === "/changes/put-back")
      return tool.undo === 200
        ? Response.json(path.endsWith("put-back") ? { put: true } : [])
        : Response.json({ error: "moved" }, { status: tool.undo });
    if (path.startsWith("/changes/undo")) await tool.hold;
    if (path.startsWith("/changes/undo"))
      return tool.undo === 200
        ? Response.json([])
        : Response.json({ error: "moved" }, { status: tool.undo });
    if (path === "/publish/clear") {
      tool.publishing = [{ state: "idle" }];
      return Response.json({ state: "idle" });
    }
    if (path === "/publish") {
      const now =
        tool.publishing.length > 1 ? (tool.publishing.shift() as Publishing) : tool.publishing[0];
      return Response.json(now, { status: init?.method === "POST" ? 202 : 200 });
    }
    if (path === "/catch-up") {
      const now = init?.method === "POST" ? tool.caught : tool.catching;
      return now
        ? Response.json(now)
        : Response.json({ error: "git fetch failed" }, { status: 502 });
    }
    if (path.startsWith("/published/")) {
      const now = tool.standing.length > 1 ? tool.standing.shift() : tool.standing[0];
      return now ? Response.json(now) : Response.json({ error: "gh failed" }, { status: 502 });
    }
    if (path === "/needs")
      return Response.json([
        {
          address: TALK,
          title: "A talk",
          row: "details",
          message: "facts.org: unknown",
          kind: "failed",
        },
        {
          address: "/about/",
          title: "About me",
          row: "pictures",
          message: "a.jpg waits as a draft",
          kind: "draft",
        },
      ]);
    if (path.startsWith("/history"))
      return Response.json([
        {
          at: "2026-12-23T01:00:00Z",
          kind: "commit",
          what: "content: start",
          who: "Mark Kurtz",
          commit: "abc1234",
        },
        {
          at: "2026-12-22T01:00:00Z",
          kind: "publish",
          what: "content: update About",
          url: "https://github.com/x/y/pull/3",
        },
        { at: "2026-12-21T01:00:00Z", kind: "deleted", what: "notes.md · About", trash: "t2" },
        // A Publish whose pull request isn't known: nothing to take back.
        { at: "2026-12-20T01:00:00Z", kind: "publish", what: "content: an early send" },
      ]);
    if (path === "/activity")
      return Response.json([
        {
          at: "2026-12-23T02:00:00Z",
          kind: "save",
          what: "title",
          folder: "about",
          address: "/about/",
          title: "About me",
        },
        {
          at: "2026-12-23T01:00:00Z",
          kind: "publish",
          what: "content: update About",
          url: "https://x/pull/3",
        },
        {
          at: "2026-12-22T01:00:00Z",
          kind: "deleted",
          what: "New",
          folder: "lab/new",
          trash: "t1",
        },
      ]);
    return Response.json({ error: "no route" }, { status: 404 });
  });
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  assigned.length = 0;
});

/** Waits until an undo is done: its buttons answer again. */
const idle = () => waitFor(() => expect(screen.queryByText("Putting it back…")).toBeNull());

/** A registered screen, or a part of the foot. */
const shownAs = (id: string, foot = false): ComponentType<ToolProps> =>
  (foot
    ? panel.footOf().find((p) => p.id === id)?.Part
    : panel.screenOf(id)?.Screen) as ComponentType<ToolProps>;

/** Draws a registered screen or foot part as the panel would, at /about/. */
const draw = (id: string, foot = false, changed = 0) => {
  const go = vi.fn<ToolProps["go"]>();
  const props = { address: "/about/", page: undefined, go, changed };
  const view = render(createElement(shownAs(id, foot), props));
  return { go, view, props };
};

/** The tool's last run, done, with its pull request's number. */
const ranTo = (number: number): Publishing => ({
  state: "done",
  published: {
    branch: "content/2026-12-23",
    number,
    url: `https://x/pull/${number}`,
    title: "t",
    folders: [],
    opened: true,
    uploaded: { sent: [], dropped: [], lost: [] },
    files: [],
    blobs: {},
  },
});

/** A part's tick in Changes. */
const box = (name: string) =>
  screen.getByRole("checkbox", { name: `Publish ${name}` }) as HTMLInputElement;

/** The pages of the Changes view kept for the next page load. */
const kept = (): unknown =>
  (JSON.parse(sessionStorage.getItem("manage:changes") ?? "{}") as { view?: ChangesView }).view
    ?.changes;

/** History's Take back on the About Publish. */
const takeBackButton = () =>
  screen.getByRole("button", { name: "Take back content: update About" });

/** A page new to the site, as Changes lists it. */
const added = (folder: string, title: string) => ({
  folder,
  address: `/${folder}/`,
  title,
  files: [{ file: `${folder}/page.yaml`, how: "added" as const, stamp: `${folder}1` }],
});

describe("the foot", { tags: ["smoke"] }, () => {
  test("held picture edits count on their page's card, and a page with only those is listed", async () => {
    tool.changes = {
      ...VIEW,
      failed: [],
      held: [
        { folder: "about", address: "/about/", title: "About me", held: 3 },
        { folder: "studio/albums/ice", address: "/studio/albums/ice/", title: "Ice", held: 2 },
      ],
    };
    draw("changes", true);
    // One line each for the edits waiting, however many, over the five of the files.
    expect(await screen.findByRole("button", { name: "Changes: 7" })).toBeTruthy();
    draw("changes");
    const cards = ["About me", "Ice", "Site settings"].map((name) =>
      screen.getByRole("region", { name }),
    );
    expect(cards.map((c) => c.querySelector(".ch-count")?.textContent)).toEqual([
      "5 changes",
      "1 change",
      "1 change",
    ]);
    expect(within(cards[0] as HTMLElement).getByText(/^3 edits to write/)).toBeTruthy();
    expect(within(cards[1] as HTMLElement).getByText(/^2 edits to write/)).toBeTruthy();
    await act(async () => undefined);
  });

  test("a part unticked before a page that goes came to need it goes all the same", async () => {
    const { view, props } = draw("changes");
    await screen.findByRole("checkbox", { name: "Publish Site settings" });
    fireEvent.click(box("Site settings"));
    expect([box("About me").checked, box("Site settings").checked]).toEqual([true, false]);
    tool.changes = {
      ...VIEW,
      ties: [
        { page: "about", needs: null, why: "settings" },
        { page: null, needs: "about", why: "drops" },
      ],
    };
    view.rerender(createElement(shownAs("changes"), { ...props, changed: 1 }));
    // Settings were unticked, then a page that goes came to need them: they go, and say why.
    await waitFor(() => expect(box("Site settings").checked).toBe(true));
    expect(box("Site settings").title).toContain("About me needs it");
    expect(box("About me").checked).toBe(true);
    expect(box("About me").title).toContain("Site settings needs it");
    draw("publish");
    const going = await screen.findByRole("list", { name: "These go live:" });
    expect(going.querySelectorAll("li")).toHaveLength(2);
    await act(async () => undefined);
  });

  test("Changes says how many and how many checks fail; Publish opens its screen", async () => {
    expect(panel.menuOf().map((s) => s.name)).toEqual(["Needs you", "History", "Activity"]);
    const { go } = draw("changes", true);
    // Until Changes is read, the foot says so rather than 0.
    const reading = screen.getByRole("button", { name: "Changes: Reading…" });
    expect(reading.getAttribute("aria-busy")).toBe("true");
    expect(reading.textContent).toContain("…");
    const button = await screen.findByRole("button", { name: "Changes: 5, 1 check fails" });
    fireEvent.click(button);
    expect(go).toHaveBeenCalledWith({ name: "tool", tool: "changes" });
    cleanup();
    tool.changes = { ...VIEW, failed: [] };
    await newTab();
    draw("changes", true);
    expect(await screen.findByRole("button", { name: "Changes: 5" })).toBeTruthy();
    const publish = draw("publish", true);
    fireEvent.click(screen.getByRole("button", { name: SENDS }));
    expect(publish.go).toHaveBeenCalledWith({ name: "tool", tool: "publish" });
    // What the parts asked the tool for comes back before the test ends.
    await act(async () => undefined);
  });

  test("picture edits the machine keeps are counted again at once", async () => {
    draw("changes", true);
    await screen.findByRole("button", { name: /^Changes: \d/ });
    const asked = tool.calls.filter((c) => c === "GET /changes").length;
    await panel.loadHeld("studio/albums/ice");
    panel.keep("studio/albums/ice", (k) => ({
      ...k,
      held: [{ title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } }],
    }));
    await waitFor(() =>
      expect(tool.calls.filter((c) => c === "GET /changes").length).toBeGreaterThan(asked),
    );
  });

  test("a client gallery open: Publish is its Send, until the gallery closes", async () => {
    const send = vi.fn<() => void>();
    act(() => panel.setPublishAs({ label: "Send", go: send }));
    const { go } = draw("publish", true);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledOnce();
    expect(go).not.toHaveBeenCalled();
    act(() => panel.setPublishAs(undefined));
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    await act(async () => undefined);
  });

  test("a client gallery open: the site's Changes count is hidden, until the gallery closes", async () => {
    act(() => panel.setPublishAs({ label: "Send", go: vi.fn<() => void>() }));
    draw("changes", true);
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: /^Changes/ })).toBeNull();
    act(() => panel.setPublishAs(undefined));
    expect(await screen.findByRole("button", { name: /^Changes: \d/ })).toBeTruthy();
  });

  test("Publish says where its pull request stands until it is live, on any screen", async () => {
    tool.publishing = [
      {
        state: "done",
        published: {
          branch: "content/2026-12-23",
          number: 9,
          url: "https://x/pull/9",
          title: "t",
          folders: [],
          opened: true,
          uploaded: { sent: [], dropped: [], lost: [] },
          files: [],
          blobs: {},
        },
      },
    ];
    tool.standing = [
      { state: "checking", passed: 1, running: 1 },
      { state: "failed", failed: ["Site"] },
      { state: "merged", live: false },
      { state: "merged", live: true },
    ];
    draw("publish", true);
    // The tool's last Publish is followed from the start; at first its standing is unread.
    expect(
      await screen.findByRole("button", { name: `${SENDS}, pull request #9 checking` }),
    ).toBeTruthy();
    // A failure is followed on: checks can be run again.
    await act(() => vi.advanceTimersByTimeAsync(5000));
    const failed = await screen.findByRole("button", {
      name: `${SENDS}, pull request #9 checks failed`,
    });
    expect(failed.querySelector("[data-failed]")).toBeTruthy();
    const read = tool.calls.filter((c) => c === "GET /changes").length;
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(
      await screen.findByRole("button", { name: `${SENDS}, pull request #9 merged, deploying` }),
    ).toBeTruthy();
    // Merged: Changes is read again, against the new main.
    await waitFor(() =>
      expect(tool.calls.filter((c) => c === "GET /changes").length).toBeGreaterThan(read),
    );
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    const asked = tool.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(tool.calls.length).toBe(asked);
  });

  test("a pull request followed shows reading until gh answers; a new one takes its place", async () => {
    const answer = globalThis.fetch;
    const slow = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/published/3") ? slow.promise : answer(url, init),
    );
    tool.publishing = [ranTo(3)];
    draw("publish", true);
    expect(
      await screen.findByRole("button", { name: `${SENDS}, pull request #3 reading` }),
    ).toBeTruthy();
    // Another Publish since: its screen follows that one.
    tool.publishing = [ranTo(4)];
    tool.standing = [{ state: "closed" }];
    draw("publish");
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    // An answer for one followed no more is let go.
    slow.resolve(Response.json({ state: "checking", passed: 1, running: 1 }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("button", { name: SENDS })).toBeTruthy();
  });

  test("the tool can't say what it last published: nothing is followed", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/publish")) throw new Error("offline");
      return answer(url, init);
    });
    draw("publish", true);
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("button", { name: SENDS })).toBeTruthy();
  });

  test("a tool that refuses (a wrong key) offers no Changes or Publish", async () => {
    tool.changes = { error: "Forbidden" };
    draw("changes", true);
    draw("publish", true);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Changes/ })).toBeNull());
    expect(screen.queryByRole("button", { name: /Publish/ })).toBeNull();
  });

  test("Publish names the pages it brings in and takes away", async () => {
    tool.changes = {
      ...VIEW,
      failed: [],
      changes: [
        {
          folder: "fresh",
          address: "/fresh/",
          title: "Fresh",
          files: [{ file: "fresh/page.yaml", how: "added" }],
        },
        {
          folder: "old",
          address: "/old/",
          title: "Old",
          files: [{ file: "old/page.yaml", how: "removed" }],
        },
        ...VIEW.changes,
      ],
    };
    draw("publish");
    const list = await screen.findByRole("list", { name: "These go live:" });
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Fresh · new page · 1 change",
      "Old · taken off the site · 1 change",
      "About me · 4 changes",
      "Site settings · 1 change",
    ]);
  });

  test("a page that needs a draft still to fill in stays here with it, and says which draft", async () => {
    tool.changes = {
      ...VIEW,
      failed: [],
      changes: [added("fresh", "Fresh"), added("draft", "Draft"), ...VIEW.changes],
      // Fresh names Draft, and a third page names Fresh: neither can go before Draft is filled in.
      ties: [
        { page: "fresh", needs: "draft", why: "page" },
        { page: "about", needs: "fresh", why: "page" },
      ],
      unfilled: ["draft"],
    };
    draw("changes");
    const fresh = (await screen.findByRole("checkbox", {
      name: "Publish Fresh",
    })) as HTMLInputElement;
    expect([fresh.checked, fresh.disabled]).toEqual([false, true]);
    const why = screen.getAllByText("Needs Draft, a draft to fill in first");
    expect(why).toHaveLength(2);
    expect(why.map((w) => w.id)).toContain(fresh.getAttribute("aria-describedby"));
    const about = screen.getByRole("checkbox", { name: "Publish About me" }) as HTMLInputElement;
    expect([about.checked, about.disabled]).toEqual([false, true]);
    // Only the draft itself offers Fill in.
    expect(screen.getAllByRole("button", { name: "Fill in first" })).toHaveLength(1);
    cleanup();
    draw("publish");
    const left = await screen.findByRole("list", { name: "These stay here for a later Publish:" });
    expect([...left.querySelectorAll("li")].map((li) => li.textContent?.split(" · ")[0])).toEqual([
      "Fresh",
      "Draft",
      "About me",
    ]);
  });

  test("a page at a time: unticked in Changes, it stays here; what a page needs goes with it", async () => {
    tool.changes = {
      ...VIEW,
      failed: [],
      changes: [
        {
          folder: "fresh",
          address: "/fresh/",
          title: "Fresh",
          files: [{ file: "fresh/page.yaml", how: "added", stamp: "f1" }],
        },
        {
          folder: "draft",
          address: "/draft/",
          title: "Draft",
          files: [{ file: "draft/page.yaml", how: "added", stamp: "d1" }],
        },
        ...VIEW.changes,
      ],
      ties: [{ page: "about", needs: null, why: "settings" }],
      unfilled: ["draft"],
    };
    draw("changes");
    const fresh = (await screen.findByRole("checkbox", {
      name: "Publish Fresh",
    })) as HTMLInputElement;
    expect(fresh.checked).toBe(true);
    const draft = screen.getByRole("checkbox", { name: "Publish Draft" }) as HTMLInputElement;
    expect([draft.checked, draft.disabled]).toEqual([false, true]);
    expect(screen.getByRole("button", { name: "Fill in first" })).toBeTruthy();
    const settings = screen.getByRole("checkbox", {
      name: "Publish Site settings",
    }) as HTMLInputElement;
    expect([settings.checked, settings.disabled, settings.title]).toEqual([
      true,
      false,
      "About me needs it. Unticking it keeps both here.",
    ]);
    // Why it goes is said beside it, not only on hover.
    expect(screen.getByText("Goes with About me").id).toBe(
      settings.getAttribute("aria-describedby"),
    );
    // Unticked, what needs it stays here with it; ticked again, what it needs follows.
    const about = screen.getByRole("checkbox", { name: "Publish About me" }) as HTMLInputElement;
    fireEvent.click(settings);
    expect([settings.checked, about.checked]).toEqual([false, false]);
    fireEvent.click(about);
    expect([settings.checked, about.checked]).toEqual([true, true]);
    // Ticked again, then not: the last choice stands.
    fireEvent.click(fresh);
    fireEvent.click(fresh);
    expect(fresh.checked).toBe(true);
    fireEvent.click(fresh);
    cleanup();
    const published = draw("publish");
    const going = await screen.findByRole("list", { name: "These go live:" });
    expect([...going.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "About me · 4 changes",
      "Site settings · 1 change",
    ]);
    const staying = screen.getByRole("list", { name: "These stay here for a later Publish:" });
    expect([...staying.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Fresh · new page",
      "Draft · new page",
    ]);
    // Choosing again goes back to Changes, where the ticks are.
    fireEvent.click(screen.getByRole("button", { name: "Choose in Changes" }));
    expect(published.go).toHaveBeenCalledWith({ name: "tool", tool: "changes" });
    fireEvent.click(screen.getByRole("button", { name: SENDS }));
    await waitFor(() =>
      expect(tool.bodies.at(-1)).toEqual({
        files: [
          { file: "about/page.yaml", stamp: "s1" },
          { file: "about/media.yaml", stamp: "s2" },
          { file: "site.yaml" },
        ],
      }),
    );
  });

  test("two parts asking at once read Changes once", async () => {
    draw("changes", true);
    draw("publish", true);
    await screen.findByRole("button", { name: /^Changes: \d/ });
    expect(tool.calls.filter((c) => c === "GET /changes")).toHaveLength(1);
  });

  test("an older read that answers last is dropped: the newest ask's answer stands", async () => {
    const real = globalThis.fetch;
    const slow = Promise.withResolvers<Response>();
    let reads = 0;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!String(url).endsWith("/changes")) return real(url, init);
      reads += 1;
      // The first read is slow and holds one page; the second is quick and holds none.
      return reads === 1 ? slow.promise : Promise.resolve(Response.json({ ...VIEW, changes: [] }));
    });
    const { view, props } = draw("changes", true, 101);
    view.rerender(createElement(shownAs("changes", true), { ...props, changed: 102 }));
    await waitFor(() => expect(kept()).toEqual([]));
    slow.resolve(Response.json(VIEW));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(kept()).toEqual([]);
    expect(reads).toBe(2);
    // The older read's end doesn't mark the newest key as still being read: asked again, it reads.
    draw("publish", true, 102);
    await waitFor(() => expect(reads).toBe(3));
    await act(async () => undefined);
  });

  test("an older read that fails late says nothing over the newest answer", async () => {
    const real = globalThis.fetch;
    const slow = Promise.withResolvers<Response>();
    let reads = 0;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!String(url).endsWith("/changes")) return real(url, init);
      reads += 1;
      return reads === 1 ? slow.promise : Promise.resolve(Response.json(VIEW));
    });
    const { view, props } = draw("changes", false, 201);
    view.rerender(createElement(shownAs("changes"), { ...props, changed: 202 }));
    await waitFor(() => expect(kept()).toHaveLength(VIEW.changes.length));
    slow.reject(new Error("offline"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(reads).toBe(2);
    // The newest answer is still the one kept, and shown.
    expect(kept()).toHaveLength(VIEW.changes.length);
    expect(screen.getByRole("region", { name: "About me" })).toBeTruthy();
    expect(screen.queryByText(/offline/)).toBeNull();
  });
});

describe("Changes", { tags: ["smoke"] }, () => {
  test("offers to bring this copy up to date once main moved on, and does it on the press", async () => {
    tool.catching = { state: "behind", commits: 2 };
    tool.caught = { state: "done", commits: 2 };
    draw("changes");
    expect(
      await screen.findByRole("heading", { name: /Main has moved on by 2 commits/ }),
    ).toBeTruthy();
    const read = tool.calls.filter((c) => c === "GET /changes").length;
    tool.catching = { state: "current" };
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    expect(screen.getByText("Bringing this copy up to date…")).toBeTruthy();
    expect(await screen.findByText("This copy is up to date with main.")).toBeTruthy();
    expect(tool.calls).toContain("POST /catch-up");
    // Done, focus is on what was said, not lost with the button.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText("This copy is up to date with main.")),
    );
    await waitFor(() =>
      expect(tool.calls.filter((c) => c === "GET /changes").length).toBeGreaterThan(read),
    );
    await waitFor(() => expect(screen.queryByRole("heading", { name: /moved on/ })).toBeNull());
  });

  test("says why this copy was left as it is, and what to do", async () => {
    tool.catching = { state: "behind", commits: 1 };
    tool.caught = {
      state: "refused",
      commits: 1,
      why: "differs",
      files: ["apps/web/src/content/about/page.yaml"],
    };
    draw("changes");
    expect(await screen.findByRole("heading", { name: /moved on by 1 commit since/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    const files = await screen.findByRole("list", { name: /These files differ here from main/ });
    expect(files.textContent).toBe("apps/web/src/content/about/page.yaml");
    // Left as it is, the button stays, and focus is back on it.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Bring this copy up to date" }),
      ),
    );
    tool.caught = { state: "refused", commits: 1, why: "branch", branch: "feat/words" };
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    expect(await screen.findByText(/on feat\/words, not main/)).toBeTruthy();
    tool.caught = { state: "refused", commits: 1, why: "branch", branch: "" };
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    expect(await screen.findByText(/is on no branch/)).toBeTruthy();
    tool.caught = { state: "refused", commits: 1, why: "ahead" };
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    expect(await screen.findByText(/commits GitHub's main doesn't/)).toBeTruthy();
    tool.caught = undefined;
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    expect(await screen.findByText("Couldn't read it: git fetch failed")).toBeTruthy();
    // Ahead with nothing to take: nothing offered; nor when git can't say.
    tool.caught = { state: "refused", commits: 0, why: "ahead" };
    fireEvent.click(screen.getByRole("button", { name: "Bring this copy up to date" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Bring this copy up to date" })).toBeNull(),
    );
    cleanup();
    tool.catching = undefined;
    draw("changes");
    expect(await screen.findByText("1 check fails")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring this copy up to date" })).toBeNull();
  });

  test("lists checks, held marks and each page's fields and files, each undone", async () => {
    draw("changes");
    expect(await screen.findByText("1 check fails")).toBeTruthy();
    expect(screen.getByText("Held marks")).toBeTruthy();
    expect(screen.getByText("Title changed")).toBeTruthy();
    expect(screen.getByText("Text: 1 added, 2 removed")).toBeTruthy();
    expect(screen.getByText("Body changed")).toBeTruthy();
    expect(screen.getByText("The file media.yaml added")).toBeTruthy();
    expect(screen.getByText("The file site.yaml taken out")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Site settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo Title on About me" }));
    expect(screen.getByText("Putting it back…")).toBeTruthy();
    await waitFor(() =>
      expect(tool.bodies.at(-1)).toEqual({ file: "about/page.yaml", stamp: "s1", path: ["title"] }),
    );
    await idle();
    // Done, focus is on the Undo now in its place, not lost with the one pressed.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Undo Title on About me" }),
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Undo The file site.yaml taken out on Site settings" }),
    );
    await waitFor(() => expect(tool.bodies.at(-1)).toEqual({ file: "site.yaml" }));
    // A file changed since: said, and Changes read again.
    tool.undo = 409;
    await idle();
    fireEvent.click(
      screen.getByRole("button", { name: "Undo The file media.yaml added on About me" }),
    );
    expect(await screen.findByText(/changed since it was read/)).toBeTruthy();
    tool.undo = 500;
    await idle();
    fireEvent.click(
      screen.getByRole("button", { name: "Undo The file media.yaml added on About me" }),
    );
    expect(await screen.findByText("Couldn't read it: moved")).toBeTruthy();
  });

  test("by keyboard: Changes read again while an undo runs keeps focus on the Undo in its place", async () => {
    const { promise, resolve: settle } = Promise.withResolvers<void>();
    tool.hold = promise;
    const { view, props } = draw("changes");
    const title = await screen.findByRole("button", { name: "Undo Title on About me" });
    title.focus();
    fireEvent.click(title);
    // The file watcher reads Changes again before the undo answers: the title has gone already.
    const about = VIEW.changes.map((p) =>
      p.folder === "about"
        ? {
            ...p,
            files: p.files.map((f) =>
              f.fields ? { ...f, fields: f.fields.filter((x) => x.name !== "Title") } : f,
            ),
          }
        : p,
    );
    tool.changes = { ...VIEW, changes: about };
    view.rerender(createElement(shownAs("changes"), { ...props, changed: 1 }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Undo Title on About me" })).toBeNull(),
    );
    expect((document.activeElement as HTMLElement).dataset["undo"]).toBe("");
    settle();
    await idle();
  });

  test("by keyboard: focus stays on an Undo while it runs, and a page load after it finds its place", async () => {
    draw("changes");
    const title = await screen.findByRole("button", { name: "Undo Title on About me" });
    title.focus();
    fireEvent.click(title);
    // Still in reach and focused; a second press while it runs does nothing more.
    expect(title.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(title);
    fireEvent.click(title);
    await idle();
    expect(tool.calls.filter((c) => c.startsWith("POST /changes/undo"))).toHaveLength(1);
    cleanup();
    // The undo reloaded the page: Changes shows what it last read at once, focus on that Undo.
    sessionStorage.setItem("manage:undo-land", JSON.stringify({ at: 1, t: Date.now() }));
    tool.changes = { error: "not yet" };
    draw("changes");
    expect(screen.queryByText("Reading…")).toBeNull();
    const undos = screen.getAllByRole("button", { name: /^Undo / });
    await waitFor(() => expect(document.activeElement).toBe(undos[1]));
    expect(sessionStorage.getItem("manage:undo-land")).toBeNull();
    // What was read waits for the next page load while fresh, never once old or unreadable.
    const left = sessionStorage.getItem("manage:changes") as string;
    const { at } = JSON.parse(left) as { at: number };
    for (const [stored, serves] of [
      [left, true],
      [left.replace(String(at), String(at - 120_000)), false],
      ["{", false],
    ] as const) {
      cleanup();
      sessionStorage.setItem("manage:changes", stored);
      // oxlint-disable-next-line no-await-in-loop -- one page load after another
      await reload();
      draw("changes");
      expect(screen.queryByText("Reading…") === null).toBe(serves);
      // oxlint-disable-next-line no-await-in-loop -- as above
      await act(async () => undefined);
    }
    sessionStorage.setItem("manage:changes", left);
    await reload();
    // Where focus was to land, unreadable, lands nowhere and is taken all the same.
    cleanup();
    sessionStorage.setItem("manage:undo-land", "{");
    draw("changes");
    expect(await screen.findAllByRole("button", { name: /^Undo/ })).not.toEqual([]);
    expect(sessionStorage.getItem("manage:undo-land")).toBeNull();
  });

  test("Undo all asks first; Keep leaves everything", async () => {
    draw("changes");
    fireEvent.click(await screen.findByRole("button", { name: "Undo all" }));
    const ask = screen.getByRole("group", { name: /Put every page back/ });
    // Its safe answer is focused; Keep, or Escape, closes the question only, back on Undo all.
    const keepButton = within(ask).getByRole("button", { name: "Keep my changes" });
    await waitFor(() => expect(document.activeElement).toBe(keepButton));
    fireEvent.keyDown(within(ask).getByRole("button", { name: "Undo all" }), { key: "Tab" });
    expect(screen.getByRole("group")).toBeTruthy();
    const outer = vi.fn<(e: Event) => void>();
    document.body.addEventListener("keydown", outer);
    fireEvent.keyDown(keepButton, { key: "Escape" });
    document.body.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Undo all" })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo all" }));
    fireEvent.click(
      within(screen.getByRole("group")).getByRole("button", { name: "Keep my changes" }),
    );
    expect(screen.queryByRole("group")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo all" }));
    fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "Undo all" }));
    await waitFor(() =>
      expect(tool.bodies.at(-1)).toEqual({
        files: [
          { file: "about/page.yaml", stamp: "s1" },
          { file: "about/media.yaml", stamp: "s2" },
          { file: "site.yaml" },
        ],
      }),
    );
    // Busy until Changes is read again: said, and Undo all waits.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Undo all" }).hasAttribute("disabled")).toBe(false),
    );
    // Done, focus is on what was said.
    await waitFor(() => expect(document.activeElement?.tagName).toBe("OUTPUT"));
    tool.undo = 409;
    fireEvent.click(screen.getByRole("button", { name: "Undo all" }));
    fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "Undo all" }));
    expect(await screen.findByText(/changed since it was read/)).toBeTruthy();
    tool.undo = 500;
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Undo all" }).hasAttribute("disabled")).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo all" }));
    fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "Undo all" }));
    expect(await screen.findByText("Couldn't read it: moved")).toBeTruthy();
  });

  test("a new page is deleted as a whole, after asking; Keep leaves it", async () => {
    const fresh = {
      folder: "lab/new",
      address: "/lab/new/",
      title: "New",
      files: [
        { file: "lab/new/notes.md", how: "added" as const, stamp: "n1" },
        { file: "lab/new/page.yaml", how: "added" as const, stamp: "n2" },
      ],
    };
    tool.changes = { ...VIEW, changes: [fresh] };
    draw("changes");
    const del = await screen.findByRole("button", { name: "Delete New, a new page" });
    // No Undo a file at a time: the page goes as a whole, or not at all.
    expect(screen.queryByRole("button", { name: /^Undo .* on New$/ })).toBeNull();
    fireEvent.click(del);
    const ask = screen.getByRole("group", { name: /Delete New\? Its files go to the trash/ });
    const keepButton = within(ask).getByRole("button", { name: "Keep my changes" });
    await waitFor(() => expect(document.activeElement).toBe(keepButton));
    fireEvent.keyDown(keepButton, { key: "Tab" });
    fireEvent.keyDown(keepButton, { key: "Escape" });
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(del));
    expect(tool.calls).not.toContain("POST /changes/delete-page");
    fireEvent.click(del);
    fireEvent.click(
      within(screen.getByRole("group")).getByRole("button", { name: "Keep my changes" }),
    );
    expect(screen.queryByRole("group")).toBeNull();
    fireEvent.click(del);
    fireEvent.click(
      within(screen.getByRole("group")).getByRole("button", { name: "Delete this new page" }),
    );
    expect(await screen.findByText("New is in the trash. Activity can put it back.")).toBeTruthy();
    expect(tool.bodies.at(-1)).toEqual({
      folder: "lab/new",
      files: [
        { file: "lab/new/notes.md", stamp: "n1" },
        { file: "lab/new/page.yaml", stamp: "n2" },
      ],
    });
    await idle();
    tool.undo = 409;
    fireEvent.click(screen.getByRole("button", { name: "Delete New, a new page" }));
    fireEvent.click(
      within(screen.getByRole("group")).getByRole("button", { name: "Delete this new page" }),
    );
    expect(await screen.findByText(/changed since it was read/)).toBeTruthy();
    await idle();
    tool.undo = 500;
    fireEvent.click(screen.getByRole("button", { name: "Delete New, a new page" }));
    fireEvent.click(
      within(screen.getByRole("group")).getByRole("button", { name: "Delete this new page" }),
    );
    expect(await screen.findByText("Couldn't read it: moved")).toBeTruthy();
  });

  test("a check opens its row on its page; a page's name opens it; this page's opens here", async () => {
    const { go } = draw("changes");
    fireEvent.click(await screen.findByRole("button", { name: /A talk/ }));
    expect(assigned).toEqual([TALK]);
    expect(readPlace(TALK).screen).toEqual({ name: "row", row: "details" });
    fireEvent.click(screen.getByRole("button", { name: /line 2/ }));
    expect(go).toHaveBeenCalledWith({ name: "row", row: "body.0" });
    fireEvent.click(screen.getByRole("button", { name: "About me" }));
    expect(go).toHaveBeenLastCalledWith({ name: "page" });
  });

  test("picture edits waiting on a page open its pictures", async () => {
    tool.changes = {
      ...VIEW,
      held: [{ folder: "about", address: "/about/", title: "About me", held: 2 }],
    };
    const { go } = draw("changes");
    fireEvent.click(await screen.findByRole("button", { name: "Open the pictures of About me" }));
    expect(go).toHaveBeenLastCalledWith({ name: "row", row: "pictures" });
  });

  test("Home and the settings are told apart, though neither has a folder name", async () => {
    const warned = vi.spyOn(console, "error").mockImplementation(() => undefined);
    tool.changes = {
      changes: [
        {
          folder: "",
          address: "/",
          title: "Home",
          files: [{ file: "page.yaml", how: "changed", stamp: "h" }],
        },
        { folder: undefined, title: "site.yaml", files: [{ file: "site.yaml", how: "changed" }] },
      ],
      failed: [],
      warnings: [],
      staged: 0,
      clashes: [],
      code: [],
      dev: false,
    };
    draw("changes");
    expect(await screen.findByRole("heading", { name: "Site settings" })).toBeTruthy();
    cleanup();
    draw("publish");
    expect(await screen.findByRole("button", { name: /^Publish/ })).toBeTruthy();
    expect(warned.mock.calls.flat().join(" ")).not.toMatch(/same key/);
    warned.mockRestore();
  });

  test("nothing changed, and Changes that can't be read", async () => {
    tool.changes = {
      changes: [],
      failed: [],
      warnings: [],
      staged: 0,
      clashes: [],
      code: [],
      dev: false,
    };
    draw("changes");
    expect(await screen.findByText("Nothing differs from what's live.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo all" })).toBeNull();
    cleanup();
    await newTab();
    tool.changes = {} as ChangesView;
    draw("changes");
    expect(await screen.findByText("Couldn't read it: Changes gave no list")).toBeTruthy();
    cleanup();
    await newTab();
    tool.changes = { error: "git broke" };
    draw("changes");
    expect(await screen.findByText("Couldn't read it: git broke")).toBeTruthy();
    cleanup();
    draw("publish");
    expect(await screen.findByText("Couldn't read it: git broke")).toBeTruthy();
  });
});

describe("Publish", { tags: ["smoke"] }, () => {
  test("waits on a failing check; nothing to publish; Settings alone", async () => {
    draw("publish");
    const button = await screen.findByRole("button", { name: SENDS });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("2 staged pictures upload first.")).toBeTruthy();
    cleanup();
    await newTab();
    tool.changes = {
      changes: [],
      failed: [],
      warnings: [],
      staged: 0,
      clashes: [],
      code: [],
      dev: false,
    };
    draw("publish");
    expect(await screen.findByText("Nothing differs from what's live.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    cleanup();
    await newTab();
    tool.changes = {
      changes: [VIEW.changes[1] as ChangesView["changes"][0]],
      failed: [],
      warnings: [],
      staged: 1,
      clashes: [],
      code: [],
      dev: false,
    };
    draw("publish");
    expect(await screen.findByText("1 staged picture uploads first.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Publish the site settings" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    // A file main changed too waits for this copy to be brought up to date.
    cleanup();
    await newTab();
    tool.changes = { ...(tool.changes as ChangesView), clashes: ["site.yaml"] };
    draw("publish");
    const clash = await screen.findByRole("list", { name: "Changed on main too" });
    expect(clash.textContent).toBe("site.yaml");
    expect(screen.getByText(/Bring this copy up to date, then Publish/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Publish the site settings" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    // A copy whose code isn't live's: content from it would go onto code it wasn't written for.
    cleanup();
    await newTab();
    const code = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts"];
    tool.changes = { ...(tool.changes as ChangesView), clashes: [], code };
    draw("publish");
    const list = await screen.findByRole("list", { name: "This copy's code isn't what's live" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "and 2 more"]);
    expect(
      (screen.getByRole("button", { name: "Publish the site settings" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    // Dev on: the live site has no dev copy, so Publish waits for it to be off.
    cleanup();
    await newTab();
    tool.changes = { ...(tool.changes as ChangesView), code: [], dev: true };
    draw("publish");
    expect(await screen.findByRole("heading", { name: "Dev is on" })).toBeTruthy();
    expect(screen.getByText(/Switch Dev off to publish/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Publish the site settings" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  test("runs, then follows its pull request until it is live", async () => {
    tool.changes = { ...VIEW, failed: [] };
    const done: Publishing = {
      state: "done",
      published: {
        branch: "content/2026-12-23",
        number: 42,
        url: "https://github.com/x/y/pull/42",
        title: "content: update About me",
        folders: ["about"],
        opened: true,
        uploaded: { sent: [], dropped: ["gone/01/a.webp"], lost: ["gone"] },
        files: [],
        blobs: {},
        unmerged: "auto-merge is off for this repository",
      },
    };
    const { go } = draw("publish");
    tool.publishing = [
      { state: "running", step: "Checking" },
      { state: "running", step: "Uploading 1 of 2" },
      done,
    ];
    tool.standing = [
      { state: "checking", passed: 3, running: 2 },
      { state: "merged", live: false },
      { state: "merged", live: true },
    ];
    fireEvent.click(await screen.findByRole("button", { name: SENDS }));
    expect(await screen.findByText(/^Publishing… /)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    const link = await screen.findByRole("link", { name: "Pull request #42 opened" });
    expect(link.getAttribute("href")).toBe("https://github.com/x/y/pull/42");
    expect(screen.getByText(/dropped, from gone/)).toBeTruthy();
    expect(screen.getByText(/won't merge itself: auto-merge is off/)).toBeTruthy();
    // It sent exactly the files the screen showed, at their versions.
    const shown = (tool.changes as ChangesView).changes.flatMap((c) => c.files);
    expect(tool.bodies.at(-1)).toEqual({
      files: shown.map((f) => (f.stamp ? { file: f.file, stamp: f.stamp } : { file: f.file })),
    });
    expect(await screen.findByText("Checks: 3 passed, 2 still running")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(await screen.findByText("Merged. Waiting for the deploy…")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    const live = await screen.findByText("Live");
    expect(live.hasAttribute("data-live")).toBe(true);
    const asked = tool.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(tool.calls.length).toBe(asked);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith({ name: "page" }));
    expect(tool.calls).toContain("POST /publish/clear");
    // The run is put aside: Publish opens on what differs now, ready for the next.
    cleanup();
    await newTab();
    draw("publish");
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Pull request #42/ })).toBeNull();
  });

  test("a run already done shows its pull request; added to, failed checks, closed", async () => {
    tool.publishing = [
      {
        state: "done",
        published: {
          branch: "content/2026-12-23",
          number: 7,
          url: "https://x/pull/7",
          title: "t",
          folders: [],
          opened: false,
          uploaded: { sent: [], dropped: [], lost: [] },
          files: [],
          blobs: {},
        },
      },
    ];
    tool.standing = [{ state: "failed", failed: ["Site", "Links"] }];
    draw("publish");
    expect(await screen.findByRole("link", { name: "Added to pull request #7" })).toBeTruthy();
    expect(await screen.findByText(/These checks failed: Site, Links/)).toBeTruthy();
    cleanup();
    tool.standing = [{ state: "closed" }];
    await newTab();
    draw("publish");
    expect(await screen.findByText(/closed without merging/)).toBeTruthy();
    cleanup();
    // gh can't say: asked again later.
    tool.standing = [];
    await newTab();
    const { go } = draw("publish");
    expect(await screen.findByText("Reading…")).toBeTruthy();
    // The tool can't be reached to put the run aside: Done still goes back to the page.
    vi.stubGlobal("fetch", async () => Response.json({ error: "gone" }, { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith({ name: "page" }));
  });

  test("closed before the tool answers, it sets nothing; no staged pictures, none said", async () => {
    tool.changes = { ...VIEW, failed: [], staged: 0, clashes: [], code: [], dev: false };
    draw("publish");
    cleanup();
    draw("publish");
    expect(await screen.findByRole("button", { name: SENDS })).toBeTruthy();
    expect(screen.queryByText(/upload first/)).toBeNull();
    cleanup();
    tool.publishing = [
      {
        state: "done",
        published: {
          branch: "b",
          number: 9,
          url: "https://x/pull/9",
          title: "t",
          folders: [],
          opened: true,
          uploaded: { sent: [], dropped: [], lost: [] },
          files: [],
          blobs: {},
        },
      },
    ];
    tool.standing = [{ state: "checking", passed: 0, running: 1 }];
    draw("publish");
    await screen.findByRole("link", { name: "Pull request #9 opened" });
    cleanup();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    vi.stubGlobal("fetch", async () => Response.json({ error: "gone" }, { status: 500 }));
    draw("publish");
    cleanup();
    await act(() => vi.advanceTimersByTimeAsync(10));
  });

  test("a run that stopped says why; one refused to start too; the tool not reached", async () => {
    tool.changes = { ...VIEW, failed: [] };
    tool.publishing = [{ state: "failed", message: "gh isn't signed in" }];
    draw("publish");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Publish stopped: gh isn't signed in",
    );
    cleanup();
    // Refused as it starts, for a reason of its own: said as a stopped run.
    tool.publishing = [{ state: "idle" }];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ error: "Dev is on" }, { status: 400 })
        : real(url, init),
    );
    draw("publish");
    fireEvent.click(await screen.findByRole("button", { name: SENDS }));
    expect((await screen.findByRole("alert")).textContent).toBe("Publish stopped: Dev is on");
    cleanup();
    vi.stubGlobal("fetch", async () => Response.json({ error: "no tool" }, { status: 500 }));
    draw("publish");
    expect(await screen.findByText("Couldn't read it: no tool")).toBeTruthy();
  });

  test("a second press sends nothing, and a run going already is followed, never said as stopped", async () => {
    tool.changes = { ...VIEW, failed: [] };
    const real = globalThis.fetch;
    // The tool takes its time to say the run started.
    let started: (() => void) | undefined;
    const wait = new Promise<void>((done) => {
      started = done;
    });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && url.endsWith("/publish")) {
        tool.calls.push("POST /publish");
        await wait;
        // Another window started one in the meantime: this press is refused, and that run shows.
        tool.publishing = [{ state: "running", step: "Uploading 1 of 2" }];
        return Response.json({ error: "Publish is already running" }, { status: 409 });
      }
      return real(url, init);
    });
    draw("publish");
    const button = await screen.findByRole("button", { name: SENDS });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(button);
    started?.();
    expect(await screen.findByText("Publishing… Uploading 1 of 2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(tool.calls.filter((c) => c === "POST /publish")).toHaveLength(1);
  });

  test("one read of the run that fails is said, tried again, and cleared by the next that works", async () => {
    tool.changes = { ...VIEW, failed: [] };
    tool.publishing = [{ state: "running", step: "Checking" }];
    const real = globalThis.fetch;
    let down = true;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      down && url.endsWith("/publish") && !init?.method
        ? Response.json({ error: "the tool is restarting" }, { status: 502 })
        : real(url, init),
    );
    draw("publish");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read it: the tool is restarting",
    );
    down = false;
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(await screen.findByText("Publishing… Checking")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a Publish that worked whose History line couldn't be written says so beside its result", async () => {
    tool.publishing = [
      {
        state: "done",
        unlogged: "EISDIR: illegal operation on a directory",
        published: {
          branch: "b",
          number: 9,
          url: "https://x/pull/9",
          title: "t",
          folders: [],
          opened: false,
          unnamed: "GitHub is away",
          uploaded: { sent: [], dropped: [], lost: [] },
          files: [],
          blobs: {},
        },
      },
    ];
    draw("publish");
    expect(
      await screen.findByText(
        "History couldn't note this Publish: EISDIR: illegal operation on a directory",
      ),
    ).toBeTruthy();
    // So is a pull request whose title and list couldn't be written again.
    expect(
      screen.getByText(
        "Its title and list of pages on GitHub couldn't be brought up to date: GitHub is away. It holds every page all the same.",
      ),
    ).toBeTruthy();
  });
});

/** A page's held edit as the machine keeps it. */
const HELD = (file: string) => ({
  title: `Caption on ${file}`,
  edit: { files: [file], set: { caption: "Ice" } },
});

/**
 * The stand-in tool's media routes for held edits: what each album holds, the preview of its
 * write, and the write, whose failures a test sets.
 */
const withOriginals = (
  held: Record<string, unknown[]>,
  failed: { file: string; error: string }[] = [],
  after?: () => void,
) => {
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "");
    if (path.startsWith("/held?")) {
      const album = new URL(url, "http://x").searchParams.get("album") as string;
      tool.calls.push(`GET /held ${album}`);
      return Response.json({ held: held[album] ?? [], carried: [], version: "v0" });
    }
    if (path === "/edits") {
      const body = JSON.parse(String(init?.body)) as { edits: { files: string[] }[] };
      tool.calls.push("POST /edits");
      return Response.json({
        id: `p-${body.edits[0]?.files[0]}`,
        changes: body.edits.flatMap((e) =>
          e.files.map((file) => ({ file, field: "caption", from: "", to: "Ice" })),
        ),
      });
    }
    if (path.startsWith("/previews/")) {
      tool.calls.push(`POST ${path}`);
      after?.();
      return Response.json({ done: { written: 1, failed } });
    }
    return real(url, init);
  });
};

describe("Publish with picture edits waiting", { tags: ["smoke"] }, () => {
  const ICE = { folder: "studio/albums/ice", address: "/studio/albums/ice/", title: "Ice" };

  test("lists the photo files first, writes them, then sends what Changes lists after the writes", async () => {
    const before: ChangesView = {
      ...VIEW,
      failed: [],
      changes: [
        { ...ICE, files: [{ file: "studio/albums/ice/media.yaml", how: "changed", stamp: "m1" }] },
      ],
      held: [{ ...ICE, held: 1 }],
    };
    tool.changes = before;
    // The write moves the album's record: Publish sends the version Changes lists after it.
    withOriginals({ "studio/albums/ice": [HELD("/photos/ice/IMG_1.jpg")] }, [], () => {
      tool.publishing = [{ state: "running", step: "Checking" }];
      tool.changes = {
        ...before,
        held: [],
        changes: [
          {
            ...ICE,
            files: [{ file: "studio/albums/ice/media.yaml", how: "changed", stamp: "m2" }],
          },
        ],
      };
    });
    draw("publish");
    expect(
      await screen.findByText(
        "Publish first writes 1 edit for 1 photo. History can undo each write.",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Photos Publish writes edits for first" })).getByText(
        "IMG_1.jpg",
      ),
    ).toBeTruthy();
    // Nothing is written until the press.
    expect(tool.calls.some((c) => c.startsWith("POST /previews/"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 page" }));
    expect(await screen.findByText(/^Publishing… /)).toBeTruthy();
    const order = tool.calls.filter(
      (c) => c.startsWith("POST /previews/") || c === "POST /publish",
    );
    expect(order).toEqual(["POST /previews/p-/photos/ice/IMG_1.jpg/run", "POST /publish"]);
    expect(tool.bodies.at(-1)).toEqual({
      files: [{ file: "studio/albums/ice/media.yaml", stamp: "m2" }],
    });
  });

  test("a page with only edits waiting: Publish writes them and says nothing else goes; Undo all isn't offered", async () => {
    tool.changes = { ...VIEW, failed: [], changes: [], held: [{ ...ICE, held: 2 }] };
    withOriginals(
      { "studio/albums/ice": [HELD("/photos/ice/IMG_1.jpg"), HELD("/photos/ice/IMG_2.CR3")] },
      [],
      () => {
        tool.changes = { ...VIEW, failed: [], changes: [], held: [] };
      },
    );
    draw("changes");
    expect(await screen.findByText("2 edits to write into the originals")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo all" })).toBeNull();
    cleanup();
    draw("publish");
    await screen.findByText(/Publish first writes 2 edits for 2 photos/);
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 page" }));
    expect(
      await screen.findByText("Edits written for 2 photos. Nothing else differs from what's live."),
    ).toBeTruthy();
    expect(tool.calls).not.toContain("POST /publish");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a photo file that can't be written stops Publish, with its edit still waiting", async () => {
    tool.changes = {
      ...VIEW,
      failed: [],
      changes: [
        { ...ICE, files: [{ file: "studio/albums/ice/media.yaml", how: "changed", stamp: "m1" }] },
      ],
      held: [{ ...ICE, held: 1 }],
    };
    withOriginals({ "studio/albums/ice": [HELD("/photos/ice/IMG_1.jpg")] }, [
      { file: "/photos/ice/IMG_1.jpg", error: "read-only" },
    ]);
    draw("publish");
    await screen.findByText(/Publish first writes 1 edit/);
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 page" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Publish stopped: nothing was published, as the edits for this photo couldn't be written: IMG_1.jpg. Its edits are still waiting",
    );
    expect(tool.calls).not.toContain("POST /publish");
  });

  test("only the edits looked at leave the list; what the site couldn't take is said", async () => {
    tool.changes = { ...VIEW, failed: [], changes: [], held: [{ ...ICE, held: 2 }] };
    const album = "studio/albums/ice";
    const onSite = {
      title: "Caption on a picture only the site has",
      edit: { files: [], cloud: [{ album, entry: "e9" }], set: { caption: "Ice" } },
    };
    withOriginals({ [album]: [{ ...HELD("/photos/ice/IMG_1.jpg"), waiting: "w1" }, onSite] });
    const inner = globalThis.fetch;
    let siteFails: string[] = ["IMG_9.jpg: the site is away"];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = url.replace("/_manage/api", "");
      if (path === "/cloud-edit/preview")
        return Response.json({ id: "c1", pictures: [{ entry: "e9", name: "IMG_9.jpg" }] });
      if (path.startsWith("/cloud-edit/") || path === "/previews/c1/run") {
        tool.calls.push(`POST ${path} ${String(init?.body)}`);
        return Response.json({ done: { failed: siteFails } });
      }
      return inner(url, init);
    });
    draw("publish");
    await screen.findByText(
      "Publish first writes 2 edits for 1 photo and 1 picture only the site has. History can undo each write.",
    );
    // An edit joins the list after the look, from another window: it isn't written, and stays.
    const late = HELD("/photos/ice/IMG_2.jpg");
    act(() => panel.keep(album, (k) => ({ ...k, held: [...k.held, late] })));
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 page" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Publish stopped: nothing was published, as the site couldn't take an edit: IMG_9.jpg: the site is away",
    );
    // The file's edit left the site's waiting list as soon as the file held it.
    const order = tool.calls.filter((c) => c.startsWith("POST /previews/") || c.includes("cloud"));
    expect(order).toEqual([
      "POST /previews/p-/photos/ice/IMG_1.jpg/run",
      `POST /cloud-edit/waiting/drop ${JSON.stringify({ album, ids: ["w1"] })}`,
      "POST /previews/c1/run {}",
    ]);
    expect(panel.heldFor(album)).toEqual([late]);
    // With both failing, both are said.
    cleanup();
    siteFails = ["IMG_9.jpg: no"];
    withOriginals({ [album]: [HELD("/photos/ice/IMG_1.jpg"), onSite] }, [
      { file: "/photos/ice/IMG_1.jpg", error: "read-only" },
    ]);
    const again = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = url.replace("/_manage/api", "");
      if (path === "/cloud-edit/preview")
        return Response.json({ id: "c2", pictures: [{ entry: "e9", name: "IMG_9.jpg" }] });
      if (path.startsWith("/cloud-edit/")) return Response.json({});
      if (path === "/previews/c2/run") return Response.json({ done: { failed: siteFails } });
      return again(url, init);
    });
    act(() => panel.keep(album, (k) => ({ ...k, held: [HELD("/photos/ice/IMG_1.jpg"), onSite] })));
    draw("publish");
    await screen.findByText(/Publish first writes 2 edits/);
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 page" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "the edits for this photo couldn't be written: IMG_1.jpg. Its edits are still waiting",
    );
  });

  test("edits that can't be read hold Publish, and say why", async () => {
    tool.changes = { ...VIEW, failed: [], changes: [], held: [{ ...ICE, held: 1 }] };
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/held?"))
        return Response.json({ held: [HELD("/photos/ice/IMG_1.jpg")], carried: [], version: "v" });
      if (url.endsWith("/edits"))
        return Response.json({ error: "the folder is away" }, { status: 400 });
      return real(url, init);
    });
    draw("publish");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read the edits waiting for the photos: the folder is away",
    );
    expect(
      (screen.getByRole("button", { name: "Publish 1 page" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("the menu's screens", { tags: ["smoke"] }, () => {
  test("Needs you, page by page, each opening its place", async () => {
    const { go } = draw("needs");
    expect(await screen.findByRole("heading", { name: "A talk" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Draft picture/ }));
    expect(go).toHaveBeenCalledWith({ name: "row", row: "pictures" });
    fireEvent.click(screen.getByRole("button", { name: /Check fails/ }));
    expect(assigned).toEqual([TALK]);
    // Each album's pictures are read in turn; one that can't be read is passed over.
    await waitFor(() =>
      expect(tool.calls).toContain("GET /_manage/api/albums/media?id=studio%2Falbums%2Ftorn"),
    );
    await waitFor(() => expect(screen.queryByText(/Reading/)).toBeNull());
  });

  test("Needs you closed while its pictures are read reads no further", async () => {
    draw("needs");
    cleanup();
    await waitFor(() =>
      expect(tool.calls).toContain("GET /_manage/api/albums/media?id=studio%2Falbums%2Fice"),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(tool.calls).not.toContain("GET /_manage/api/albums/media?id=studio%2Falbums%2Ftorn");
  });

  test("History and Activity, newest first; Activity opens each page", async () => {
    draw("history");
    expect(await screen.findByText("content: start")).toBeTruthy();
    expect(document.body.textContent).toContain(" · Mark Kurtz");
    expect(screen.getByRole("link", { name: "content: update About" }).getAttribute("href")).toBe(
      "https://github.com/x/y/pull/3",
    );
    expect(screen.getByText("content: an early send")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take back content: an early send" })).toBeNull();
    // Take back one that can't be taken back says why, and asks nothing.
    tool.undo = 400;
    fireEvent.click(takeBackButton());
    expect((await screen.findByRole("alert")).textContent).toBe("pull request #3 isn't live");
    expect(screen.queryByRole("group")).toBeNull();
    // Otherwise it asks first, naming the pull request and each file; Keep it live is focused.
    tool.undo = 200;
    fireEvent.click(takeBackButton());
    const ask = await screen.findByRole("group", {
      name: /^Take back #3, content: update About\?/,
    });
    expect([...ask.querySelectorAll("li")].map((l) => l.textContent)).toEqual([
      "about/page.yaml: put back",
      "lab/new/page.yaml: taken out",
    ]);
    const keepLive = within(ask).getByRole("button", { name: "Keep it live" });
    await waitFor(() => expect(document.activeElement).toBe(keepLive));
    // Keep, or Escape, sends nothing and goes back to Take back.
    fireEvent.click(keepLive);
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(takeBackButton()));
    fireEvent.click(takeBackButton());
    // The question takes Escape itself: the panel's own Escape, on the page, never hears it.
    const heard = vi.fn<(e: KeyboardEvent) => void>();
    document.addEventListener("keydown", heard);
    fireEvent.keyDown(await screen.findByRole("button", { name: "Open the pull request" }), {
      key: "Escape",
    });
    document.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByRole("group")).toBeNull();
    expect(tool.calls.filter((c) => c === "POST /publish/take-back")).toEqual([]);
    // Open the pull request: refused, it says why in the question; then it puts the page back,
    // and links it.
    fireEvent.click(takeBackButton());
    const open = await screen.findByRole("button", { name: "Open the pull request" });
    tool.undo = 400;
    fireEvent.click(open);
    expect((await within(screen.getByRole("group")).findByRole("alert")).textContent).toBe(
      "pull request #3 isn't live",
    );
    tool.undo = 200;
    fireEvent.click(screen.getByRole("button", { name: "Open the pull request" }));
    expect(
      (await screen.findByRole("link", { name: "Pull request #9" })).getAttribute("href"),
    ).toBe("https://github.com/x/y/pull/9");
    expect(tool.bodies.at(-1)).toEqual({ number: 3 });
    // A file an Undo took away is put back from the page's History too.
    const read = tool.calls.filter((c) => c.startsWith("GET /history")).length;
    fireEvent.click(screen.getByRole("button", { name: "Put back notes.md · About" }));
    await waitFor(() =>
      expect(tool.calls.filter((c) => c.startsWith("GET /history")).length).toBeGreaterThan(read),
    );
    expect(tool.bodies.at(-1)).toEqual({ trash: "t2" });
    cleanup();
    const { go } = draw("activity");
    fireEvent.click(await screen.findByRole("button", { name: "About me" }));
    expect(go).toHaveBeenCalledWith({ name: "page" });
    expect(screen.getByText("Published")).toBeTruthy();
    // A deleted page has nowhere to open; Put back brings it from the trash.
    expect(screen.getByText("Deleted")).toBeTruthy();
    tool.undo = 400;
    fireEvent.click(screen.getByRole("button", { name: "Put back New" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    tool.undo = 200;
    const asked = tool.calls.filter((c) => c === "GET /activity").length;
    fireEvent.click(screen.getByRole("button", { name: "Put back New" }));
    await waitFor(() =>
      expect(tool.calls.filter((c) => c === "GET /activity").length).toBeGreaterThan(asked),
    );
    expect(tool.bodies.at(-1)).toEqual({ trash: "t1" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("empty, and unread", async () => {
    vi.stubGlobal("fetch", async () => Response.json([]));
    draw("needs");
    expect(await screen.findByText("Nothing needs you.")).toBeTruthy();
    cleanup();
    draw("history");
    expect(await screen.findByText(/Nothing has happened to this page/)).toBeTruthy();
    cleanup();
    draw("activity");
    expect(await screen.findByText("Nothing has happened yet.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", async () => Response.json({ error: "down" }, { status: 500 }));
    draw("needs");
    expect(await screen.findByText("Couldn't read it: down")).toBeTruthy();
    cleanup();
    draw("history");
    expect(await screen.findByText("Couldn't read it: down")).toBeTruthy();
    cleanup();
    draw("activity");
    expect(await screen.findByText("Couldn't read it: down")).toBeTruthy();
  });
});
