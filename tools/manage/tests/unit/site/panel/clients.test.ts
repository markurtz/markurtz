// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Clients page's Client galleries row over a stand-in tool: the list, one gallery (show it on
// the site, its details, its links, Delete), its photos with Send, and a new gallery. Every step
// that changes the client bucket or a link is looked at first and runs as shown.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freed } from "../../../helpers/press.ts";
import type { AlbumRow } from "../../../../src/app/albums/types.ts";
import type { LinkRow } from "../../../../src/catalog/links.ts";
import type { GalleryDetails } from "../../../../src/site/clients/routes.ts";
import type { PageView, Row } from "../../../../src/site/panel/api.ts";
import { usePublishAs } from "../../../../src/site/panel/publishAs.ts";
import type { EditorProps, InnerBack } from "../../../../src/site/panel/registry.ts";
import { Galleries, GalleriesDoor } from "../../../../src/site/panel/clients.tsx";

const SHOWN_KEY = "manage:gallery";

const ROW = (id: string, more: Partial<AlbumRow> = {}): AlbumRow => ({
  id: `studio/clients/${id}`,
  section: "studio" as AlbumRow["section"],
  kind: "gallery",
  title: id,
  count: 4,
  draft: false,
  year: "2026",
  folders: 1,
  ...more,
});

const LINKS: LinkRow[] = [
  {
    gallery: "alex-sam",
    id: "L1",
    download: true,
    shareOne: true,
    shareSets: true,
    made: "2026-12-01",
    opened: "2026-12-03",
    ends: "2026-12-15",
    state: "live",
    note: "For Alex",
    url: "https://markurtz.com/studio/clients/#a.b",
    shares: [{ id: "s", download: false, photos: 2, made: "2026-12-02" }],
  },
  {
    gallery: "alex-sam",
    id: "L2",
    download: false,
    shareOne: true,
    shareSets: true,
    made: "2026-11-01",
    state: "revoked",
    shares: [],
  },
  {
    gallery: "alex-sam",
    id: "L3",
    download: false,
    shareOne: true,
    shareSets: false,
    made: "2026-11-02",
    state: "live",
    url: "https://markurtz.com/studio/clients/#c.d",
    shares: [],
  },
];

/** The stand-in tool: its answers, and the calls it heard with their bodies. */
interface Tool {
  albums: AlbumRow[];
  problems: string[];
  details: GalleryDetails;
  links: LinkRow[];
  write: "ok" | "clash" | "refuse" | "text";
  picked: string[];
  fail: Set<string>;
  calls: { at: string; url: string; body?: unknown }[];
}
let tool: Tool;

const GALLERY_PAGE: PageView = {
  address: "studio/clients/alex-sam",
  folder: "/p/alex-sam",
  file: "/p/alex-sam/gallery.yaml",
  stamp: "s1",
  title: "Alex and Sam",
  summary: "",
  rows: [],
  kind: "gallery",
  doc: {},
};

const DETAILS: GalleryDetails = {
  gallery: "alex-sam",
  folder: "/p/alex-sam",
  here: true,
  stamp: "s1",
  title: "Alex and Sam",
};

beforeEach(() => {
  tool = {
    albums: [
      ROW("alex-sam", { title: "Alex and Sam" }),
      ROW("new-one", { empty: true, count: 0, folders: 0 }),
    ],
    problems: [],
    details: DETAILS,
    links: LINKS,
    write: "ok",
    picked: ["/p/jo"],
    fail: new Set(),
    calls: [],
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "").split("?")[0] as string;
    const at = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : undefined;
    tool.calls.push({ at, url, ...(body ? { body } : {}) });
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /albums":
        return Response.json({ albums: tool.albums, problems: tool.problems });
      case "GET /clients/details":
        return Response.json(tool.details);
      case "GET /clients/layout":
        return Response.json({
          gallery: "alex-sam",
          folder: "/p/alex-sam",
          here: true,
          stamp: "s1",
          page: {
            ...GALLERY_PAGE,
            rows: [{ id: "top", kind: "top", text: "behind", covers: [] }],
          },
        });
      case "PUT /clients/details":
        if (tool.write === "clash" || body?.["stamp"] !== tool.details.stamp)
          return Response.json(tool.details, { status: 409 });
        if (tool.write === "text")
          return new Response("no", { status: 502, statusText: "Bad Gateway" });
        if (tool.write === "refuse")
          return Response.json({ error: "date: Invalid date" }, { status: 400 });
        tool.details = {
          ...tool.details,
          stamp: `${tool.details.stamp}+`,
          ...(body?.["set"] as object),
        };
        return Response.json(tool.details);
      case "POST /clients/preview":
        return Response.json({ url: "/studio/clients/#p.q" });
      case "GET /links":
        return Response.json(tool.links);
      case "POST /links/new":
        return Response.json({
          id: "c-new",
          dev: body?.["note"] === undefined,
          link: {
            download: body?.["download"],
            shareOne: body?.["shareOne"],
            shareSets: body?.["shareSets"],
          },
        });
      case "POST /links/revoke":
        return Response.json({ id: "c-revoke", dev: body?.["id"] !== "L3" });
      case "POST /albums/delete":
        return Response.json({
          id: "c-delete",
          // The first look is at the dev bucket, the next at the live one.
          dev: tool.calls.filter((call) => call.at === at).length === 1,
          deleted: { hosted: 28, links: ["L1"], folders: ["/p/alex-sam"], own: [], files: [] },
        });
      case "POST /albums/new":
        return Response.json({
          id: "c-make",
          dev: false,
          made: {
            path: "studio/clients/jo-lee",
            folders: ["/p/jo"],
            kind: "gallery",
            draft: false,
            ...(body?.["name"] ? { titled: "/p/jo/gallery.yaml", found: 40 } : { found: 1 }),
          },
        });
      case "POST /pick-folders":
        return Response.json({ paths: tool.picked });
      case "GET /albums/media":
        return Response.json({
          album: "studio/clients/alex-sam",
          ticked: { stamp: "list" },
          pictures: [
            {
              id: "studio/clients/alex-sam#3",
              where: "cloud",
              facts: { who: [], what: [], scene: [], keywords: [], alt: "Rings" },
              cloud: {
                ref: { album: "studio/clients/alex-sam", entry: "3" },
                name: "p3.jpg",
                kind: "image",
              },
            },
          ],
          absent: [],
          offline: [],
          problems: [],
          unsure: [],
          duplicates: [],
        });
      case "POST /album-sync/preview":
        return Response.json({
          id: "c-send",
          sync: {
            send: [{}],
            update: [],
            remove: [],
            parts: [
              {
                kind: "gallery",
                path: "studio/clients/alex-sam",
                ticked: { ticked: 1, of: 3 },
                counts: {},
                kept: [],
              },
            ],
            writeBack: [],
            offline: [],
          },
        });
      default:
        if (path.startsWith("/previews/"))
          return Response.json({ done: { url: "https://markurtz.com/studio/clients/#n.m" } });
        return Response.json({});
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

const PAGE = { address: "/studio/clients/", folder: "studio/clients", stamp: "p1" } as PageView;

const draw = (inner?: EditorProps["inner"]) => {
  const row: Row = { id: "galleries", kind: "galleries", text: "" };
  render(
    createElement(Galleries, {
      page: PAGE,
      row,
      save: () => undefined,
      typing: undefined,
      onTyping: () => undefined,
      ...(inner && { inner }),
    }),
  );
};

/** What the tool heard at a route, last first. */
const heard = (at: string) => tool.calls.filter((c) => c.at === at).toReversed();

/** The panel's foot as a gallery changes it: its Publish, when something stands in for it. */
const Foot = () => {
  const as = usePublishAs();
  return as
    ? createElement("button", { type: "button", onClick: as.go }, `Foot: ${as.label}`)
    : null;
};

/** Opens a gallery from the list. */
const openGallery = async (name = "Alex and Sam") => {
  fireEvent.click(await freed(await screen.findByRole("button", { name: new RegExp(`^${name}`) })));
  return screen.findByRole("region", { name: `Client gallery ${name}` });
};

/** Where the site is taken: jsdom goes nowhere itself. */
const leaving = () => {
  const assign = vi.fn<(url: string) => void>();
  vi.stubGlobal("location", { ...globalThis.location, pathname: location.pathname, assign });
  return assign;
};

/** Draws the menu's Client galleries on a page; gives the panel's step it may take. */
const door = (address: string) => {
  const go = vi.fn<(screen: unknown) => void>();
  render(createElement(GalleriesDoor, { address, page: undefined, go, changed: 0 }));
  return go;
};

describe("the menu's Client galleries", { tags: ["smoke"] }, () => {
  test("on the client page, steps to the galleries' list", () => {
    const show = leaving();
    const go = door("/studio/clients/");
    expect(go).toHaveBeenCalledWith({ name: "row", row: "galleries" });
    expect(show).not.toHaveBeenCalled();
  });

  test("from any other page, goes to the client page with the panel kept on the list", () => {
    const show = leaving();
    const go = door("/about/");
    expect(screen.getByRole("status").textContent).toBe("Opening the client galleries…");
    expect(show).toHaveBeenCalledWith("/studio/clients/");
    expect(go).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "null")).toEqual({
      address: "/studio/clients/",
      screen: { name: "row", row: "galleries" },
    });
    sessionStorage.removeItem("manage:place");
  });
});

describe("the list", { tags: ["smoke"] }, () => {
  test("every gallery with its year and photos, a problem reading, and none", async () => {
    tool.problems = ["studio/clients/x: its gallery.json can't be read"];
    tool.albums = [...tool.albums, { ...ROW("pub"), kind: "album" } as AlbumRow];
    draw();
    expect(screen.getByText("Reading…")).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Client galleries" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Alex and Sam2026 · 4 photos", "new-one2026 · Nothing sent yet"]);
    expect(screen.getByText("studio/clients/x: its gallery.json can't be read")).toBeTruthy();
    cleanup();
    tool.albums = [];
    tool.problems = [];
    draw();
    expect(await screen.findByText(/No client galleries yet/)).toBeTruthy();
  });

  test("a list that can't be read says why", async () => {
    tool.fail.add("GET /albums");
    draw();
    expect(
      await screen.findByText("The client galleries can't be read: GET /albums refused"),
    ).toBeTruthy();
  });
});

describe("one gallery", { tags: ["smoke"] }, () => {
  test("Show on the site takes the site to its preview link and keeps it as the one shown", async () => {
    const show = leaving();
    draw();
    await openGallery();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Show on the site" })));
    await waitFor(() => expect(show).toHaveBeenCalledWith("/studio/clients/#p.q"));
    expect(heard("POST /clients/preview")[0]?.body).toEqual({ gallery: "alex-sam" });
    expect(sessionStorage.getItem(SHOWN_KEY)).toBe("alex-sam");
    tool.fail.add("POST /clients/preview");
    fireEvent.click(await freed(screen.getByRole("button", { name: "Show on the site" })));
    expect(await screen.findByText("POST /clients/preview refused")).toBeTruthy();
  });

  test("a live link shows the site as its client sees it", async () => {
    const show = leaving();
    draw();
    await openGallery();
    await screen.findByRole("list", { name: "Links" });
    fireEvent.click(
      await freed(screen.getByRole("button", { name: "Show as the link “L3” sees it" })),
    );
    await waitFor(() => expect(show).toHaveBeenCalledWith("/studio/clients/#p.q"));
    expect(heard("POST /clients/preview")[0]?.body).toEqual({
      gallery: "alex-sam",
      as: { download: false, shareOne: true, shareSets: false },
    });
    // A revoked link has nothing to show.
    expect(screen.queryByRole("button", { name: /as the link “L2”/ })).toBeNull();
  });

  test("goes by its own title once gallery.yaml gives one, else by its short name", async () => {
    tool.albums = [ROW("alex-sam")];
    tool.details = { ...DETAILS, title: "Alex and Sam at the lake" };
    draw();
    await openGallery("alex-sam");
    expect(await screen.findByRole("heading", { name: "Alex and Sam at the lake" })).toBeTruthy();
    fireEvent.click(await freed(() => screen.getByRole("button", { name: "Photos" })));
    expect(
      await screen.findByRole("region", { name: "Photos of Alex and Sam at the lake" }),
    ).toBeTruthy();
    cleanup();
    const { title: _, ...untitled } = DETAILS;
    tool.details = untitled;
    draw();
    fireEvent.click(await freed(await screen.findByRole("button", { name: /^alex-sam/ })));
    expect(await screen.findByRole("heading", { name: "alex-sam" })).toBeTruthy();
  });

  test("the gallery the site shows opens first on the client page; Back forgets it", async () => {
    history.replaceState(null, "", "/studio/clients/");
    sessionStorage.setItem(SHOWN_KEY, "alex-sam");
    draw();
    expect(await screen.findByRole("region", { name: "Client gallery Alex and Sam" })).toBeTruthy();
    // Pressed in the turn it is drawn: the gallery is drawn again once its details are read.
    fireEvent.click(screen.getByRole("button", { name: "Back to galleries" }));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    expect(sessionStorage.getItem(SHOWN_KEY)).toBeNull();
    cleanup();
    draw();
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    // On any other page, the one shown last is not opened.
    cleanup();
    history.replaceState(null, "", "/studio/");
    sessionStorage.setItem(SHOWN_KEY, "alex-sam");
    draw();
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
  });

  test("a gallery that has gone says so", async () => {
    history.replaceState(null, "", "/studio/clients/");
    sessionStorage.setItem(SHOWN_KEY, "gone");
    draw();
    expect(await screen.findByText("That gallery isn't here any more.")).toBeTruthy();
    // It isn't opened again on the next visit, and there is a way back to the list.
    expect(sessionStorage.getItem(SHOWN_KEY)).toBeNull();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to galleries" })));
    expect(await screen.findByRole("button", { name: "New gallery" })).toBeTruthy();
  });

  test("one with nothing sent can't be shown or linked yet", async () => {
    draw();
    await openGallery("new-one");
    expect(
      (screen.getByRole("button", { name: "Show on the site" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByRole("button", { name: "Show on the site" }).title).toMatch(
      /as its first Send would/,
    );
    expect(screen.queryByRole("heading", { name: "Links" })).toBeNull();
    expect(screen.getByText("Nothing sent yet · No folder attached")).toBeTruthy();
  });

  test("one not sent yet with a folder shows on the site as its first Send would send it", async () => {
    tool.albums = tool.albums.map((r) => (r.id.endsWith("/new-one") ? { ...r, folders: 1 } : r));
    draw();
    await openGallery("new-one");
    const show = screen.getByRole("button", { name: "Show on the site" }) as HTMLButtonElement;
    expect(show.disabled).toBe(false);
    fireEvent.click(await freed(show));
    await waitFor(() => expect(heard("POST /clients/preview")).toHaveLength(1));
    expect(heard("POST /clients/preview")[0]?.body).toEqual({ gallery: "new-one" });
  });
});

describe("its details", { tags: ["smoke"] }, () => {
  test("each written into gallery.yaml as it is left, over the version read", async () => {
    draw();
    await openGallery();
    const title = await screen.findByLabelText("Title");
    expect((title as HTMLInputElement).value).toBe("Alex and Sam");
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "Lakeside" } });
    fireEvent.blur(screen.getByLabelText("Place"));
    expect(await screen.findByText(/Written to gallery.yaml/)).toBeTruthy();
    expect(heard("PUT /clients/details")[0]?.body).toEqual({
      path: "studio/clients/alex-sam",
      stamp: "s1",
      set: { place: "Lakeside" },
    });
    // Left unchanged: nothing written.
    fireEvent.blur(screen.getByLabelText("Title"));
    expect(heard("PUT /clients/details")).toHaveLength(1);
    tool.write = "clash";
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-06-14" } });
    fireEvent.blur(screen.getByLabelText("Date"));
    expect(await screen.findByText(/changed outside the Site manager/)).toBeTruthy();
    tool.write = "refuse";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "X" } });
    fireEvent.blur(screen.getByLabelText("Title"));
    expect(await screen.findByText("date: Invalid date")).toBeTruthy();
    tool.write = "text";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Y" } });
    fireEvent.blur(screen.getByLabelText("Title"));
    expect(await screen.findByText("Bad Gateway")).toBeTruthy();
  });

  test("two written at once both land, in turn; what they say leaves the focus where it is", async () => {
    draw();
    await openGallery();
    await screen.findByLabelText("Title");
    // Typed and left by moving on, as Tab does.
    const place = screen.getByLabelText("Place");
    place.focus();
    fireEvent.change(place, { target: { value: "Lakeside" } });
    const date = screen.getByLabelText("Date");
    date.focus();
    fireEvent.change(date, { target: { value: "2026-06-14" } });
    const title = screen.getByLabelText("Title");
    title.focus();
    await waitFor(() => expect(heard("PUT /clients/details")).toHaveLength(2));
    expect(await screen.findByText(/Written to gallery.yaml/)).toBeTruthy();
    // Newest first: the second went over the version the first left.
    expect(heard("PUT /clients/details").map((h) => (h.body as { stamp: string }).stamp)).toEqual([
      "s1+",
      "s1",
    ]);
    await waitFor(() =>
      expect(tool.details).toMatchObject({ place: "Lakeside", date: "2026-06-14" }),
    );
    expect(document.activeElement).toBe(title);
    // The page shows the same file: it is read again after each detail is written.
    await waitFor(() => expect(heard("GET /clients/layout").length).toBeGreaterThan(1));
  });

  test("a write the tool never answers is said, and the next one still goes", async () => {
    draw();
    await openGallery();
    const place = await screen.findByLabelText("Place");
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : answer(url, init),
    );
    fireEvent.change(place, { target: { value: "Lakeside" } });
    fireEvent.blur(place);
    expect((await screen.findByText("Failed to fetch")).closest("[role='alert']")).toBeTruthy();
    vi.stubGlobal("fetch", answer);
    fireEvent.change(place, { target: { value: "Lakeside park" } });
    fireEvent.blur(place);
    expect(await screen.findByText(/Written to gallery.yaml/)).toBeTruthy();
    expect(tool.details).toMatchObject({ place: "Lakeside park" });
  });

  test("no folder, a folder unplugged, or a file that doesn't read: nothing to type in", async () => {
    tool.details = { gallery: "alex-sam", here: false, stamp: "none" };
    draw();
    await openGallery();
    expect(await screen.findByText(/Attach its folder/)).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).disabled).toBe(true);
    cleanup();
    tool.details = { ...DETAILS, here: false };
    draw();
    await openGallery();
    expect(await screen.findByText("/p/alex-sam isn't plugged in.")).toBeTruthy();
    cleanup();
    tool.details = { ...DETAILS, problem: "bad YAML" };
    draw();
    await openGallery();
    expect(await screen.findByText("gallery.yaml can't be read: bad YAML")).toBeTruthy();
    cleanup();
    tool.fail.add("GET /clients/details");
    draw();
    await openGallery();
    expect(await screen.findByText("GET /clients/details refused")).toBeTruthy();
  });
});

describe("its page", { tags: ["smoke"] }, () => {
  test("is the gallery's screen: Top, its Links, then Body; a row opens and goes back", async () => {
    draw();
    await openGallery();
    const top = await screen.findByRole("button", { name: /^Layout and cover/ });
    fireEvent.click(await freed(top));
    fireEvent.click(
      await freed(await screen.findByRole("button", { name: "Back to Alex and Sam" })),
    );
    expect(await screen.findByRole("list", { name: "Links" })).toBeTruthy();
    cleanup();
    tool.fail.add("GET /clients/layout");
    draw();
    await openGallery();
    expect((await screen.findByRole("alert")).textContent).toContain("refused");
    // Its details and Links still show.
    expect(await screen.findByRole("list", { name: "Links" })).toBeTruthy();
  });
});

describe("in the panel", { tags: ["smoke"] }, () => {
  test("the panel's Back steps from a row of its page to the gallery, then to the list", async () => {
    const backs: (InnerBack | undefined)[] = [];
    draw((b) => backs.push(b));
    await openGallery();
    expect(screen.queryByRole("button", { name: "Back to galleries" })).toBeNull();
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Client galleries"));
    fireEvent.click(await freed(await screen.findByRole("button", { name: /^Layout and cover/ })));
    expect(screen.queryByRole("button", { name: "Back to Alex and Sam" })).toBeNull();
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Alex and Sam"));
    act(() => backs.at(-1)?.back());
    expect(await screen.findByRole("list", { name: "Links" })).toBeTruthy();
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Client galleries"));
    act(() => backs.at(-1)?.back());
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    expect(backs.at(-1)).toBeUndefined();
    cleanup();
    expect(backs.at(-1)).toBeUndefined();
  });

  test("its photos: the panel's Back goes to the gallery, or to the photos from a picture", async () => {
    const backs: (InnerBack | undefined)[] = [];
    draw((b) => backs.push(b));
    await openGallery();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Photos" })));
    await screen.findByRole("toolbar", { name: "View" });
    // One Back at a time: the panel's.
    expect(screen.queryByRole("button", { name: "Back to Alex and Sam" })).toBeNull();
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Alex and Sam"));
    fireEvent.click(await freed(screen.getByRole("button", { name: "Open p3.jpg" })));
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Pictures"));
    act(() => backs.at(-1)?.back());
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Alex and Sam"));
    act(() => backs.at(-1)?.back());
    expect(await screen.findByRole("region", { name: "Client gallery Alex and Sam" })).toBeTruthy();
    await waitFor(() => expect(backs.at(-1)?.to).toBe("Client galleries"));
  });
});

describe("its links", { tags: ["smoke"] }, () => {
  test("each with its state; a live one copies, and revokes once looked at", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    draw();
    await openGallery();
    const list = await screen.findByRole("list", { name: "Links" });
    const [live, revoked, unnamed] = within(list).getAllByRole("listitem");
    // A link with no note is named by its id.
    fireEvent.click(
      await freed(
        within(unnamed as HTMLElement).getByRole("button", { name: "Revoke the link “L3”" }),
      ),
    );
    // Named by its id; looked at on the live bucket, so no word about dev.
    const asked = await screen.findByRole("group", { name: /Revoke the link “L3”\?/ });
    expect(asked.textContent).not.toContain("On the preview");
    // The question takes the focus on its safe answer; Keep it goes back to the links.
    expect(document.activeElement).toBe(within(asked).getByRole("button", { name: "Keep it" }));
    fireEvent.click(await freed(within(asked).getByRole("button", { name: "Keep it" })));
    await waitFor(() => expect(document.activeElement?.className).toBe("cl-links"));
    expect(live?.textContent).toContain("For Alex");
    expect(live?.textContent).toContain(
      "made 2026-12-01 · ends 2026-12-15 · downloads · shares photos and collections · last opened 2026-12-03 · 1 share",
    );
    expect(revoked?.textContent).toContain("L2");
    expect(revoked?.textContent).toContain("Revoked");
    expect(within(revoked as HTMLElement).queryByRole("button")).toBeNull();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the link “For Alex”" })));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINKS[0]?.url));
    const first = await screen.findByText("Copied.");
    // Copied again, the same words are said anew, so they are read out again.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the link “For Alex”" })));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("Copied.")).not.toBe(first));
    writeText.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the link “For Alex”" })));
    expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
    // Opened by a plain http address on the network, the browser has no clipboard at all.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the link “For Alex”" })));
    await screen.findByText("Copied.");
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the link “For Alex”" })));
    expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
    fireEvent.click(
      await freed(screen.getByRole("button", { name: "Revoke the link “For Alex”" })),
    );
    const ask = await screen.findByRole("group", { name: /Revoke the link “For Alex”\?/ });
    // It looked at the dev bucket: it says so.
    expect(ask.textContent).toContain("(On the preview.)");
    // Escape is the safe answer.
    fireEvent.keyDown(await freed(within(ask).getByRole("button", { name: "Keep it" })), {
      key: "Escape",
    });
    expect(screen.queryByRole("group")).toBeNull();
    expect(heard("POST /previews/c-revoke/run")).toHaveLength(0);
    fireEvent.click(
      await freed(screen.getByRole("button", { name: "Revoke the link “For Alex”" })),
    );
    fireEvent.click(
      await freed(
        within(await screen.findByRole("group")).getByRole("button", { name: "Revoke it" }),
      ),
    );
    expect(await screen.findByText("Revoked.")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Revoked.");
    expect(heard("POST /links/revoke")[0]?.body).toEqual({
      path: "studio/clients/alex-sam",
      id: "L1",
    });
    expect(heard("POST /previews/c-revoke/run")[0]?.body).toEqual({});
  });

  test("a new link is looked at, then made, and its address copies", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    draw();
    await openGallery();
    await screen.findByRole("list", { name: "Links" });
    // Add a link opens its form; Cancel puts it away.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Add a link" })));
    fireEvent.click(await freed(screen.getByRole("button", { name: "Cancel" })));
    expect(screen.queryByRole("form", { name: "New link" })).toBeNull();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Add a link" })));
    // The form takes the focus on its first choice.
    expect(document.activeElement).toBe(
      screen.getByLabelText("Let the client download the originals"),
    );
    fireEvent.click(await freed(screen.getByLabelText("Let the client download the originals")));
    // Sharing is asked of every link, on at first: this one shares single photos only.
    expect(
      screen.getByLabelText<HTMLInputElement>("Let the client share single photos").checked,
    ).toBe(true);
    fireEvent.click(await freed(screen.getByLabelText("Let the client make collections to share")));
    fireEvent.change(screen.getByLabelText("Days it works"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: " For Sam " } });
    fireEvent.click(await freed(screen.getByRole("button", { name: "Look first" })));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "A link that lets the client download the originals and share single photos, for 30 days.",
    );
    expect(heard("POST /links/new")[0]?.body).toEqual({
      path: "studio/clients/alex-sam",
      download: true,
      shareOne: true,
      shareSets: false,
      days: 30,
      note: "For Sam",
    });
    fireEvent.click(await freed(within(ask).getByRole("button", { name: "Make the link" })));
    expect(await screen.findByText("Link made.")).toBeTruthy();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Copy the new link" })));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("https://markurtz.com/studio/clients/#n.m"),
    );
    // A link that only shows the photos, with no end; refused.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Add a link" })));
    fireEvent.click(await freed(screen.getByLabelText("Let the client share single photos")));
    fireEvent.click(await freed(screen.getByLabelText("Let the client make collections to share")));
    fireEvent.click(await freed(screen.getByRole("button", { name: "Look first" })));
    // Looked at on the dev bucket: it says so.
    expect((await screen.findByRole("group")).textContent).toContain(
      "A link that shows the photos only, with no end. (On the preview.)",
    );
    fireEvent.click(await freed(screen.getByRole("button", { name: "Keep it" })));
    tool.fail.add("POST /links/new");
    fireEvent.click(await freed(screen.getByRole("button", { name: "Look first" })));
    expect(await screen.findByText("POST /links/new refused")).toBeTruthy();
  });

  test("links that don't read say why; none says so", async () => {
    tool.links = [];
    draw();
    await openGallery();
    expect(await screen.findByText("No links yet.")).toBeTruthy();
    // Sent, with no link yet: Add a link is the way on, and opens the form.
    expect(screen.getAllByRole("button", { name: "Add a link" })).toHaveLength(1);
    fireEvent.click(await freed(screen.getByRole("button", { name: "Add a link" })));
    expect(screen.getByRole("form", { name: "New link" })).toBeTruthy();
    cleanup();
    tool.fail.add("GET /links");
    draw();
    await openGallery();
    expect(await screen.findByText("GET /links refused")).toBeTruthy();
  });

  test("a line says when it was made, and what it allows", async () => {
    const [, revoked, live] = LINKS as [LinkRow, LinkRow, LinkRow];
    tool.links = [
      revoked,
      live,
      { ...live, id: "L4", ends: "2026-11-09", state: "expired" },
      { ...live, id: "L5", shareOne: false, shareSets: true },
      { ...live, id: "L6", shareOne: false },
    ];
    draw();
    await openGallery();
    const rows = within(await screen.findByRole("list", { name: "Links" })).getAllByRole(
      "listitem",
    );
    const lines = rows.map((row) => row.querySelector(".k-link-line")?.lastChild?.textContent);
    expect(lines.slice(0, 3)).toEqual([
      "made 2026-11-01 · view only · shares photos and collections",
      "made 2026-11-02 · no end · view only · shares single photos · never opened",
      "made 2026-11-02 · ended 2026-11-09 · view only · shares single photos",
    ]);
    expect(lines[3]).toContain("shares collections");
    expect(lines[4]).toContain("no sharing");
  });
});

describe("Delete", { tags: ["smoke"] }, () => {
  test("says what goes, and runs only with the gallery's address typed out", async () => {
    draw();
    await openGallery();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Delete gallery" })));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "Deletes its 28 files from the client site at once and revokes its link. Its folders and their photos stay on this machine. This can't be undone. (On the preview.)",
    );
    const yes = within(ask).getByRole("button", { name: "Delete" }) as HTMLButtonElement;
    expect(yes.disabled).toBe(true);
    // The question takes the focus where the address is typed.
    expect(document.activeElement).toBe(within(ask).getByLabelText(/Type studio/));
    fireEvent.change(within(ask).getByLabelText("Type studio/clients/alex-sam to delete it"), {
      target: { value: "studio/clients/alex-sa" },
    });
    expect(yes.disabled).toBe(true);
    fireEvent.click(await freed(within(ask).getByRole("button", { name: "Keep it" })));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete gallery" })),
    );
    fireEvent.click(await freed(screen.getByRole("button", { name: "Delete gallery" })));
    const again = await screen.findByRole("group");
    expect(again.textContent).not.toContain("On the preview");
    fireEvent.change(within(again).getByLabelText(/Type studio/), {
      target: { value: "studio/clients/alex-sam" },
    });
    tool.albums = tool.albums.slice(1);
    fireEvent.click(await freed(within(again).getByRole("button", { name: "Delete" })));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    // What went is said, and the focus is there.
    expect(document.activeElement?.textContent).toBe(
      "Alex and Sam is deleted: its photos stay in their folder.",
    );
    expect(heard("POST /previews/c-delete/run")[0]?.body).toEqual({
      typed: "studio/clients/alex-sam",
    });
  });
});

describe("its photos", { tags: ["smoke"] }, () => {
  test("open with Back to the gallery, and Stage is Send, straight to the client", async () => {
    draw();
    await openGallery();
    expect(document.activeElement?.textContent).toBe("Alex and Sam");
    fireEvent.click(await freed(screen.getByRole("button", { name: "Photos" })));
    expect(await screen.findByRole("region", { name: "Photos of Alex and Sam" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Back to Alex and Sam");
    await screen.findByRole("toolbar", { name: "View" });
    // A gallery's cover is in its gallery.yaml: a photo has no Set as cover.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Open p3.jpg" })));
    expect(await screen.findByRole("region", { name: "p3.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set as cover" })).toBeNull();
    // One way back at a time: to the photos, not past them to the gallery.
    expect(screen.queryByRole("button", { name: "Back to Alex and Sam" })).toBeNull();
    // Only the gallery has it: no words are asked for.
    expect(screen.queryByLabelText("Words for p3.jpg")).toBeNull();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to Pictures" })));
    fireEvent.click(await freed(await screen.findByRole("button", { name: /^Send: / })));
    expect(await screen.findByText("1 to add.")).toBeTruthy();
    // Only the photos ticked for it go, and it says how many stay off.
    expect(screen.getByText("1 of its 3 photos is ticked to go.")).toBeTruthy();
    expect(screen.getByText(/The photos go to the gallery now/)).toBeTruthy();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Send now" })));
    expect(await screen.findByText("Sent. The client sees it on their link now.")).toBeTruthy();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to Alex and Sam" })));
    expect(await screen.findByRole("region", { name: "Client gallery Alex and Sam" })).toBeTruthy();
  });

  test("the foot's Publish is the gallery's Send while it is open, and opens it", async () => {
    draw();
    render(createElement(Foot));
    expect(screen.queryByRole("button", { name: "Foot: Send" })).toBeNull();
    await openGallery();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Foot: Send" })));
    expect(await screen.findByRole("region", { name: "Photos of Alex and Sam" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Send" })).toBeTruthy();
    // Back on the list, no gallery is open: Publish is the site's again.
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to Alex and Sam" })));
    // Once its page is read, so the Back pressed is the one drawn to stay.
    await screen.findByRole("button", { name: "Add to the page" });
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to galleries" })));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Foot: Send" })).toBeNull());
  });
});

describe("New gallery", { tags: ["smoke"] }, () => {
  test("a title and a folder, looked at, then made; it opens", async () => {
    draw();
    fireEvent.click(await freed(await screen.findByRole("button", { name: "New gallery" })));
    expect(document.activeElement?.textContent).toBe("New gallery");
    expect(document.activeElement?.tagName).toBe("H3");
    const look = screen.getByRole("button", { name: "Look first" }) as HTMLButtonElement;
    expect(look.disabled).toBe(true);
    const folder = screen.getByLabelText<HTMLInputElement>("Folder");
    expect(folder.value).toBe("");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Jo and Lee" } });
    fireEvent.change(screen.getByLabelText("Short name"), { target: { value: " jo-lee " } });
    fireEvent.click(await freed(screen.getByRole("button", { name: "Pick a folder" })));
    await waitFor(() => expect(folder.value).toBe("/p/jo"));
    fireEvent.click(await freed(look));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "Makes studio/clients/jo-lee from /p/jo, where it found 40 photos and films. Its title goes in /p/jo/gallery.yaml. No photo is ticked yet: tick the ones to send in Photos. Nothing reaches the client site until Send.",
    );
    expect(heard("POST /albums/new")[0]?.body).toEqual({
      kind: "gallery",
      title: "Jo and Lee",
      name: "jo-lee",
      folders: [{ path: "/p/jo" }],
    });
    fireEvent.click(await freed(within(ask).getByRole("button", { name: "Keep it" })));
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H3"));
    fireEvent.click(await freed(screen.getByRole("button", { name: "Look first" })));
    tool.albums = [...tool.albums, ROW("jo-lee", { title: "Jo and Lee", empty: true })];
    tool.details = { gallery: "jo-lee", folder: "/p/jo", here: true, stamp: "none" };
    // What the screen says from Make it until the gallery shows.
    const said: string[] = [];
    const watch = new MutationObserver(() => said.push(document.body.textContent ?? ""));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(
      await freed(
        within(await screen.findByRole("group")).getByRole("button", { name: "Make it" }),
      ),
    );
    expect(await screen.findByRole("region", { name: "Client gallery Jo and Lee" })).toBeTruthy();
    watch.disconnect();
    // Made a moment ago, and the list is still being read: it is never said to be gone.
    expect(said.some((text) => text.includes("Reading…"))).toBe(true);
    expect(said.some((text) => text.includes("isn't here any more"))).toBe(false);
    // Its page is asked for by its own name only, never with no gallery named.
    const layouts = (): string[] =>
      tool.calls.filter((c) => c.at === "GET /clients/layout").map((c) => c.url);
    await waitFor(() => expect(layouts().length).toBeGreaterThan(0));
    for (const url of layouts()) expect(url).toContain("jo-lee");
  });

  test("a picker that picks nothing, a refusal, and Back", async () => {
    draw();
    fireEvent.click(await freed(await screen.findByRole("button", { name: "New gallery" })));
    tool.picked = [];
    fireEvent.click(await freed(screen.getByRole("button", { name: "Pick a folder" })));
    await waitFor(() => expect(heard("POST /pick-folders")).toHaveLength(1));
    expect(screen.getByLabelText<HTMLInputElement>("Folder").value).toBe("");
    // With no short name, the tool makes one from the title.
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Jo and Lee" } });
    tool.picked = ["/p/jo"];
    fireEvent.click(await freed(screen.getByRole("button", { name: "Pick a folder" })));
    fireEvent.click(await freed(await screen.findByRole("button", { name: "Look first" })));
    await waitFor(() => expect(heard("POST /albums/new")).toHaveLength(1));
    expect(heard("POST /albums/new")[0]?.body).not.toHaveProperty("name");
    fireEvent.click(
      await freed(
        within(await screen.findByRole("group")).getByRole("button", { name: "Keep it" }),
      ),
    );
    tool.fail.add("POST /pick-folders");
    fireEvent.click(await freed(screen.getByRole("button", { name: "Pick a folder" })));
    expect(await screen.findByText("POST /pick-folders refused")).toBeTruthy();
    // A refusal takes the focus, so it is heard.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("alert")));
    tool.fail.clear();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Back to galleries" })));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
  });

  test("where the picker can't open, a pasted path makes it, and the panel has the one Back", async () => {
    const inner = vi.fn<NonNullable<EditorProps["inner"]>>();
    draw(inner);
    fireEvent.click(await freed(await screen.findByRole("button", { name: "New gallery" })));
    // The panel's Back steps back to the galleries; the screen draws none of its own.
    await waitFor(() =>
      expect(inner).toHaveBeenLastCalledWith(expect.objectContaining({ to: "Client galleries" })),
    );
    expect(screen.queryByRole("button", { name: "Back to galleries" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Jo and Lee" } });
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: " /p/jo " } });
    fireEvent.click(await freed(screen.getByRole("button", { name: "Look first" })));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain("where it found 1 photo or film.");
    expect(heard("POST /albums/new")[0]?.body).toMatchObject({ folders: [{ path: "/p/jo" }] });
    const last = inner.mock.lastCall?.[0];
    act(() => last?.back());
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
  });
});
