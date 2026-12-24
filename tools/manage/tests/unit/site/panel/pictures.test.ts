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
import { leftOut, skipWith } from "../../../../src/site/panel/folders.tsx";
import { includeOf, ruleOf } from "../../../../src/site/panel/include.tsx";
import type { Local } from "../../../../src/app/albums/local.ts";
import type { PageView, Row } from "../../../../src/site/panel/api.ts";
import type { EditorProps, InnerBack } from "../../../../src/site/panel/registry.ts";
import { PICTURE_WORDS as PICTURE } from "../../../../src/site/panel/words.ts";
import { PictureGrid, Pictures } from "../../../../src/site/panel/pictures.tsx";
import {
  albumOf,
  coversWith,
  forgetKept,
  heldAfter,
  heldOfWaiting,
  skipped,
  withHeld,
} from "../../../../src/site/panel/pictures/model.ts";

const ALBUM = "studio/albums/drake";

/** A picture's facts, with these. */
const facts = (more: Record<string, unknown> = {}) =>
  ({ who: [], what: [], scene: [], keywords: [], ...more }) as Picture["facts"];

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
    stack: { files: [{ file: "/f/a.jpg", name: "a.jpg" }] } as unknown as NonNullable<
      Picture["stack"]
    >,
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
    stack: { files: [{ file: "/f/b.jpg", name: "b.jpg" }] } as unknown as NonNullable<
      Picture["stack"]
    >,
  },
  {
    id: `${ALBUM}#2`,
    where: "cloud",
    facts: facts({ alt: "Sea" }),
    cloud: { ref: { album: ALBUM, entry: "2" }, name: "c.jpg", kind: "image", draft: true },
  },
  {
    id: "/f/d.jpg",
    where: "local",
    outOf: "skip",
    facts: facts({ alt: "Rock" }),
    stack: { files: [{ file: "/f/d.jpg", name: "d.jpg" }] } as unknown as NonNullable<
      Picture["stack"]
    >,
  },
  { id: `${ALBUM}#gone`, where: "cloud", facts: facts({ alt: "Gone" }) },
];

const MEDIA: AlbumMedia = {
  album: ALBUM,
  pictures: PICTURES,
  absent: [],
  offline: [],
  problems: [],
  unsure: [],
  duplicates: [],
};

const LOCAL: Local = {
  albums: {
    [ALBUM]: [
      { path: "/f", skip: ["d.jpg"] },
      { path: "/g", skip: [] },
    ],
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
    { kind: "item", path: ALBUM, rule: "3+ stars", leftOut: 4 },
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
  tree: unknown;
  local: Local;
  waits: string[] | null;
  rule: unknown;
  wrote: unknown;
  conflicts: unknown[];
}
let tool: Tool;

beforeEach(() => {
  forgetKept();
  tool = {
    media: MEDIA,
    paths: ["/new"],
    sync: SYNC(),
    fail: new Set(),
    calls: [],
    changes: [{ file: "/f/a.jpg", field: "alt", from: "Ice", to: "Pack ice" }],
    waiting: [],
    tree: { path: "/f", files: 2, subfolders: [] },
    local: LOCAL,
    waits: null,
    rule: { gallery: false, recorded: true, site: "3+ stars, not private" },
    wrote: { written: 1, failed: [] },
    conflicts: [],
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "").split("?")[0] as string;
    const at = `${init?.method ?? "GET"} ${path}`;
    tool.calls.push({ at, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    if (path === "/albums/media")
      return "error" in tool.media
        ? Response.json(tool.media, { status: 500 })
        : Response.json(tool.media);
    if (path === "/local")
      return Response.json({ local: tool.local, stamp: "s", waits: tool.waits });
    if (path === "/local/move") return Response.json({ dropped: ["/old"], report: "/s/moved.txt" });
    if (path === "/edits")
      return Response.json({ id: "e1", changes: tool.changes, conflicts: tool.conflicts });
    if (path === "/previews/e1/write") return Response.json(tool.wrote);
    if (path === "/pick-folders") return Response.json({ paths: tool.paths });
    if (path === "/places/path") return Response.json({ timeline: false, points: [] });
    if (path === "/places/fill") return Response.json({ suggestions: [], gaps: [] });
    if (path === "/cloud-edit/waiting") return Response.json(tool.waiting);
    if (path === "/albums/tree") return Response.json(tool.tree);
    if (path === "/albums/rule") return Response.json(tool.rule);
    if (path === "/albums/details") {
      // The record as the run will write it.
      const { select } = (JSON.parse(String(init?.body)) as { set: { select: string } }).set;
      const { select: _was, ...rest } = tool.rule as { select?: string };
      tool.rule = select === "default" ? rest : { ...rest, select };
      return Response.json({ id: "d1" });
    }
    if (path === "/album-sync/preview") return Response.json({ id: "c1", sync: tool.sync });
    if (path === "/cloud-edit/preview")
      return Response.json({
        id: "ce1",
        pictures: [{ entry: "2", name: "c.jpg", changes: [{ field: "alt", from: "", to: "Ice" }] }],
      });
    return Response.json({});
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PAGE = { address: `/${ALBUM}/`, folder: ALBUM, stamp: "p1" } as PageView;

/** Draws the row with these covers. */
const draw = (covers: number[] = [1], page: PageView = PAGE) => {
  const save = vi.fn<(edits: readonly unknown[]) => void>();
  const row: Row = { id: "pictures", kind: "pictures", text: "", count: 4, covers };
  render(createElement(Framed, { page, row, save }));
  return { save };
};

/** The row's editor as the panel draws it: the panel's one Back steps out of its own screens. */
const Framed = (props: Pick<EditorProps, "page" | "row" | "save">) => {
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
    createElement(Pictures, {
      ...props,
      typing: undefined,
      onTyping: () => undefined,
      inner: setInner,
    }),
  );
};

/** What the tool heard at a route, last first. */
const heard = (at: string) => tool.calls.filter((c) => c.at === at).toReversed();

/** The settings as the last write of them has them. */
const lastLocal = (): Local => (heard("PUT /local")[0] as { body: { local: Local } }).body.local;

/** Waits for the grid. */
const grid = () => screen.findByRole("region", { name: "Pictures" });

/** The element with the focus, by its role and name. */
const focused = (role: string, name: string | RegExp) =>
  waitFor(() => expect(document.activeElement).toBe(screen.getByRole(role, { name })));

/** The site reloads, as it does after a write of a page file: the row is drawn again. */
const reload = (covers: number[] = [1]) => {
  cleanup();
  forgetKept(true);
  return draw(covers);
};

describe("the grid", { tags: ["smoke"] }, () => {
  test("each picture with where it stands; the filters count and show", async () => {
    draw();
    expect(screen.getByText("Reading the pictures…")).toBeTruthy();
    await grid();
    expect(screen.getByRole("button", { name: "a.jpg, Cover" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "b.jpg, New, No alt text" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "c.jpg, Draft, Its folder isn't attached" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "d.jpg, Off the page, On this machine only" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "gone, Its folder isn't attached" })).toBeTruthy();
    // Its own file's thumbnail, else the site's copy, over the blurred preview.
    const imgs = [...document.querySelectorAll(".pic-grid img")].map((i) => i.getAttribute("src"));
    expect(imgs[0]).toBe("/_manage/api/thumb?file=%2Ff%2Fa.jpg&size=thumb");
    expect(imgs[2]).toBe(`/_manage/api/albums/thumb?album=${encodeURIComponent(ALBUM)}&entry=2`);
    fireEvent.error(document.querySelector(".pic-grid img") as Element);
    expect((document.querySelector(".pic-thumb") as HTMLElement).style.backgroundImage).toContain(
      "data:image/webp",
    );
    expect(document.querySelectorAll(".pic-grid img")).toHaveLength(3);
    const filters = screen.getByRole("group", { name: "Show" });
    const chips = within(filters)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(chips).toEqual([
      "All 5",
      "No alt text 1",
      "Drafts 1",
      "Waiting for Stage 1",
      "Off the page 1",
    ]);
    for (const [chip, name] of [
      ["No alt text 1", "b.jpg"],
      ["Drafts 1", "c.jpg"],
      ["Waiting for Stage 1", "b.jpg"],
      ["Off the page 1", "d.jpg"],
    ] as const) {
      fireEvent.click(within(filters).getByRole("button", { name: chip }));
      expect(
        screen.getAllByRole("button", { name: new RegExp(`^${name.replace(".", "\\.")}`) }),
      ).toHaveLength(1);
      expect(within(filters).getByRole("button", { name: chip }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    }
    tool.media = { ...MEDIA, pictures: [PICTURES[0] as Picture] };
    cleanup();
    draw([]);
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Drafts 0" }));
    expect(screen.getByText("None shown. Show all to see every picture.")).toBeTruthy();
  });

  test("none yet; a drive not plugged in; pictures that can't be read", async () => {
    tool.media = { ...MEDIA, pictures: [], offline: ["/Volumes/Card"] };
    draw();
    await grid();
    expect(screen.getByText(/No pictures yet/)).toBeTruthy();
    expect(screen.getByText(/Not here now: \/Volumes\/Card/)).toBeTruthy();
    cleanup();
    tool.media = { error: "no record" };
    draw();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The pictures can't be read: no record",
    );
  });

  test("a post's folder is its page path less its month", () => {
    expect(albumOf("blog/posts/2023-03-a-post")).toBe("blog/posts/a-post");
    expect(albumOf(ALBUM)).toBe(ALBUM);
    expect(albumOf("")).toBe("home");
  });
});

describe("a client gallery's grid", { tags: ["smoke"] }, () => {
  test("asks for no alt text: no tile, filter or picture says it's missing", async () => {
    render(
      createElement(PictureGrid, {
        album: "studio/clients/lee",
        stamp: "s",
        covers: [],
        send: true,
      }),
    );
    expect(await screen.findByRole("button", { name: "b.jpg, New" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^No alt text/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "b.jpg, New" }));
    expect(await screen.findByText("b.jpg · New")).toBeTruthy();
    // Its details have no Alt text field; the caption stays.
    expect(screen.queryByLabelText("Alt text")).toBeNull();
    expect(screen.getByLabelText("Caption")).toBeTruthy();
  });
});

describe("a picture's details", { tags: ["smoke"] }, () => {
  test("words and tags wait for Save edits; nothing goes into a file before it", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "a.jpg, Cover" }));
    const one = screen.getByRole("region", { name: "Picture a.jpg" });
    await focused("heading", "Picture a.jpg");
    expect(within(one).getByText("a.jpg · Cover")).toBeTruthy();
    const alt = within(one).getByLabelText("Alt text");
    expect(alt.tagName).toBe("TEXTAREA");
    fireEvent.blur(alt);
    fireEvent.change(alt, { target: { value: " Pack ice " } });
    fireEvent.blur(alt);
    expect(await screen.findByText("Alt text of a.jpg: waiting for Save edits.")).toBeTruthy();
    expect((alt as HTMLTextAreaElement).value).toBe("Pack ice");
    expect(
      await screen.findByText("1 edit waits to be written into the photo files."),
    ).toBeTruthy();
    fireEvent.change(within(one).getByLabelText("Caption"), { target: { value: "  " } });
    fireEvent.blur(within(one).getByLabelText("Caption"));
    // Tags: one taken away (the focus waits in the field), one added by Enter or Add.
    expect(within(one).getByText("Who: Ana")).toBeTruthy();
    fireEvent.click(within(one).getByRole("button", { name: "Remove tag Ana" }));
    expect(within(one).queryByText("Who: Ana")).toBeNull();
    expect(document.activeElement).toBe(within(one).getByLabelText("New tag"));
    fireEvent.click(within(one).getByRole("button", { name: "Add" }));
    const tag = within(one).getByLabelText("New tag");
    fireEvent.change(within(one).getByLabelText("Tag group"), { target: { value: "scene" } });
    fireEvent.change(tag, { target: { value: "Glacier" } });
    fireEvent.keyDown(tag, { key: "a" });
    // Enter that ends a composed word (or a browser's 229 for one) picks the word, adding nothing.
    fireEvent.keyDown(tag, { key: "Enter", isComposing: true });
    fireEvent.keyDown(tag, { key: "Enter", keyCode: 229 });
    expect(within(one).queryByText("Scene: Glacier")).toBeNull();
    fireEvent.keyDown(tag, { key: "Enter" });
    expect(within(one).getByText("Scene: Glacier")).toBeTruthy();
    expect(heard("POST /edits")).toHaveLength(0);
    expect(heard("POST /previews/e1/write")).toHaveLength(0);
    // Its place, with a map.
    expect(within(one).getByText("Ushuaia, Argentina")).toBeTruthy();
    expect(within(one).getByRole("link", { name: "Open on a map" }).getAttribute("href")).toContain(
      "mlat=-54.8",
    );
    // The site reloads: the picture stays open, its edits waiting.
    reload();
    expect(await screen.findByRole("region", { name: "Picture a.jpg" })).toBeTruthy();
    expect(
      await screen.findByText("4 edits wait to be written into the photo files."),
    ).toBeTruthy();
    // Escape steps back to the grid, never out of Pictures; the focus is on the picture.
    const outer = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", outer);
    fireEvent.keyDown(screen.getByLabelText("Caption"), { key: "Escape" });
    document.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();
    await focused("button", "a.jpg, Cover");
    fireEvent.keyDown(screen.getByRole("button", { name: "a.jpg, Cover" }), { key: "a" });
    // Save edits: each file's change shown first, then one press writes them all.
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    await focused("heading", "Save edits");
    expect(await screen.findByText("Alt text of a.jpg: Ice → Pack ice")).toBeTruthy();
    await waitFor(() => expect(heard("POST /edits")).toHaveLength(1));
    expect(heard("POST /edits")[0]?.body).toEqual({
      title: "4 edits to pictures",
      edits: [
        { files: ["/f/a.jpg"], set: { alt: "Pack ice" } },
        { files: ["/f/a.jpg"], clear: ["caption"] },
        { files: ["/f/a.jpg"], remove: ["who|People|Ana"] },
        { files: ["/f/a.jpg"], add: ["scene|Glacier"] },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Write into 1 file" }));
    expect(screen.getByRole("button", { name: "Writing…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Writing…" }));
    expect(
      await screen.findByText("Written into 1 photo file. Stage carries them to the page."),
    ).toBeTruthy();
    expect(heard("POST /previews/e1/write")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Save edits" })).toBeNull();
    await focused("button", "Stage 1");
  });

  test("Save edits names a value it clears or a list; refusals; Back and Discard", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "a.jpg, Cover" }));
    fireEvent.change(screen.getByLabelText("Alt text"), { target: { value: "x" } });
    fireEvent.blur(screen.getByLabelText("Alt text"));
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    await focused("button", "a.jpg, Cover");
    tool.changes = [
      { file: "/f/a.jpg", field: "who", from: ["Ana"], to: [] },
      { file: "/f/a.jpg", field: "caption", from: "", to: null },
    ];
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    expect(await screen.findByText("Who of a.jpg: Ana → nothing")).toBeTruthy();
    expect(screen.getByText("Caption of a.jpg: nothing → nothing")).toBeTruthy();
    expect(heard("POST /edits")[0]?.body).toMatchObject({ title: "Alt text of a.jpg" });
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    await focused("button", "Save edits");
    // Nothing to write: the button waits; the preview or the write refused, it says why.
    tool.changes = [];
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    expect(
      ((await screen.findByRole("button", { name: "Write into 0 files" })) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(screen.getByRole("button", { name: "Write into 0 files" }), {
      key: "Escape",
    });
    await focused("button", "Save edits");
    tool.changes = [{ file: "/f/a.jpg", field: "alt", from: "Ice", to: "x" }];
    tool.fail.add("POST /previews/e1/write");
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    fireEvent.click(await screen.findByRole("button", { name: "Write into 1 file" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /previews/e1/write refused");
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    tool.fail.add("POST /edits");
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /edits refused");
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    // Discard: the files stay as they were; the focus goes to Add pictures.
    fireEvent.click(await screen.findByRole("button", { name: "Discard edits" }));
    expect(
      await screen.findByText("Edits discarded. The photo files are as they were."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save edits" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add pictures" }));
  });

  test("a cover is set, added to the slideshow, shown first or taken off", async () => {
    const { save } = draw([1]);
    await grid();
    fireEvent.click(
      screen.getByRole("button", { name: "c.jpg, Draft, Its folder isn't attached" }),
    );
    const one = screen.getByRole("region", { name: "Picture c.jpg" });
    expect(within(one).getByText(/^Only the site has this picture/)).toBeTruthy();
    expect(within(one).getByText("No place.")).toBeTruthy();
    expect(within(one).queryByRole("link")).toBeNull();
    expect(within(one).queryByRole("button", { name: "Take off the page" })).toBeNull();
    fireEvent.click(within(one).getByRole("button", { name: "Make it the only cover" }));
    expect(save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [2] }]);
    expect(await screen.findByText("Cover set.")).toBeTruthy();
    fireEvent.click(within(one).getByRole("button", { name: "Add to the cover slideshow" }));
    expect(save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [1, 2] }]);
    // The site reloads with the page's new covers: the picture stays open.
    const again = reload([1, 2]);
    const now = await screen.findByRole("region", { name: "Picture c.jpg" });
    fireEvent.click(within(now).getByRole("button", { name: "Show it first" }));
    expect(again.save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [2, 1] }]);
    fireEvent.click(within(now).getByRole("button", { name: "Take out of the cover slideshow" }));
    expect(again.save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [1] }]);
    expect(await screen.findByText("Taken off the covers.")).toBeTruthy();
    const last = reload([2]);
    fireEvent.click(await screen.findByRole("button", { name: "Take off as cover" }));
    // The last cover off takes the list off: an empty one isn't a page's covers.
    expect(last.save).toHaveBeenLastCalledWith([{ path: ["covers"] }]);
    expect(last.save.mock.lastCall?.[0][0]).not.toHaveProperty("value");
    const none = reload([]);
    fireEvent.click(await screen.findByRole("button", { name: "Set as cover" }));
    expect(none.save).toHaveBeenLastCalledWith([{ path: ["covers"], value: [2] }]);
    // Its word comes once the write is done: the test waits for it, so nothing lands after.
    expect(await screen.findByText("Cover set.")).toBeTruthy();
    expect(coversWith([3, 2], 2, "first")).toEqual([2, 3]);
  });

  test("Take off the page puts its file on its folder's skip list; Put back takes it off", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "b.jpg, New, No alt text" }));
    expect(screen.queryByRole("button", { name: /cover/i })).toBeNull();
    const button = screen.getByRole("button", { name: "Take off the page" });
    button.focus();
    fireEvent.click(button);
    // Busy, it waits, and the focus stays on it.
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(1));
    expect(heard("PUT /local")[0]?.body).toEqual({
      stamp: "s",
      local: {
        albums: {
          [ALBUM]: [
            { path: "/f", skip: ["b.jpg", "d.jpg"] },
            { path: "/g", skip: [] },
          ],
        },
        timeline: [],
      },
    });
    expect(await screen.findByText("b.jpg goes at the next Stage.")).toBeTruthy();
    expect(document.activeElement).toBe(button);
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: /^d\.jpg/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put back on the page" }));
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(2));
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: {
        albums: {
          [ALBUM]: [
            { path: "/f", skip: [] },
            { path: "/g", skip: [] },
          ],
        },
      },
    });
    expect(await screen.findByText("d.jpg comes back at the next Stage.")).toBeTruthy();
    // A refused write says why.
    tool.fail.add("PUT /local");
    fireEvent.click(screen.getByRole("button", { name: "Put back on the page" }));
    expect(await screen.findByText("PUT /local refused")).toBeTruthy();
  });

  test("a picture gone since it was opened goes back to the grid", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "b.jpg, New, No alt text" }));
    tool.media = { ...MEDIA, pictures: [PICTURES[0] as Picture] };
    fireEvent.click(screen.getByRole("button", { name: "Take off the page" }));
    expect(await grid()).toBeTruthy();
  });

  test("an album with no folder of its own keeps its settings", () => {
    expect(skipped(LOCAL, "elsewhere", ["/f/a.jpg"], true).albums["elsewhere"]).toEqual([]);
  });

  test("an edit of other files leaves a picture as it is", () => {
    const a = PICTURES[0] as Picture;
    expect(withHeld(a, [{ title: "t", edit: { files: ["/f/b.jpg"], set: { alt: "x" } } }])).toBe(a);
    const cloud = PICTURES[2] as Picture;
    expect(withHeld(cloud, [{ title: "t", edit: { files: ["/f/a.jpg"], add: ["what|x"] } }])).toBe(
      cloud,
    );
    expect(
      withHeld(a, [{ title: "t", edit: { files: ["/f/a.jpg"], add: ["who|People|Ana"] } }]).facts
        .who,
    ).toEqual(["People|Ana"]);
  });

  test("storage that can't be kept: the row works on, for this page's life", async () => {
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
    forgetKept();
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "a.jpg, Cover" }));
    expect(await screen.findByRole("region", { name: "Picture a.jpg" })).toBeTruthy();
  });
});

describe("a picture only the site has", { tags: ["smoke"] }, () => {
  test("its words wait for Save edits too, which writes them on the site", async () => {
    draw();
    await grid();
    fireEvent.click(
      screen.getByRole("button", { name: "c.jpg, Draft, Its folder isn't attached" }),
    );
    const one = screen.getByRole("region", { name: "Picture c.jpg" });
    fireEvent.change(within(one).getByLabelText("Alt text"), { target: { value: "Ice" } });
    fireEvent.blur(within(one).getByLabelText("Alt text"));
    fireEvent.change(within(one).getByLabelText("Caption"), { target: { value: " " } });
    fireEvent.blur(within(one).getByLabelText("Caption"));
    expect((within(one).getByLabelText("Alt text") as HTMLTextAreaElement).value).toBe("Ice");
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    expect(await screen.findByText("Alt text of c.jpg: nothing → Ice")).toBeTruthy();
    // Nothing for the files: no file preview is asked for.
    expect(heard("POST /edits")).toHaveLength(0);
    expect(heard("POST /cloud-edit/preview")[0]?.body).toEqual({
      album: ALBUM,
      changes: [
        {
          id: "held-0",
          title: "Alt text of c.jpg",
          set: { alt: "Ice" },
          add: [],
          remove: [],
          targets: [{ ref: { files: [], cloud: { album: ALBUM, entry: "2" } }, was: {} }],
          source: "edit",
        },
        {
          id: "held-1",
          title: "Caption of c.jpg",
          set: { caption: "" },
          add: [],
          remove: [],
          targets: [{ ref: { files: [], cloud: { album: ALBUM, entry: "2" } }, was: {} }],
          source: "edit",
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Write on the site for 1" }));
    expect(await screen.findByText("Written on the site for 1 picture.")).toBeTruthy();
    expect(heard("POST /cloud-edit/ce1/run")).toHaveLength(1);
  });

  test("with an edit to files too, Save writes both", async () => {
    draw();
    await grid();
    fireEvent.click(
      screen.getByRole("button", { name: "c.jpg, Draft, Its folder isn't attached" }),
    );
    fireEvent.change(screen.getByLabelText("Alt text"), { target: { value: "Ice" } });
    fireEvent.blur(screen.getByLabelText("Alt text"));
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "a.jpg, Cover" }));
    fireEvent.change(screen.getByLabelText("Alt text"), { target: { value: "Pack ice" } });
    fireEvent.blur(screen.getByLabelText("Alt text"));
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Write into 1 file and on the site for 1" }),
    );
    expect(
      await screen.findByText("Written into 1 photo file, and on the site for 1 picture."),
    ).toBeTruthy();
    expect(heard("POST /edits")[0]?.body).toMatchObject({ edits: [{ files: ["/f/a.jpg"] }] });
  });
});

/** Sets a picture's alt text from the grid, and steps back to the grid. */
const altOf = async (name: string, value: string) => {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
  fireEvent.change(screen.getByLabelText("Alt text"), { target: { value } });
  fireEvent.blur(screen.getByLabelText("Alt text"));
  fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
};

describe("a write that doesn't go through whole", { tags: ["smoke"] }, () => {
  test("files exiftool couldn't write are named, and only their edits still wait", async () => {
    draw();
    await grid();
    await altOf("a.jpg", "Ice");
    await altOf("b.jpg", "Seal");
    tool.changes = [
      { file: "/f/a.jpg", field: "alt", from: "", to: "Ice" },
      { file: "/f/b.jpg", field: "alt", from: "", to: "Seal" },
    ];
    tool.wrote = { written: 1, failed: [{ file: "/f/b.xmp", error: "Can't write the sidecar" }] };
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    fireEvent.click(await screen.findByRole("button", { name: "Write into 2 files" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "1 file couldn't be written; the other 1 was. The edits to it still wait in Save edits:",
    );
    expect(within(alert).getByText("b.xmp: Can't write the sidecar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Write into/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    expect(
      await screen.findByText("1 edit waits to be written into the photo files."),
    ).toBeTruthy();
    // Saved again, only b.jpg's edit is asked for.
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    await waitFor(() => expect(heard("POST /edits")).toHaveLength(2));
    expect(heard("POST /edits")[0]?.body).toMatchObject({
      edits: [{ files: ["/f/b.jpg"], set: { alt: "Seal" } }],
    });
  });

  test("written into the files but refused on the site, only the site's edit still waits", async () => {
    draw();
    await grid();
    await altOf("c.jpg", "Ice");
    await altOf("a.jpg", "Pack ice");
    tool.fail.add("POST /cloud-edit/ce1/run");
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Write into 1 file and on the site for 1" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe("POST /cloud-edit/ce1/run refused");
    expect(heard("POST /previews/e1/write")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    tool.fail.clear();
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    expect(await screen.findByRole("button", { name: "Write on the site for 1" })).toBeTruthy();
    // a.jpg's edit went into its file: it isn't written again.
    expect(heard("POST /edits")).toHaveLength(1);
  });

  test("edits that set a fact back and forth are named before the write", async () => {
    draw();
    await grid();
    await altOf("a.jpg", "Glacier");
    tool.changes = [{ file: "/f/a.jpg", field: "alt", from: "", to: "Ice" }];
    tool.conflicts = [
      { file: "/f/a.jpg", fact: "town", values: ["Ushuaia", "Puerto Williams"] },
      { file: "", fact: "rounds", values: ["still changing after 8 rounds"] },
    ];
    fireEvent.click(await screen.findByRole("button", { name: "Save edits" }));
    const list = await screen.findByRole("list", {
      name: "These stay as they are, since the edits set them back and forth:",
    });
    expect(within(list).getByText("Town of a.jpg: Ushuaia, Puerto Williams")).toBeTruthy();
    expect(within(list).getByText("still changing after 8 rounds")).toBeTruthy();
  });

  test("of each held edit, the files that failed, and its site pictures unless they ran", () => {
    const a = { title: "A", edit: { files: ["/f/a.CR3", "/f/b.jpg"], set: { alt: "x" } } };
    const c = {
      title: "C",
      edit: { files: [], cloud: [{ album: ALBUM, entry: "2" }], set: { alt: "y" } },
      waiting: "w1",
    };
    // A RAW's sidecar failing is its RAW failing, by either sidecar name.
    expect(heldAfter([a, c], new Set(["/f/a.xmp"]), false)).toEqual([
      { title: "A", edit: { files: ["/f/a.CR3"], set: { alt: "x" } } },
      c,
    ]);
    expect(heldAfter([a], new Set(["/f/b.jpg.xmp"]), true)).toEqual([
      { title: "A", edit: { files: ["/f/b.jpg"], set: { alt: "x" } } },
    ]);
    expect(heldAfter([a, c], new Set(), true)).toEqual([]);
  });
});

describe("Time and place", { tags: ["smoke"] }, () => {
  test("opens from the grid, headed and focused; Back returns to the grid", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Time and place" }));
    expect(await screen.findByRole("region", { name: "Time and place" })).toBeTruthy();
    await focused("heading", "Time and place");
    // None has a time: the chip picks them all.
    fireEvent.click(screen.getByRole("button", { name: /without a time/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    await focused("button", "Time and place");
  });
});

describe("Time and place, timed", { tags: ["smoke"] }, () => {
  test("a picture opens on a double click", async () => {
    const [first, ...rest] = PICTURES as [Picture, ...Picture[]];
    tool.media = {
      ...MEDIA,
      pictures: [{ ...first, facts: { ...first.facts, taken: "2024-12-24 10:00:00" } }, ...rest],
    };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Time and place" }));
    fireEvent.doubleClick(await screen.findByRole("button", { name: /^a\.jpg, Dec 24/ }));
    expect(await screen.findByRole("heading", { name: "Picture a.jpg" })).toBeTruthy();
  });
});

/** A picture with files here, from a camera, taken at a clock reading. */
const shot = (name: string, camera: string, taken: string, zone?: string): Picture =>
  ({
    id: `/f/${name}`,
    where: "local",
    facts: facts({ taken, ...(zone ? { zone } : {}) }),
    stack: {
      files: [{ file: `/f/${name}`, name }],
      facts: facts({ taken, ...(zone ? { zone } : {}) }),
      camera,
      gear: [{ kind: "camera", name: camera }],
    },
  }) as unknown as Picture;

describe("Time and place, two cameras", { tags: ["smoke"] }, () => {
  test("a clock that's off is applied, and waits for Save edits", async () => {
    const times = ["09:39", "12:26", "16:02"];
    tool.media = {
      ...MEDIA,
      pictures: [
        ...times.map((t, i) => shot(`r${i}.jpg`, "R8", `2024-12-24 ${t}:00`, "-03:00")),
        ...times.map((t, i) =>
          shot(
            `g${i}.jpg`,
            "HERO",
            `2024-12-24 ${String(Number(t.slice(0, 2)) - 3).padStart(2, "0")}${t.slice(2)}:00`,
          ),
        ),
      ],
    };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Time and place" }));
    // At Panel width one camera shows at a time: the one whose clock is off.
    fireEvent.click(await screen.findByRole("button", { name: "HERO, Clock looks off" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("HERO clock shifted for 3 pictures")).toBeTruthy();
  });
});

describe("several picked", { tags: ["smoke"] }, () => {
  test("one alt text or tag for all waits for Save edits; unpicked", async () => {
    draw();
    await grid();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick a.jpg" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick b.jpg" }));
    const picked = screen.getByRole("region", { name: "2 picked" });
    const apply = within(picked).getAllByRole("button", { name: "Apply" });
    expect(apply.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.change(within(picked).getByLabelText("Alt text for all"), {
      target: { value: "Ice " },
    });
    fireEvent.click(apply[0] as HTMLElement);
    expect(
      await screen.findByText("Alt text for 2 pictures: waiting for Save edits."),
    ).toBeTruthy();
    expect((apply[1] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(picked).getByLabelText("Add a tag to all"), {
      target: { value: "Ice" },
    });
    fireEvent.click(apply[1] as HTMLElement);
    expect(screen.getByText("2 edits wait to be written into the photo files.")).toBeTruthy();
    // The grid shows them: b.jpg has alt text now.
    expect(screen.getByRole("button", { name: "b.jpg, New" })).toBeTruthy();
    expect(heard("POST /edits")).toHaveLength(0);
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick b.jpg" }));
    expect(screen.getByRole("region", { name: "1 picked" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unpick all" }));
    expect(screen.queryByRole("region", { name: /picked/ })).toBeNull();
  });

  test("a picked picture gone from the files holds nothing", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick a.jpg" }));
    tool.media = { ...MEDIA, pictures: PICTURES.slice(1) };
    // The Put back of another reads the pictures again: a.jpg is gone, still picked.
    fireEvent.click(screen.getByRole("button", { name: /^d\.jpg/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put back on the page" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to Pictures" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "a.jpg, Cover" })).toBeNull());
    const picked = screen.getByRole("region", { name: "1 picked" });
    fireEvent.change(within(picked).getByLabelText("Alt text for all"), { target: { value: "y" } });
    fireEvent.click(within(picked).getAllByRole("button", { name: "Apply" })[0] as HTMLElement);
    expect(screen.queryByRole("button", { name: "Save edits" })).toBeNull();
  });
});

describe("Add pictures and Stage", { tags: ["smoke"] }, () => {
  test("the folders attached are listed; one detached, one picked once; refusals said", async () => {
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    await focused("heading", "Add pictures");
    const list = await screen.findByRole("list", { name: "Folders attached" });
    expect([...list.querySelectorAll(".pic-path")].map((e) => e.textContent)).toEqual(["/f", "/g"]);
    fireEvent.click(screen.getByRole("button", { name: "Detach /g" }));
    expect(
      await screen.findByText("/g detached. Its pictures leave at the next Stage."),
    ).toBeTruthy();
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/f" }] } },
    });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pick a folder" }));
    tool.paths = ["/new", "/f"];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect(
      await screen.findByText("Folder attached. Stage makes its pictures' web copies."),
    ).toBeTruthy();
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/f" }, { path: "/g" }, { path: "/new", skip: [] }] } },
    });
    tool.paths = [];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Pick a folder" }).getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    expect(heard("PUT /local")).toHaveLength(2);
    tool.fail.add("POST /pick-folders");
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /pick-folders refused");
    // Escape: back to the grid, on Add pictures.
    fireEvent.keyDown(screen.getByRole("button", { name: "Pick a folder" }), { key: "Escape" });
    await focused("button", "Add pictures");
  });

  test("an album new to the settings gets its first folder; settings that can't be read", async () => {
    draw([], { ...PAGE, folder: "studio/albums/new" });
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    expect(await screen.findByText("No folder is attached yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(1));
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { "studio/albums/new": [{ path: "/new", skip: [] }] } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    tool.fail.add("GET /local");
    fireEvent.click(await screen.findByRole("button", { name: "Add pictures" }));
    expect((await screen.findByRole("alert")).textContent).toBe("GET /local refused");
  });

  test("Stage says what it would do, leaves out and changes besides, then what it made", async () => {
    tool.sync = SYNC({
      send: [{ name: "b.jpg", held: ["no alt text"] }, { name: "e.jpg" }],
      parts: [
        {
          kind: "item",
          path: ALBUM,
          rule: "3+ stars",
          leftOut: 4,
          newTags: ["scene|Glacier", "Kayak"],
          newGear: ["EOS R8 (added to Toolkit's cameras)"],
          albumFacts: { camera: "EOS R8", lenses: null },
        },
        { kind: "gallery", path: "g" },
      ],
    });
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Stage 1" }));
    expect(screen.getByText("Looking at what Stage would do…")).toBeTruthy();
    await focused("heading", "Stage");
    expect(await screen.findByText("1 to add, 2 to change.")).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "1 picture is left out of this Stage:" }).textContent,
    ).toBe("b.jpg: no alt text");
    expect(screen.getByText("4 pictures stay off: the page takes 3+ stars.")).toBeTruthy();
    const besides = screen.getByRole("list", { name: "Stage also changes:" });
    expect([...besides.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "New tags join the site's labels: Scene: Glacier, Kayak",
      "Gear: EOS R8 (added to Toolkit's cameras)",
      "This page's facts: camera: EOS R8, lenses cleared",
    ]);
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({ album: ALBUM });
    // As drafts: looked at again, with gaps let through.
    tool.sync = SYNC({ send: [{ name: "b.jpg" }, { name: "e.jpg" }] });
    fireEvent.click(screen.getByRole("checkbox", { name: /as drafts/ }));
    expect(await screen.findByText("2 to add, 2 to change.")).toBeTruthy();
    expect(heard("POST /album-sync/preview")[0]?.body).toEqual({ album: ALBUM, allowGaps: true });
    tool.media = { ...MEDIA, pictures: [PICTURES[0] as Picture] };
    fireEvent.click(screen.getByRole("button", { name: "Stage now" }));
    fireEvent.click(screen.getByRole("button", { name: "Staging…" }));
    expect(
      await screen.findByText(
        "Staged: 2 added, 2 changed, 1 as a draft. Publish uploads the copies.",
      ),
    ).toBeTruthy();
    expect(heard("POST /cloud/c1/run")).toHaveLength(1);
    await focused("button", "Stage");
    // Nothing new, one left out, one part blocked.
    tool.sync = SYNC({
      send: [],
      update: [],
      remove: [],
      parts: [{ kind: "item", path: ALBUM, rule: "all", leftOut: 1, blocked: "no time" }],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    expect(await screen.findByText("Nothing new to stage.")).toBeTruthy();
    expect(screen.getByText("1 picture stays off: the page takes all.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("no time");
    expect((screen.getByRole("button", { name: "Stage now" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    // Several, as drafts: said so.
    tool.sync = SYNC({ send: [], update: [], remove: [{}] });
    tool.fail.add("POST /cloud/c1/run");
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    expect(await screen.findByText("1 to take off.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stage now" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /cloud/c1/run refused");
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    tool.fail.add("POST /album-sync/preview");
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /album-sync/preview refused");
  });

  test("Staged words for what it took off and for several drafts", () => {
    // The words alone: what a Stage made, as it says it on the grid.
    expect(PICTURE.stagedSays({ add: 0, change: 0, off: 2 }, 0)).toBe(
      "Staged: 2 taken off. Publish uploads the copies.",
    );
    expect(PICTURE.stagedSays({ add: 3, change: 0, off: 0 }, 2)).toBe(
      "Staged: 3 added, 2 as drafts. Publish uploads the copies.",
    );
  });

  test("left before the tool answers, nothing is set", async () => {
    draw();
    cleanup();
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Stage 1" }));
    cleanup();
    forgetKept();
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    cleanup();
    forgetKept();
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "a.jpg, Cover" }));
    fireEvent.change(screen.getByLabelText("Alt text"), { target: { value: "x" } });
    fireEvent.blur(screen.getByLabelText("Alt text"));
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    cleanup();
    tool.media = { error: "x" };
    forgetKept();
    draw();
    cleanup();
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(tool.calls.length).toBeGreaterThan(0);
  });
});

describe("the folders inside an attached folder", { tags: ["smoke"] }, () => {
  test("a box each, with its files; turned off and on; one attached by itself goes its own way", async () => {
    tool.local = {
      ...LOCAL,
      albums: {
        [ALBUM]: [
          { path: "/f", skip: [], skipFolders: ["Day 2"] },
          { path: "/g", skip: [] },
        ],
      },
    };
    tool.tree = {
      path: "/f",
      files: 2,
      subfolders: [
        { path: "Day 2", files: 3 },
        { path: "Day 2/Rejects", files: 1 },
        { path: "Lee", files: 1, attached: ["studio/clients/lee"] },
        { path: "RAW", files: 1200 },
      ],
    };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    const open = await screen.findByRole("button", { name: "Settings for /f" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    const list = await screen.findByRole("list", { name: "The folders inside /f" });
    expect(heard("GET /albums/tree")).toHaveLength(1);
    const box = (name: string) => within(list).getByRole("checkbox", { name }) as HTMLInputElement;
    expect(box("Day 2 · 3 files").checked).toBe(false);
    // Left out by the folder above it: only that folder's box changes it.
    expect(box("Rejects · 1 file").disabled).toBe(true);
    expect(box("RAW · 1,200 files").checked).toBe(true);
    expect(within(list).getByText("Lee is attached by itself, to studio/clients/lee")).toBeTruthy();
    fireEvent.click(box("Day 2 · 3 files"));
    expect(
      await screen.findByText("Saved. The next Stage takes the folders as ticked."),
    ).toBeTruthy();
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: { albums: { [ALBUM]: [{ path: "/f", skip: [] }, { path: "/g" }] } },
    });
    expect(lastLocal().albums[ALBUM]?.[0]).not.toHaveProperty("skipFolders");
    // A second press while the first is written is let go.
    fireEvent.click(box("RAW · 1,200 files"));
    fireEvent.click(box("RAW · 1,200 files"));
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(2));
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: {
        albums: { [ALBUM]: [{ path: "/f", skipFolders: ["Day 2", "RAW"] }, { path: "/g" }] },
      },
    });
    // The folders inside not taken at all.
    fireEvent.click(screen.getByRole("checkbox", { name: "Take the folders inside it too" }));
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(3));
    expect(heard("PUT /local")[0]?.body).toMatchObject({
      local: {
        albums: {
          [ALBUM]: [{ path: "/f", subfolders: false, skipFolders: ["Day 2"] }, { path: "/g" }],
        },
      },
    });
    fireEvent.click(open);
    expect(screen.queryByRole("list", { name: "The folders inside /f" })).toBeNull();
  });

  test("none inside, not taken, a drive unplugged, a tree that can't be read; while busy", async () => {
    tool.local = { ...LOCAL, albums: { [ALBUM]: [{ path: "/f", skip: [], subfolders: false }] } };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Settings for /f" }));
    const take = (await screen.findByRole("checkbox", {
      name: "Take the folders inside it too",
    })) as HTMLInputElement;
    expect(take.checked).toBe(false);
    expect(screen.queryByText("It has no folders inside.")).toBeNull();
    fireEvent.click(take);
    fireEvent.click(take);
    await waitFor(() => expect(heard("PUT /local")).toHaveLength(1));
    expect(lastLocal().albums[ALBUM]?.[0]).toEqual({
      path: "/f",
      skip: [],
    });
    fireEvent.click(screen.getByRole("button", { name: "Settings for /f" }));
    tool.tree = { path: "/f", files: 0, subfolders: [], offline: true };
    fireEvent.click(screen.getByRole("button", { name: "Settings for /f" }));
    expect(
      await screen.findByText("Its drive isn't plugged in, so the folders inside can't be shown."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settings for /f" }));
    tool.fail.add("GET /albums/tree");
    fireEvent.click(screen.getByRole("button", { name: "Settings for /f" }));
    expect((await screen.findByRole("alert")).textContent).toBe("GET /albums/tree refused");
    cleanup();
    forgetKept();
    tool.fail.clear();
    tool.local = { ...LOCAL, albums: { [ALBUM]: [{ path: "/f", skip: [] }] } };
    tool.tree = { path: "/f", files: 0, subfolders: [] };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Settings for /f" }));
    expect(await screen.findByText("It has no folders inside.")).toBeTruthy();
  });

  test("which are left out, and the list once one is turned on or off", () => {
    expect(leftOut("Day 2/Rejects", ["Day 2"])).toBe(true);
    expect(leftOut("Day 2", ["Day 2"])).toBe(true);
    expect(leftOut("Day 20", ["Day 2"])).toBe(false);
    expect(skipWith(["Day 2", "Day 2/Rejects", "RAW"], "Day 2", true)).toEqual(["RAW"]);
    expect(skipWith(["RAW"], "Day 2", false)).toEqual(["RAW", "Day 2"]);
  });
});

describe("folder settings waiting to move from .env", { tags: ["smoke"] }, () => {
  test("named with the folders they wait for; moved without them once sure; refused", async () => {
    tool.waits = ["/Volumes/Photos", "/Volumes/Old"];
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    const part = await screen.findByRole("region", { name: /haven't moved yet/ });
    expect(within(part).getByRole("list", { name: "Folders not plugged in" }).textContent).toBe(
      "/Volumes/Photos/Volumes/Old",
    );
    fireEvent.click(within(part).getByRole("button", { name: "Move without them" }));
    expect(within(part).getByText(/leaves those folders' settings behind/)).toBeTruthy();
    fireEvent.click(within(part).getByRole("button", { name: "Keep waiting" }));
    expect(heard("POST /local/move")).toHaveLength(0);
    fireEvent.click(within(part).getByRole("button", { name: "Move without them" }));
    tool.fail.add("POST /local/move");
    fireEvent.click(within(part).getByRole("button", { name: "Move without them" }));
    expect((await within(part).findByRole("alert")).textContent).toBe("POST /local/move refused");
    tool.fail.delete("POST /local/move");
    const sure = within(part).getByRole("button", { name: "Move without them" });
    fireEvent.click(sure);
    fireEvent.click(sure);
    tool.waits = null;
    expect(
      await screen.findByText(
        "Moved the folder settings from .env. 1 not kept whole. The full report is in /s/moved.txt.",
      ),
    ).toBeTruthy();
    expect(heard("POST /local/move")).toHaveLength(2);
    expect(heard("POST /local/move")[0]?.body).toEqual({ without: true });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: /haven't moved yet/ })).toBeNull(),
    );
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
      heldOfWaiting(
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
    expect(heldOfWaiting(waiting("w2", "1", { what: undefined as never }), bare)).toEqual({
      title: "Edit w2",
      waiting: "w2",
      edit: { files: [] },
    });
  });

  test("each whose picture is here waits for Save edits, the rest say they wait; written, dropped", async () => {
    tool.waiting = [
      waiting("w1", "1", { alt: "Berg" }),
      waiting("w2", "2", { alt: "Away" }),
      { ...waiting("w3", "9", {}), targets: [] },
    ];
    draw();
    await grid();
    expect(await screen.findByRole("button", { name: "Save edits" })).toBeTruthy();
    expect(
      screen.getByText(
        "2 edits made on the site wait for their pictures' folder: Save edits offers them once the folder is attached and plugged in.",
      ),
    ).toBeTruthy();
    // Read again, the one already held isn't held twice.
    fireEvent.click(screen.getByRole("button", { name: /^d\.jpg/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put back on the page" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to Pictures" }));
    await waitFor(() => expect(heard("GET /cloud-edit/waiting").length).toBeGreaterThan(1));
    expect(await screen.findByText(/^1 edit waits/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save edits" }));
    await screen.findByRole("button", { name: "Write into 1 file" });
    expect(heard("POST /edits")[0]?.body).toMatchObject({
      edits: [{ files: ["/f/a.jpg"], set: { alt: "Berg" } }],
    });
    tool.waiting = [waiting("w2", "2", { alt: "Away" })];
    fireEvent.click(screen.getByRole("button", { name: "Write into 1 file" }));
    await waitFor(() => expect(heard("POST /cloud-edit/waiting/drop")).toHaveLength(1));
    expect(heard("POST /cloud-edit/waiting/drop")[0]?.body).toEqual({ album: ALBUM, ids: ["w1"] });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save edits" })).toBeNull());
    expect(
      await screen.findByText(/^1 edit made on the site waits for its picture's folder/),
    ).toBeTruthy();
  });

  test("discarded, they wait no more; a drop or a list that can't be read", async () => {
    tool.waiting = [waiting("w1", "1", { alt: "Berg" })];
    draw();
    await grid();
    tool.fail.add("POST /cloud-edit/waiting/drop");
    fireEvent.click(await screen.findByRole("button", { name: "Discard edits" }));
    expect(await screen.findByText("POST /cloud-edit/waiting/drop refused")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save edits" })).toBeTruthy();
    tool.fail.delete("POST /cloud-edit/waiting/drop");
    tool.waiting = [];
    fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
    expect(
      await screen.findByText("Edits discarded. The photo files are as they were."),
    ).toBeTruthy();
    expect(heard("POST /cloud-edit/waiting/drop")[0]?.body).toEqual({ album: ALBUM, ids: ["w1"] });
    cleanup();
    forgetKept();
    tool.fail.add("GET /cloud-edit/waiting");
    draw();
    await grid();
    await waitFor(() => expect(heard("GET /cloud-edit/waiting").length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "Save edits" })).toBeNull();
  });
});

describe("a film", { tags: ["smoke"] }, () => {
  test("plays from its own file in its details, its thumbnail the still", async () => {
    tool.media = {
      ...MEDIA,
      pictures: [
        {
          ...(PICTURES[1] as Picture),
          id: "/f/m.mov",
          stack: {
            files: [{ file: "/f/m.mov", name: "m.mov", kind: "video" }],
          } as unknown as NonNullable<Picture["stack"]>,
        },
      ],
    };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: /^m\.mov/ }));
    const film = (await screen.findByLabelText("m.mov, played from its file")) as HTMLVideoElement;
    expect(film.localName).toBe("video");
    expect(film.getAttribute("src")).toBe("/_manage/api/film?file=%2Ff%2Fm.mov");
    expect(film.getAttribute("poster")).toBe("/_manage/api/thumb?file=%2Ff%2Fm.mov&size=thumb");
    expect(film.controls).toBe(true);
  });
});

/** The page's Include menu. */
const pageField = () => screen.getByLabelText("Include, for the whole page") as HTMLSelectElement;

describe("Include", { tags: ["smoke"] }, () => {
  test("a rule read as a choice, and the rule each choice writes", () => {
    expect(includeOf(undefined)).toEqual({ kind: "above", value: "" });
    expect(includeOf(" ")).toEqual({ kind: "above", value: "" });
    expect(includeOf("Every file")).toEqual({ kind: "every", value: "" });
    expect(includeOf("4+ stars")).toEqual({ kind: "4", value: "" });
    expect(includeOf("3+star")).toEqual({ kind: "3", value: "" });
    expect(includeOf("label red")).toEqual({ kind: "label", value: "Red" });
    expect(includeOf("label Pink")).toEqual({ kind: "custom", value: "label Pink" });
    expect(includeOf("keyword birds ")).toEqual({ kind: "keyword", value: "birds" });
    expect(includeOf("4+ stars, not private")).toEqual({
      kind: "custom",
      value: "4+ stars, not private",
    });
    expect(ruleOf({ kind: "above", value: "" })).toBeUndefined();
    expect(ruleOf({ kind: "every", value: "" })).toBe("every file");
    expect(ruleOf({ kind: "3", value: "" })).toBe("3+ stars");
    expect(ruleOf({ kind: "label", value: "" })).toBeNull();
    expect(ruleOf({ kind: "label", value: "Red" })).toBe("label Red");
    expect(ruleOf({ kind: "keyword", value: " " })).toBeNull();
    expect(ruleOf({ kind: "keyword", value: "birds" })).toBe("keyword birds");
    expect(ruleOf({ kind: "custom", value: "" })).toBeNull();
    expect(ruleOf({ kind: "custom", value: "4+ stars" })).toBe("4+ stars");
  });

  test("the page's rule goes into its record; a folder's into the settings, over the page's", async () => {
    tool.rule = {
      gallery: false,
      recorded: true,
      site: "3+ stars, not private",
      select: "4+ stars",
    };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    const page = (await screen.findByLabelText("Include, for the whole page")) as HTMLSelectElement;
    expect(page.value).toBe("4");
    expect(screen.getByText("Files you rated 4 or 5 stars in Lightroom.")).toBeTruthy();
    fireEvent.change(pageField(), { target: { value: "above" } });
    expect(
      await screen.findByText("The page now takes the site's default. The next Stage follows it."),
    ).toBeTruthy();
    expect(heard("POST /albums/details")[0]?.body).toEqual({
      id: ALBUM,
      set: { select: "default" },
    });
    expect(heard("POST /cloud/d1/run")).toHaveLength(1);
    await waitFor(() =>
      expect(screen.getByText("The site's default: 3+ stars, not private.")).toBeTruthy(),
    );
    // A color label waits for its label; a keyword and Custom for their words and Apply.
    fireEvent.change(pageField(), { target: { value: "label" } });
    expect(heard("POST /albums/details")).toHaveLength(1);
    const labels = screen.getByRole("group", { name: "Color label" });
    fireEvent.click(within(labels).getByRole("button", { name: "Green" }));
    expect(
      await screen.findByText("The page now takes label Green. The next Stage follows it."),
    ).toBeTruthy();
    fireEvent.change(pageField(), { target: { value: "keyword" } });
    const keyword = screen.getByLabelText("Keyword");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(heard("POST /albums/details")).toHaveLength(2);
    fireEvent.change(keyword, { target: { value: "birds" } });
    fireEvent.keyDown(keyword, { key: "a" });
    fireEvent.keyDown(keyword, { key: "Enter", isComposing: true });
    expect(heard("POST /albums/details")).toHaveLength(2);
    fireEvent.keyDown(keyword, { key: "Enter" });
    await waitFor(() => expect(heard("POST /albums/details")).toHaveLength(3));
    expect(heard("POST /albums/details")[0]?.body).toEqual({
      id: ALBUM,
      set: { select: "keyword birds" },
    });
    fireEvent.change(pageField(), { target: { value: "custom" } });
    expect(screen.getByText(/Parts joined by commas/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Rule"), { target: { value: "4+ stars, not private" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(heard("POST /albums/details")).toHaveLength(4));
    fireEvent.change(pageField(), { target: { value: "every" } });
    await waitFor(() => expect(heard("POST /albums/details")).toHaveLength(5));
    tool.fail.add("POST /albums/details");
    fireEvent.change(pageField(), { target: { value: "3" } });
    expect((await screen.findByRole("alert")).textContent).toBe("POST /albums/details refused");
    // Refused, the menu goes back to the rule set.
    await waitFor(() => expect(pageField().value).toBe("every"));
    tool.fail.clear();

    // A folder's own rule, over the page's.
    fireEvent.click(screen.getByRole("button", { name: "Settings for /f" }));
    const folder = (await screen.findByLabelText("Include, from this folder")) as HTMLSelectElement;
    expect(folder.value).toBe("above");
    expect(screen.getByText("The page's rule: every file.")).toBeTruthy();
    fireEvent.change(folder, { target: { value: "every" } });
    expect(
      await screen.findByText("/f now gives every file. The next Stage follows it."),
    ).toBeTruthy();
    expect(lastLocal().albums[ALBUM]?.[0]).toEqual({
      path: "/f",
      skip: ["d.jpg"],
      select: "every file",
    });
    tool.local = {
      ...LOCAL,
      albums: { [ALBUM]: [{ path: "/f", skip: [], select: "every file" }] },
    };
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Include, from this folder") as HTMLSelectElement).value).toBe(
        "every",
      ),
    );
    fireEvent.change(screen.getByLabelText("Include, from this folder"), {
      target: { value: "above" },
    });
    expect(
      await screen.findByText("/f now follows the page's rule. The next Stage follows it."),
    ).toBeTruthy();
    expect(lastLocal().albums[ALBUM]?.[0]).toEqual({ path: "/f", skip: [] });
  });

  test("a page with no record yet takes the site's default until its first Stage", async () => {
    tool.rule = { gallery: false, recorded: false, site: "3+ stars, not private" };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    expect(
      await screen.findByText(
        "Include, for the whole page: the site's default (3+ stars, not private). Its first Stage makes the page's record, and then the rule can be changed here.",
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Include, for the whole page")).toBeNull();
  });

  test("a client gallery takes every photo: only its folders have a rule", async () => {
    tool.rule = { gallery: true };
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Settings for /f" }));
    expect(await screen.findByLabelText("Include, from this folder")).toBeTruthy();
    expect(screen.queryByLabelText("Include, for the whole page")).toBeNull();
    expect(screen.getByText("The page's rule: Every file.")).toBeTruthy();
    cleanup();
    forgetKept();
    tool.fail.add("GET /albums/rule");
    draw();
    await grid();
    fireEvent.click(screen.getByRole("button", { name: "Add pictures" }));
    expect((await screen.findByRole("alert")).textContent).toBe("GET /albums/rule refused");
  });
});
