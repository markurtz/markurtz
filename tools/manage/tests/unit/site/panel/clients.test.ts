// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Clients page's Client galleries row over a stand-in tool: the list, one gallery (show it on
// the site, its details, its links, Delete), its photos with Send, and a new gallery. Every step
// that changes the client bucket or a link is looked at first and runs as shown.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AlbumRow } from "../../../../src/app/albums/types.ts";
import type { LinkRow } from "../../../../src/catalog/links.ts";
import type { GalleryDetails } from "../../../../src/site/clients/routes.ts";
import type { PageView, Row } from "../../../../src/site/panel/api.ts";
import {
  Galleries,
  linkLine,
  SHOWN_KEY,
  shownGallery,
  site,
} from "../../../../src/site/panel/clients.tsx";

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
    made: "2026-12-01",
    state: "live",
    note: "For Alex",
    url: "https://markurtz.com/studio/clients/#a.b",
    shares: [{ id: "s", download: false, photos: 2, made: "2026-12-02" }],
  },
  {
    gallery: "alex-sam",
    id: "L2",
    download: false,
    made: "2026-11-01",
    state: "revoked",
    shares: [],
  },
  {
    gallery: "alex-sam",
    id: "L3",
    download: false,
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
  write: "ok" | "clash" | "refuse";
  picked: string[];
  /** Layout edits waiting from before the panel laid galleries out. */
  draft?: { base: string; edits: { title: string; op: string }[] };
  fail: Set<string>;
  calls: { at: string; body?: unknown }[];
}
let tool: Tool;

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
    tool.calls.push({ at, ...(body ? { body } : {}) });
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /albums":
        return Response.json({ albums: tool.albums, problems: tool.problems });
      case "GET /clients/details":
        return Response.json(tool.details);
      case "GET /page":
        return Response.json({ page: {}, ...(tool.draft ? { draft: tool.draft } : {}) });
      case "PUT /page/draft":
        delete tool.draft;
        return Response.json({ page: {} });
      case "PUT /clients/details":
        if (tool.write === "clash") return Response.json(tool.details, { status: 409 });
        if (tool.write === "refuse")
          return Response.json({ error: "date: Invalid date" }, { status: 400 });
        tool.details = { ...tool.details, stamp: "s2", ...(body?.["set"] as object) };
        return Response.json(tool.details);
      case "POST /clients/preview":
        return Response.json({ url: "/studio/clients/#p.q" });
      case "GET /links":
        return Response.json(tool.links);
      case "POST /links/new":
        return Response.json({
          id: "c-new",
          dev: body?.["note"] === undefined,
          link: { download: body?.["download"] },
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
          },
        });
      case "POST /pick-folders":
        return Response.json({ paths: tool.picked });
      case "GET /albums/media":
        return Response.json({
          album: "studio/clients/alex-sam",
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
          sync: { send: [{}], update: [], remove: [], parts: [], writeBack: [], offline: [] },
        });
      default:
        if (path.startsWith("/cloud/"))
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

const draw = () => {
  const row: Row = { id: "galleries", kind: "galleries", text: "" };
  render(
    createElement(Galleries, {
      page: PAGE,
      row,
      save: () => undefined,
      typing: undefined,
      onTyping: () => undefined,
    }),
  );
};

/** What the tool heard at a route, last first. */
const heard = (at: string) => tool.calls.filter((c) => c.at === at).toReversed();

/** Opens a gallery from the list. */
const openGallery = async (name = "Alex and Sam") => {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
  return screen.findByRole("region", { name: `Client gallery ${name}` });
};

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
    const show = vi.spyOn(site, "show").mockImplementation(() => undefined);
    draw();
    await openGallery();
    fireEvent.click(screen.getByRole("button", { name: "Show on the site" }));
    await waitFor(() => expect(show).toHaveBeenCalledWith("/studio/clients/#p.q"));
    expect(heard("POST /clients/preview")[0]?.body).toEqual({ gallery: "alex-sam" });
    expect(sessionStorage.getItem(SHOWN_KEY)).toBe("alex-sam");
    tool.fail.add("POST /clients/preview");
    fireEvent.click(screen.getByRole("button", { name: "Show on the site" }));
    expect(await screen.findByText("POST /clients/preview refused")).toBeTruthy();
  });

  test("goes by its own title once gallery.yaml gives one, else by its short name", async () => {
    tool.albums = [ROW("alex-sam")];
    tool.details = { ...DETAILS, title: "Alex and Sam at the lake" };
    draw();
    await openGallery("alex-sam");
    expect(screen.getByRole("heading", { name: "Alex and Sam at the lake" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(
      await screen.findByRole("region", { name: "Photos of Alex and Sam at the lake" }),
    ).toBeTruthy();
    cleanup();
    const { title: _, ...untitled } = DETAILS;
    tool.details = untitled;
    draw();
    fireEvent.click(await screen.findByRole("button", { name: /^alex-sam/ }));
    expect(await screen.findByRole("heading", { name: "alex-sam" })).toBeTruthy();
  });

  test("the gallery the site shows opens first on the client page; Back forgets it", async () => {
    history.replaceState(null, "", "/studio/clients/");
    sessionStorage.setItem(SHOWN_KEY, "alex-sam");
    expect(shownGallery()).toBe("alex-sam");
    draw();
    expect(await screen.findByRole("region", { name: "Client gallery Alex and Sam" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to galleries" }));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    expect(sessionStorage.getItem(SHOWN_KEY)).toBeNull();
    expect(shownGallery()).toBeUndefined();
    history.replaceState(null, "", "/studio/");
    sessionStorage.setItem(SHOWN_KEY, "alex-sam");
    expect(shownGallery()).toBeUndefined();
  });

  test("a gallery that has gone says so", async () => {
    history.replaceState(null, "", "/studio/clients/");
    sessionStorage.setItem(SHOWN_KEY, "gone");
    draw();
    expect(await screen.findByText("That gallery isn't here any more.")).toBeTruthy();
  });

  test("one with nothing sent can't be shown or linked yet", async () => {
    draw();
    await openGallery("new-one");
    expect(
      (screen.getByRole("button", { name: "Show on the site" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(/Send its photos first/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Links" })).toBeNull();
    expect(screen.getByText("Nothing sent yet · No folder attached")).toBeTruthy();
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

describe("layout edits waiting", { tags: ["smoke"] }, () => {
  test("are listed for the next Send, and discarded only on confirm", async () => {
    tool.draft = {
      base: "b",
      edits: [
        { title: "Add a section", op: "add-section" },
        { title: "Add a section", op: "add-section" },
      ],
    };
    draw();
    const gallery = await openGallery();
    const part = await within(gallery).findByRole("region", { name: "Layout edits waiting" });
    expect(part.textContent).toContain("2 edits to this gallery's layout, made earlier, wait here");
    expect(within(part).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(within(part).getByRole("button", { name: "Discard them" }));
    expect(part.textContent).toContain("Discard these 2 edits?");
    fireEvent.click(within(part).getByRole("button", { name: "Keep it" }));
    expect(heard("PUT /page/draft")).toHaveLength(0);
    tool.fail.add("PUT /page/draft");
    fireEvent.click(within(part).getByRole("button", { name: "Discard them" }));
    fireEvent.click(
      within(part).getAllByRole("button", { name: "Discard them" }).at(-1) as HTMLElement,
    );
    expect((await within(part).findByRole("alert")).textContent).toContain("refused");
    tool.fail.clear();
    fireEvent.click(
      within(part).getAllByRole("button", { name: "Discard them" }).at(-1) as HTMLElement,
    );
    await waitFor(() =>
      expect(within(gallery).queryByRole("region", { name: "Layout edits waiting" })).toBeNull(),
    );
    expect(heard("PUT /page/draft")[0]?.body).toEqual({
      album: "studio/clients/alex-sam",
      draft: null,
    });
  });

  test("one edit is said as one", async () => {
    tool.draft = { base: "b", edits: [{ title: "Intro", op: "intro" }] };
    draw();
    const gallery = await openGallery();
    const part = await within(gallery).findByRole("region", { name: "Layout edits waiting" });
    expect(part.textContent).toContain(
      "1 edit to this gallery's layout, made earlier, waits here. The next Send writes it",
    );
    fireEvent.click(within(part).getByRole("button", { name: "Discard them" }));
    expect(part.textContent).toContain("Discard this edit?");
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
      within(unnamed as HTMLElement).getByRole("button", { name: "Revoke the link for L3" }),
    );
    // Named by its id; looked at on the live bucket, so no word about dev.
    const asked = await screen.findByRole("group", { name: /Revoke the link for L3\?/ });
    expect(asked.textContent).not.toContain("dev bucket");
    fireEvent.click(within(asked).getByRole("button", { name: "Keep it" }));
    expect(live?.textContent).toContain("For Alex");
    expect(live?.textContent).toContain("made 2026-12-01 · downloads · 1 share");
    expect(revoked?.textContent).toContain("L2");
    expect(revoked?.textContent).toContain("Revoked");
    expect(within(revoked as HTMLElement).queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy the link for For Alex" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINKS[0]?.url));
    expect(await screen.findByText("Copied.")).toBeTruthy();
    writeText.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(screen.getByRole("button", { name: "Copy the link for For Alex" }));
    expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revoke the link for For Alex" }));
    const ask = await screen.findByRole("group", { name: /Revoke the link for For Alex\?/ });
    // It looked at the dev bucket: it says so.
    expect(ask.textContent).toContain("(On the dev bucket.)");
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(heard("POST /cloud/c-revoke/run")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Revoke the link for For Alex" }));
    fireEvent.click(
      within(await screen.findByRole("group")).getByRole("button", { name: "Revoke" }),
    );
    expect(await screen.findByText("Revoked.")).toBeTruthy();
    expect(heard("POST /links/revoke")[0]?.body).toEqual({
      path: "studio/clients/alex-sam",
      id: "L1",
    });
    expect(heard("POST /cloud/c-revoke/run")[0]?.body).toEqual({});
  });

  test("a new link is looked at, then made, and its address copies", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    draw();
    await openGallery();
    await screen.findByRole("list", { name: "Links" });
    fireEvent.click(screen.getByLabelText("Let the client download the originals"));
    fireEvent.change(screen.getByLabelText("Days it works"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: " For Sam " } });
    fireEvent.click(screen.getByRole("button", { name: "Look first" }));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "A link that lets the client download the originals, for 30 days.",
    );
    expect(heard("POST /links/new")[0]?.body).toEqual({
      path: "studio/clients/alex-sam",
      download: true,
      days: 30,
      note: "For Sam",
    });
    fireEvent.click(within(ask).getByRole("button", { name: "Make the link" }));
    expect(await screen.findByText("Link made.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy the new link" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("https://markurtz.com/studio/clients/#n.m"),
    );
    // A link that only shows the photos, with no end; refused.
    fireEvent.click(screen.getByRole("button", { name: "Look first" }));
    // Looked at on the dev bucket: it says so.
    expect((await screen.findByRole("group")).textContent).toContain(
      "A link that shows the photos only, with no end. (On the dev bucket.)",
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    tool.fail.add("POST /links/new");
    fireEvent.click(screen.getByRole("button", { name: "Look first" }));
    expect(await screen.findByText("POST /links/new refused")).toBeTruthy();
  });

  test("links that don't read say why; none says so", async () => {
    tool.links = [];
    draw();
    await openGallery();
    expect(await screen.findByText("No links yet.")).toBeTruthy();
    cleanup();
    tool.fail.add("GET /links");
    draw();
    await openGallery();
    expect(await screen.findByText("GET /links refused")).toBeTruthy();
  });

  test("a line says when it was made, and what it allows", () => {
    expect(linkLine({ ...(LINKS[1] as LinkRow) })).toBe("made 2026-11-01 · view only");
  });
});

describe("Delete", { tags: ["smoke"] }, () => {
  test("says what goes, and runs only with the gallery's address typed out", async () => {
    draw();
    await openGallery();
    fireEvent.click(screen.getByRole("button", { name: "Delete gallery" }));
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "Deletes its 28 files from the client bucket at once and revokes its link. Its folders and their photos stay on this machine. This can't be undone. (On the dev bucket.)",
    );
    const yes = within(ask).getByRole("button", { name: "Delete" }) as HTMLButtonElement;
    expect(yes.disabled).toBe(true);
    fireEvent.change(within(ask).getByLabelText("Type studio/clients/alex-sam to delete it"), {
      target: { value: "studio/clients/alex-sa" },
    });
    expect(yes.disabled).toBe(true);
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete gallery" }));
    const again = await screen.findByRole("group");
    expect(again.textContent).not.toContain("dev bucket");
    fireEvent.change(within(again).getByLabelText(/Type studio/), {
      target: { value: "studio/clients/alex-sam" },
    });
    tool.albums = tool.albums.slice(1);
    fireEvent.click(within(again).getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
    expect(heard("POST /cloud/c-delete/run")[0]?.body).toEqual({
      typed: "studio/clients/alex-sam",
    });
  });
});

describe("its photos", { tags: ["smoke"] }, () => {
  test("open with Back to the gallery, and Stage is Send, straight to the client", async () => {
    draw();
    await openGallery();
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByRole("region", { name: "Photos of Alex and Sam" })).toBeTruthy();
    const filters = await screen.findByRole("group", { name: "Show" });
    expect(within(filters).getByRole("button", { name: "Waiting to send 0" })).toBeTruthy();
    // A gallery's cover is in its gallery.yaml: a photo has no Set as cover.
    fireEvent.click(screen.getByRole("button", { name: /^p3\.jpg/ }));
    expect(await screen.findByRole("region", { name: "Picture p3.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set as cover" })).toBeNull();
    // Only the gallery has it: tags, the town and the time, and no words.
    expect(screen.getByText(/^Only the client gallery has this photo/)).toBeTruthy();
    expect(screen.queryByLabelText("Alt text")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to pictures" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    expect(await screen.findByText("1 to add.")).toBeTruthy();
    expect(screen.getByText(/The photos go to the gallery now/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    expect(await screen.findByText("Sent. The client sees it on their link now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Alex and Sam" }));
    expect(await screen.findByRole("region", { name: "Client gallery Alex and Sam" })).toBeTruthy();
  });
});

describe("New gallery", { tags: ["smoke"] }, () => {
  test("a title and a folder, looked at, then made; it opens", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "New gallery" }));
    const look = screen.getByRole("button", { name: "Look first" }) as HTMLButtonElement;
    expect(look.disabled).toBe(true);
    expect(screen.getByText("No folder picked yet.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Jo and Lee" } });
    fireEvent.change(screen.getByLabelText("Short name"), { target: { value: " jo-lee " } });
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect(await screen.findByText("/p/jo")).toBeTruthy();
    fireEvent.click(look);
    const ask = await screen.findByRole("group");
    expect(ask.textContent).toContain(
      "Makes studio/clients/jo-lee from /p/jo. Nothing goes to the client bucket until its first Send.",
    );
    expect(heard("POST /albums/new")[0]?.body).toEqual({
      kind: "gallery",
      title: "Jo and Lee",
      name: "jo-lee",
      folders: [{ path: "/p/jo" }],
    });
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    fireEvent.click(screen.getByRole("button", { name: "Look first" }));
    tool.albums = [...tool.albums, ROW("jo-lee", { title: "Jo and Lee", empty: true })];
    tool.details = { gallery: "jo-lee", folder: "/p/jo", here: true, stamp: "none" };
    fireEvent.click(
      within(await screen.findByRole("group")).getByRole("button", { name: "Make it" }),
    );
    expect(await screen.findByRole("region", { name: "Client gallery Jo and Lee" })).toBeTruthy();
  });

  test("a picker that picks nothing, a refusal, and Back", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "New gallery" }));
    tool.picked = [];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    await waitFor(() => expect(heard("POST /pick-folders")).toHaveLength(1));
    expect(screen.getByText("No folder picked yet.")).toBeTruthy();
    // With no short name, the tool makes one from the title.
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Jo and Lee" } });
    tool.picked = ["/p/jo"];
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    fireEvent.click(await screen.findByRole("button", { name: "Look first" }));
    await waitFor(() => expect(heard("POST /albums/new")).toHaveLength(1));
    expect(heard("POST /albums/new")[0]?.body).not.toHaveProperty("name");
    fireEvent.click(
      within(await screen.findByRole("group")).getByRole("button", { name: "Keep it" }),
    );
    tool.fail.add("POST /pick-folders");
    fireEvent.click(screen.getByRole("button", { name: "Pick a folder" }));
    expect(await screen.findByText("POST /pick-folders refused")).toBeTruthy();
    tool.fail.clear();
    fireEvent.click(screen.getByRole("button", { name: "Back to galleries" }));
    expect(await screen.findByRole("list", { name: "Client galleries" })).toBeTruthy();
  });
});
