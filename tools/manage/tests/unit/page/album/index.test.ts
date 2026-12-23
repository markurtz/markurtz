// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album switcher in the top bar (sections, search, New, each row's menu) and the left column:
// the album's head, Folders with their settings, Details, Links, Maintenance, Delete, and its
// folded rail.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  ALBUMS,
  ANT,
  BENCH,
  picture,
  stack,
  TRIP_ALBUM,
  TRIP_MEDIA,
  type Reply,
} from "../../../helpers/page.ts";
import { albumColumnRoutes, ran } from "../../../helpers/albums.ts";
import { open, press, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

beforeEach(() => {
  albumColumnRoutes(win.routes);
  Object.assign(navigator, { clipboard: { writeText: vi.fn<(t: string) => Promise<void>>() } });
});

/** How many previewed jobs the page has run. */
const runs = (calls: readonly { path: string }[]): number =>
  calls.filter((c) => c.path.endsWith("/run")).length;

/** The album column. */
const column = (): HTMLElement => screen.getByRole("navigation", { name: "Album" });

/** The switcher's button in the top bar. */
const switcher = (): HTMLElement => document.querySelector(".album-switch") as HTMLElement;

/** The switcher's list, opened from its button. */
const picker = (): HTMLElement => {
  if (!screen.queryByRole("dialog", { name: "Albums" })) fireEvent.click(switcher());
  return screen.getByRole("dialog", { name: "Albums" });
};

/** A row's menu, opened. */
const rowMenu = async (title: string): Promise<HTMLElement> => {
  fireEvent.click(await within(picker()).findByRole("button", { name: `More for ${title}` }));
  return screen.getByRole("menu", { name: `More for ${title}` });
};

/** A folder's line in the column. */
const folderLine = (name: RegExp): HTMLElement =>
  within(column()).getByRole("button", { name }) as HTMLElement;

/** The body of a call the page made to a path, the last time. */
const sent = (path: string): unknown => win.calls.findLast((c) => c.path === path)?.body;

describe("the switcher", { tags: ["smoke"] }, () => {
  test("opens first on a first launch, and picks an album by section", async () => {
    const store = await open(null);
    expect(within(column()).getByText("No album open.")).toBeTruthy();
    expect(switcher().textContent).toBe("Choose an album");
    const list = screen.getByRole("dialog", { name: "Albums" });
    expect(await within(list).findByRole("heading", { name: "Albums" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "2024" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "Client galleries" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "Research and talks" })).toBeTruthy();
    expect(within(list).getByText("Needs attention")).toBeTruthy();
    // An empty section says so; only albums, galleries and projects have New.
    expect(
      within(within(list).getByRole("region", { name: "Recipes" })).getByText("None yet."),
    ).toBeTruthy();
    expect(within(list).queryByRole("button", { name: "New in Recipes" })).toBeNull();
    expect(within(list).getByRole("button", { name: "New in Projects" })).toBeTruthy();
    // Each line ends with its year (outside Albums) and count, or that nothing is sent.
    expect(within(list).getByRole("button", { name: /^Lee ?2$/ })).toBeTruthy();
    expect(within(list).getByRole("button", { name: /^Bench ?Not synced$/ })).toBeTruthy();
    // The search box leaves only the sections with an album whose name or path has the words.
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "clients/" } });
    expect(within(list).queryByRole("heading", { name: "Albums" })).toBeNull();
    expect(within(list).queryByRole("heading", { name: "Recipes" })).toBeNull();
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "zzz" } });
    expect(within(list).getByText("No match for “zzz”.")).toBeTruthy();
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "" } });
    // A cover the cloud can't show is hidden, not shown broken.
    const cover = list.querySelector(".album-row img") as HTMLImageElement;
    fireEvent.error(cover);
    expect(cover.hidden).toBe(true);
    fireEvent.click(within(list).getByRole("button", { name: /^Antarctica/ }));
    expect(store.get().album).toBe(ANT);
    expect(screen.queryByRole("dialog", { name: "Albums" })).toBeNull();
    await waitFor(() => tile("a.jpg"));
    // The button names the album open, and marks it in the list.
    await waitFor(() => expect(switcher().textContent).toBe("Antarctica"));
    expect(
      within(picker())
        .getByRole("button", { name: /^Antarctica/ })
        .getAttribute("aria-current"),
    ).toBe("true");
    fireEvent.click(switcher());
    expect(screen.queryByRole("dialog", { name: "Albums" })).toBeNull();
  });

  test("names an album it can't read by its address, and says why", async () => {
    await open("studio/albums/gone");
    await waitFor(() => expect(switcher().textContent).toBe("studio/albums/gone"));
    expect(await within(column()).findByText("studio/albums/gone is no album")).toBeTruthy();
  });

  test("says when the albums can't be listed, and which can't be read", async () => {
    win.routes["GET /albums"] = () => [500, { error: "no records" }];
    await open(null);
    expect(await screen.findByText("no records")).toBeTruthy();
  });

  test("lists the problems beside the albums", async () => {
    win.routes["GET /albums"] = () => [
      200,
      { albums: [], problems: ["/pics/x: its gallery.json can't be read (bad)"] },
    ];
    await open(null);
    expect(await screen.findByText("/pics/x: its gallery.json can't be read (bad)")).toBeTruthy();
  });

  test("each row's menu renames, unpublishes and deletes, each looked at first", async () => {
    const store = await open();
    const menu = await rowMenu("Antarctica");
    expect(within(menu).getByText("Hides it at the next deploy. Nothing is deleted.")).toBeTruthy();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Rename…" }));
    const rename = screen.getByRole("dialog", { name: "Rename Antarctica" });
    // Its files are up, so its short name stays.
    expect(
      (within(rename).getByRole("textbox", { name: "Short name" }) as HTMLInputElement).disabled,
    ).toBe(true);
    fireEvent.change(within(rename).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice" },
    });
    fireEvent.click(within(rename).getByRole("button", { name: "Save…" }));
    expect(await within(rename).findByText("renamed from antarctica")).toBeTruthy();
    expect(sent("/albums/rename")).toEqual({ id: ANT, title: "Ice", name: "antarctica" });
    fireEvent.click(within(rename).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(store.get().album).toBe("studio/albums/ice"));
    expect(screen.queryByRole("dialog", { name: "Rename Antarctica" })).toBeNull();
    act(() => store.openAlbum(ANT));

    fireEvent.click(
      within(await rowMenu("Antarctica")).getByRole("menuitem", { name: "Unpublish…" }),
    );
    const draft = screen.getByRole("dialog", { name: "Unpublish Antarctica" });
    expect(await within(draft).findByText(/leaves every page/)).toBeTruthy();
    fireEvent.click(within(draft).getByRole("button", { name: "Unpublish" }));
    await waitFor(() => expect(ran(win.calls, "c4")).toBe(true));
    expect(await screen.findByText("Unpublished Antarctica")).toBeTruthy();

    fireEvent.click(within(await rowMenu("Antarctica")).getByRole("menuitem", { name: "Delete…" }));
    const del = screen.getByRole("dialog", { name: "Delete Antarctica" });
    expect(await within(del).findByText("The site's file src/content/media/x.yaml")).toBeTruthy();
    expect(
      within(del).getByText("The site's folder src/content/studio/albums/antarctica/"),
    ).toBeTruthy();
    expect(within(del).getByText("Your own files in it: body.md, page.yaml")).toBeTruthy();
    expect(within(del).getByText("2 files on the host, deleted at the next clean-up")).toBeTruthy();
    expect(within(del).getByText("trip, no longer attached (its files stay)")).toBeTruthy();
    const go = within(del).getByRole("button", { name: "Delete" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(del).getByRole("textbox"), { target: { value: ANT } });
    fireEvent.click(go);
    await waitFor(() => expect(sent("/cloud/c5/run")).toEqual({ typed: ANT }));
    // The album open is gone, so it closes.
    expect(await within(column()).findByText("No album open.")).toBeTruthy();

    // A client gallery is never renamed or published here: Delete only.
    const lee = await rowMenu("Lee");
    expect(within(lee).queryByRole("menuitem", { name: "Rename…" })).toBeNull();
    expect(
      within(lee)
        .getAllByRole("menuitem")
        .map((m) => m.textContent),
    ).toEqual(["Delete…Shows what will be deleted first."]);
  });

  test("a draft is published; a gallery is deleted with its links; a dialog closes unused", async () => {
    win.routes["GET /albums"] = () => [
      200,
      { albums: [{ ...ALBUMS[0], draft: true }, ...ALBUMS.slice(1)], problems: [] },
    ];
    win.routes["POST /albums/delete"] = ({ body }) => [
      200,
      {
        id: "c5",
        title: "Forget",
        dev: false,
        deleted: {
          path: (body as { id: string }).id,
          files: [],
          own: [],
          hosted: 0,
          links: ["l"],
          folders: [],
        },
      },
    ];
    await open();
    fireEvent.click(
      within(await rowMenu("Antarctica")).getByRole("menuitem", { name: "Publish…" }),
    );
    const live = screen.getByRole("dialog", { name: "Publish Antarctica" });
    expect(
      await within(live).findByText("It shows on the site after the next deploy."),
    ).toBeTruthy();
    fireEvent.click(within(live).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(await rowMenu("Lee")).getByRole("menuitem", { name: "Delete…" }));
    const forget = screen.getByRole("dialog", { name: "Delete Lee" });
    expect(await within(forget).findByText("Its 1 links, revoked")).toBeTruthy();
    forget.dispatchEvent(new Event("close"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete Lee" })).toBeNull());
  });

  test("New makes an album, with its folders, and opens it", async () => {
    const store = await open();
    fireEvent.click(await within(picker()).findByRole("button", { name: "New in Albums" }));
    const dialog = screen.getByRole("dialog", { name: "New" });
    expect(within(dialog).getByText("Give it a title")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice Cave" },
    });
    expect(within(dialog).getByText("Shown at /studio/albums/ice-cave")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Short name" }), {
      target: { value: "cave" },
    });
    expect(within(dialog).getByText("Shown at /studio/albums/cave")).toBeTruthy();
    expect(await within(dialog).findByRole("option", { name: "Client gallery" })).toBeTruthy();
    // A recipe starts as its page in the site, not here.
    expect(within(dialog).queryByRole("option", { name: "Recipe" })).toBeNull();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Kind" }), {
      target: { value: "project" },
    });
    expect(within(dialog).getByText("Shown at /lab/projects/cave")).toBeTruthy();
    // A project needs its type before it can be looked at.
    const look = within(dialog).getByRole("button", { name: "Create…" }) as HTMLButtonElement;
    expect(look.disabled).toBe(true);
    expect(await within(dialog).findByRole("option", { name: "electronics" })).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Type" }), {
      target: { value: "electronics" },
    });
    expect(look.disabled).toBe(false);
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Kind" }), {
      target: { value: "album" },
    });
    // An album's facts come from its folder: none, no look.
    expect(look.disabled).toBe(true);
    expect(within(dialog).getByText("Add the folder its pictures are in.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add folder…" }));
    expect(await within(dialog).findByText("new")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add folder…" }));
    await waitFor(() => expect(within(dialog).getAllByText("new")).toHaveLength(1));
    // Include is a menu: the album's rule unless another is picked.
    fireEvent.click(within(dialog).getByRole("button", { name: "Include: The album's rule" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Rated 4 stars or more" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Start as a draft" }));
    fireEvent.click(look);
    expect(
      await within(dialog).findByText("Makes studio/albums/ice cave, as a draft, fed by new."),
    ).toBeTruthy();
    expect(sent("/albums/new")).toEqual({
      kind: "album",
      title: "Ice Cave",
      name: "cave",
      draft: false,
      folders: [{ path: "/pics/new", select: "4+ stars" }],
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(store.get().album).toBe("studio/albums/ice cave"));

    // A client gallery: never a draft, and a folder removed again.
    fireEvent.click(
      await within(picker()).findByRole("button", { name: "New in Client galleries" }),
    );
    const gallery = screen.getByRole("dialog", { name: "New" });
    expect(within(gallery).queryByRole("checkbox")).toBeNull();
    fireEvent.change(within(gallery).getByRole("textbox", { name: "Title" }), {
      target: { value: "Lee" },
    });
    fireEvent.click(within(gallery).getByRole("button", { name: "Add folder…" }));
    fireEvent.click(await within(gallery).findByRole("button", { name: "Remove new" }));
    const lookAt = within(gallery).getByRole("button", { name: "Create…" }) as HTMLButtonElement;
    expect(lookAt.disabled).toBe(true);
    fireEvent.click(within(gallery).getByRole("button", { name: "Add folder…" }));
    await waitFor(() => expect(lookAt.disabled).toBe(false));
    fireEvent.click(lookAt);
    expect(await within(gallery).findByText("Makes studio/clients/lee, fed by new.")).toBeTruthy();
    expect(sent("/albums/new")).toEqual({
      kind: "gallery",
      title: "Lee",
      folders: [{ path: "/pics/new" }],
    });
  });

  test("an item nothing has been sent for has no menu, its end kept in line", async () => {
    await open();
    expect(await within(picker()).findByRole("button", { name: /^Bench/ })).toBeTruthy();
    expect(within(picker()).queryByRole("button", { name: "More for Bench" })).toBeNull();
    expect(picker().querySelector("span.row-menu")).toBeTruthy();
  });

  test("files unsent albums under Not synced yet, which says it once for them all", async () => {
    const { year: _year, ...row } = ALBUMS[0] as (typeof ALBUMS)[number];
    win.routes["GET /albums"] = () => [
      200,
      { albums: [{ ...row, empty: true, count: 0 }], problems: [] },
    ];
    await open(null);
    const list = screen.getByRole("dialog", { name: "Albums" });
    expect(await within(list).findByRole("heading", { name: "Not synced yet" })).toBeTruthy();
    expect(
      within(list).getByRole("button", { name: /^Antarctica ?Needs attention$/ }),
    ).toBeTruthy();
  });
});

describe("the album", { tags: ["smoke"] }, () => {
  test("shows its cover, title, whether it is published and how many items", async () => {
    await open();
    expect(within(column()).getByRole("heading", { name: "Antarctica" })).toBeTruthy();
    expect(within(column()).getByText("Public album")).toBeTruthy();
    expect(within(column()).getByText("Published")).toBeTruthy();
    // Seven items: three with a copy on the site (one of them edited, one only there), four only
    // on this Mac.
    expect(await within(column()).findByText("7 items, 3 on the site")).toBeTruthy();
    expect(column().querySelector(".album-cover")?.getAttribute("src")).toBe(
      `/_manage/api/albums/thumb?album=${encodeURIComponent(ANT)}&entry=1`,
    );
    fireEvent.error(column().querySelector(".album-cover") as HTMLElement);
    expect((column().querySelector(".album-cover") as HTMLImageElement).hidden).toBe(true);
  });

  test("a draft says so; with no cover and media not read yet, it says what the site has", async () => {
    win.routes["GET /albums/one"] = () => [200, { ...TRIP_ALBUM, draft: true, cover: undefined }];
    win.routes["GET /albums/media"] = () => new Promise(() => undefined);
    await open(ANT, false);
    expect(await within(column()).findByText("Draft")).toBeTruthy();
    expect(within(column()).getByText("4 on the site")).toBeTruthy();
    expect(column().querySelector("img.album-cover")).toBeNull();
    expect(within(column()).getByText("Loading album…")).toBeTruthy();
  });

  test("lists its folders on one line each, with what the next Sync does with them", async () => {
    await open();
    const trip = folderLine(/^trip ?6 pictures · 4 new · 1 edited/);
    expect(trip.getAttribute("aria-expanded")).toBe("false");
    expect(folderLine(/^trip ?Drive not connected/)).toBeTruthy();
    // The whole path shows in a tip.
    act(() => trip.focus());
    expect(screen.getByRole("tooltip").textContent).toBe("/pics/trip");
    act(() => trip.blur());
  });

  test("opens a folder's settings under it: Include, subfolders and its tree", async () => {
    await open();
    fireEvent.click(folderLine(/^trip ?6 pictures/));
    const tree = await within(column()).findByRole("list", { name: "Folders inside trip" });
    // Each folder inside with its count; one attached by itself says where it goes instead.
    expect(within(tree).getByRole("checkbox", { name: /^Day 2 ?5$/ })).toBeTruthy();
    expect(within(tree).getByRole("checkbox", { name: /^Rejects ?1$/ })).toBeTruthy();
    expect(within(tree).getByText("Already in Lee")).toBeTruthy();
    expect(within(tree).queryByRole("checkbox", { name: /^Lee/ })).toBeNull();
    // Leaving one out writes it, and the folders beneath it show left out too.
    fireEvent.click(within(tree).getByRole("checkbox", { name: /^Day 2 ?5$/ }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{ path: "/pics/trip", skipFolders: ["Day 2"] }, {}] } },
      }),
    );
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_ALBUM,
        attached: [{ ...TRIP_ALBUM.attached[0], skipFolders: ["Day 2"] }, TRIP_ALBUM.attached[1]],
      },
    ];
    const rejects = (await within(column()).findByRole("checkbox", {
      name: /^Rejects ?1$/,
    })) as HTMLInputElement;
    await waitFor(() => expect(rejects.checked).toBe(false));
    expect(rejects.disabled).toBe(true);
    // Taking it back in clears the list.
    fireEvent.click(within(column()).getByRole("checkbox", { name: /^Day 2 ?5$/ }));
    await waitFor(() =>
      expect(
        (sent("/local") as { local: { albums: Record<string, object[]> } }).local.albums[ANT]?.[0],
      ).toEqual({ path: "/pics/trip", skip: [] }),
    );
    // Subfolders off: the tree goes, and the folder keeps to its own files.
    fireEvent.click(within(column()).getByRole("switch", { name: "Include subfolders" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{ path: "/pics/trip", subfolders: false }, {}] } },
      }),
    );
    expect(within(column()).queryByRole("list", { name: "Folders inside trip" })).toBeNull();
  });

  test("a change that can't be saved is put back, and says why", async () => {
    win.routes["PUT /local"] = () => [400, { error: "the local settings changed" }];
    await open();
    fireEvent.click(folderLine(/^trip ?6 pictures/));
    const on = within(column()).getByRole("switch", { name: "Include subfolders" });
    fireEvent.click(on);
    expect(await within(column()).findByText("the local settings changed")).toBeTruthy();
    expect(on.getAttribute("aria-checked")).toBe("true");
  });

  test("a folder with nothing inside, one still being read, and one not connected", async () => {
    const { promise, resolve: answer } = Promise.withResolvers<Reply>();
    win.routes["GET /albums/tree"] = () => promise;
    await open();
    fireEvent.click(folderLine(/^trip ?6 pictures/));
    expect(within(column()).getByText("Loading folders…")).toBeTruthy();
    answer([200, { path: "/pics/trip", files: 2, subfolders: [] }]);
    expect(await within(column()).findByText("No subfolders.")).toBeTruthy();
    fireEvent.click(folderLine(/^trip ?Drive not connected/));
    expect(within(column()).getByText("Connect the drive to see its folders.")).toBeTruthy();
  });

  test("a folder whose tree can't be read says why", async () => {
    win.routes["GET /albums/tree"] = () => [400, { error: "no such folder" }];
    await open();
    fireEvent.click(folderLine(/^trip ?6 pictures/));
    expect(await within(column()).findByText("no such folder")).toBeTruthy();
  });

  test("Include is a menu; a label, keyword or custom rule takes one more choice", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_ALBUM,
        attached: [
          TRIP_ALBUM.attached[0],
          { ...TRIP_ALBUM.attached[1], select: "3+ stars", skip: ["x.jpg"] },
        ],
      },
    ];
    await open();
    fireEvent.click(folderLine(/^trip ?Drive not connected/));
    // The offline folder's rule reads as its choice.
    const include = within(column()).getByRole("button", {
      name: "Include: Rated 3 stars or more",
    });
    fireEvent.click(include);
    const menu = screen.getByRole("menu", { name: "Include: Rated 3 stars or more" });
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((m) => m.getAttribute("aria-checked")),
    ).toEqual(["false", "true", "false", "false", "false", "false", "false"]);
    // The album's rule says what it is now.
    expect(
      within(menu).getByText(
        "Uses the setting in the album's Details. Now: 3+ stars, not private.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "With a color label" }));
    // Nothing is written until the label is picked.
    const before = win.calls.filter((c) => c.path === "/local").length;
    fireEvent.click(within(column()).getByRole("button", { name: "Green" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{}, { path: "/drive/trip", select: "label Green" }] } },
      }),
    );
    expect(win.calls.filter((c) => c.path === "/local").length).toBe(before + 1);
    fireEvent.click(within(column()).getByRole("button", { name: /^Include:/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "With a keyword" }));
    const keyword = within(column()).getByRole("group", { name: "Keyword" });
    const apply = within(keyword).getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.change(within(keyword).getByRole("textbox", { name: "Keyword" }), {
      target: { value: " birds " },
    });
    fireEvent.click(apply);
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{}, { select: "keyword birds" }] } },
      }),
    );
    fireEvent.click(within(column()).getByRole("button", { name: /^Include:/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Custom" }));
    const custom = within(column()).getByRole("group", { name: "Custom rule" });
    expect(within(custom).getByText(/Parts joined by commas/)).toBeTruthy();
    const rule = within(custom).getByRole("textbox", { name: "Rule" });
    fireEvent.change(rule, { target: { value: "4+ stars, not private" } });
    // Enter applies, but not while a word is being composed.
    fireEvent.keyDown(rule, { key: "Enter", isComposing: true });
    fireEvent.keyDown(rule, { key: "Enter" });
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{}, { select: "4+ stars, not private" }] } },
      }),
    );
    // The album's rule takes the folder's own away; Every file writes it.
    fireEvent.click(within(column()).getByRole("button", { name: /^Include:/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "The album's rule" }));
    await waitFor(() =>
      expect(
        (sent("/local") as { local: { albums: Record<string, object[]> } }).local.albums[ANT]?.[1],
      ).toEqual({ path: "/drive/trip", skip: ["x.jpg"] }),
    );
    fireEvent.click(within(column()).getByRole("button", { name: /^Include:/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Every file" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [ANT]: [{}, { select: "every file" }] } },
      }),
    );
  });

  test("a folder's line counts the pictures excluded by hand, and those skipped", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_ALBUM,
        attached: [{ ...TRIP_ALBUM.attached[0], skip: ["q.jpg"] }, TRIP_ALBUM.attached[1]],
      },
    ];
    // Neither has a standing: q.jpg is on the exclude list; r.jpg is in a folder left out.
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [
          ...TRIP_MEDIA.pictures,
          { ...picture(stack("q.jpg", undefined, { standings: [] }), "local"), outOf: "skip" },
          { ...picture(stack("r.jpg", undefined, { standings: [] }), "local"), outOf: "folder" },
        ],
      },
    ];
    await open();
    expect(
      folderLine(/^trip ?8 pictures · 4 new · 1 edited · 1 skipped · 1 excluded$/),
    ).toBeTruthy();
  });

  test("lists the files excluded by hand, shows them and includes them again", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_ALBUM,
        attached: [
          { ...TRIP_ALBUM.attached[0], skip: ["a.jpg", "zz.jpg"] },
          TRIP_ALBUM.attached[1],
        ],
      },
    ];
    const store = await open();
    fireEvent.click(folderLine(/^trip ?6 pictures/));
    expect(within(column()).getByText("2 files excluded by hand")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Show" }));
    expect(store.get().filter.only).toEqual(["/pics/trip/a.jpg"]);
    fireEvent.click(within(column()).getByRole("button", { name: "Include all again" }));
    await waitFor(() =>
      expect(
        (sent("/local") as { local: { albums: Record<string, object[]> } }).local.albums[ANT]?.[0],
      ).toEqual({ path: "/pics/trip", skip: [] }),
    );
    expect(await screen.findByText("Included 2 files again")).toBeTruthy();
  });

  test("removes a folder from the album, and adds folders from the picker", async () => {
    await open();
    fireEvent.click(folderLine(/^trip ?Drive not connected/));
    expect(within(column()).getByText("The files stay on your Mac.")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Remove folder from album" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: {
          albums: { [ANT]: [{ path: "/pics/trip" }] },
        },
      }),
    );
    expect(await screen.findByText("Removed trip from Antarctica")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("Added new to Antarctica")).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/x", "/y"] }];
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("Added 2 folders to Antarctica")).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [200, { paths: [] }];
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/z"] }];
    win.routes["PUT /local"] = () => [400, { error: "no such folder" }];
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("no such folder")).toBeTruthy();
  });

  test("an album with no folder says so, and can't be synced", async () => {
    win.routes["GET /albums/one"] = () => [200, { ...TRIP_ALBUM, attached: [] }];
    await open();
    expect(
      within(column()).getByText("No folders. Add one to bring in its pictures."),
    ).toBeTruthy();
    expect(within(column()).getByText("Add a folder to sync its pictures.")).toBeTruthy();
  });

  test("Edit fills the details with their values, and saves through a preview", async () => {
    // The site's file numbers: a is file 1, b file 2.
    const numbered = TRIP_MEDIA.pictures.map((p, i) =>
      p.cloud && i < 2
        ? { ...p, cloud: { ...p.cloud, ref: { ...p.cloud.ref, entry: String(i + 1) } } }
        : p,
    );
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: numbered }];
    const store = await open();
    const details = (await within(column()).findByText("Ice and light")).closest(
      "dl",
    ) as HTMLElement;
    expect(within(details).getByText("Summary")).toBeTruthy();
    // The cover by its file's name; the order and Include in words.
    expect(within(details).getByText("a.jpg")).toBeTruthy();
    expect(within(details).getByText("By capture time")).toBeTruthy();
    expect(within(details).getByText("Site default")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Edit" }));
    const form = within(column()).getByRole("form", { name: "Details" });
    expect((within(form).getByRole("textbox", { name: "Title" }) as HTMLInputElement).value).toBe(
      "Antarctica",
    );
    expect(
      (within(form).getByRole("textbox", { name: "Summary" }) as HTMLTextAreaElement).value,
    ).toBe("Ice and light");
    const save = within(form).getByRole("button", { name: "Save…" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // By hand is only there for an album already ordered by hand.
    expect(within(form).queryByRole("option", { name: "By hand" })).toBeNull();
    // Set as cover takes the one picture selected, when the site has it.
    const setCover = within(form).getByRole("button", {
      name: "Set as cover",
    }) as HTMLButtonElement;
    expect(setCover.disabled).toBe(true);
    store.pick("/pics/trip/b.jpg", "one");
    await waitFor(() => expect(setCover.disabled).toBe(false));
    fireEvent.click(setCover);
    expect(within(form).getByText("b.jpg")).toBeTruthy();
    fireEvent.change(within(form).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice" },
    });
    fireEvent.change(within(form).getByRole("combobox", { name: "Order" }), {
      target: { value: "name" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Include: Site default" }));
    expect(
      screen.getByText(
        "The rule an album takes when it sets none of its own. Now: 3+ stars, not private.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Rated 3 stars or more" }));
    // A blank title can't be saved; nor a summary taken away.
    const title = within(form).getByRole("textbox", { name: "Title" });
    fireEvent.change(title, { target: { value: " " } });
    expect(save.disabled).toBe(true);
    fireEvent.change(title, { target: { value: "Ice" } });
    const summary = within(form).getByRole("textbox", { name: "Summary" });
    fireEvent.change(summary, { target: { value: "" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(summary, { target: { value: "Ice and light" } });
    fireEvent.click(save);
    expect(await within(column()).findByText("Title: Ice")).toBeTruthy();
    expect(sent("/albums/details")).toEqual({
      id: ANT,
      set: { title: "Ice", cover: 2, order: "name", select: "3+ stars" },
    });
    fireEvent.click(within(column()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(ran(win.calls, "c6")).toBe(true));
    expect(await within(column()).findByRole("button", { name: "Edit" })).toBeTruthy();
  });

  test("Include in Details: Enter in a typed rule stays in it, and Site default resets", async () => {
    win.routes["GET /albums/one"] = () => [200, { ...TRIP_ALBUM, select: "4+ stars" }];
    await open();
    await within(column()).findByText("Ice and light");
    fireEvent.click(within(column()).getByRole("button", { name: "Edit" }));
    const form = within(column()).getByRole("form", { name: "Details" });
    fireEvent.click(within(form).getByRole("button", { name: "Include: Rated 4 stars or more" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Custom" }));
    const rule = within(form).getByRole("textbox", { name: "Rule" });
    fireEvent.change(rule, { target: { value: "label Red" } });
    fireEvent.keyDown(rule, { key: "Enter" });
    // The rule is picked, and Details is not saved with the one before it.
    expect(within(form).getByRole("button", { name: "Include: label Red" })).toBeTruthy();
    expect(win.calls.some((c) => c.path === "/albums/details")).toBe(false);
    fireEvent.click(within(form).getByRole("button", { name: "Include: label Red" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Site default" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save…" }));
    await waitFor(() =>
      expect(sent("/albums/details")).toEqual({ id: ANT, set: { select: "default" } }),
    );
  });

  test("a talk's details have no cover: its page holds none", async () => {
    const talk = "professional/speaking/a-talk";
    win.routes["GET /albums/one"] = () => [
      200,
      { ...TRIP_ALBUM, id: talk, kind: "talk", section: "research" },
    ];
    win.routes["GET /item"] = () => [
      200,
      { item: { path: talk, facts: { title: "A talk", top: { covers: [1] } } } },
    ];
    await open(talk);
    const details = (await within(column()).findByText("By capture time")).closest(
      "dl",
    ) as HTMLElement;
    expect(within(details).queryByText("Cover")).toBeNull();
  });

  test("Cancel puts the form and its preview away", async () => {
    await open();
    await within(column()).findByText("Ice and light");
    fireEvent.click(within(column()).getByRole("button", { name: "Edit" }));
    const form = within(column()).getByRole("form", { name: "Details" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Summary" }), {
      target: { value: "Ice" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save…" }));
    expect(await within(column()).findByText("Title: Ice")).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(within(column()).queryByText("Title: Ice")).toBeNull();
    expect(within(column()).queryByRole("form", { name: "Details" })).toBeNull();
  });

  test("an album ordered by hand keeps By hand; one with no summary field has none", async () => {
    win.routes["GET /item"] = () => [
      200,
      { item: { path: ANT, facts: { top: { covers: [7, 2] } }, order: "list" }, history: [] },
    ];
    await open();
    expect(await within(column()).findByText("By hand")).toBeTruthy();
    expect(within(column()).queryByText("Summary")).toBeNull();
    // A cover the album's pictures don't hold is named by its number.
    expect(within(column()).getByText("File 7")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Edit" }));
    expect(within(column()).getByRole("option", { name: "By hand" })).toBeTruthy();
  });

  test("says when its page can't be read, and can't be edited", async () => {
    win.routes["GET /item"] = () => [400, { error: "no record" }];
    await open();
    expect(await within(column()).findByText("no record")).toBeTruthy();
    expect(
      (within(column()).getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(within(column()).getByText("File 1")).toBeTruthy();
  });

  test("Maintenance: each action with what it does, looked at first", async () => {
    await open();
    for (const help of [
      /Suggests missing places and time zones/,
      /Checks this album's files are in storage/,
      /Rebuilds missing previews, map pins and licenses/,
    ])
      expect(within(column()).getByText(help)).toBeTruthy();
    // Suggest places and times collects suggestions for the whole album, as Fill in did.
    const { promise, resolve: answer } = Promise.withResolvers<Reply>();
    win.routes["POST /places/fill"] = () => promise;
    fireEvent.click(within(column()).getByRole("button", { name: "Suggest places and times" }));
    expect(await within(column()).findByRole("button", { name: "Suggesting…" })).toBeTruthy();
    answer([200, { suggestions: [], gaps: [], conflicts: [], rounds: 1 }]);
    expect(
      await within(column()).findByRole("button", { name: "Suggest places and times" }),
    ).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Verify uploads" }));
    expect(await within(column()).findByText("1 file is missing on R2.")).toBeTruthy();
    expect(within(column()).getByText("no git")).toBeTruthy();
    // Done puts it away: with nothing to delete, nothing runs.
    const before = runs(win.calls);
    fireEvent.click(within(column()).getByRole("button", { name: "Done" }));
    expect(within(column()).queryByText("1 file is missing on R2.")).toBeNull();
    expect(runs(win.calls)).toBe(before);
    win.routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c9",
        title: "Check",
        dev: false,
        check: { host: "R2", missing: [{}, {}], strays: ["s", "t"] },
      },
    ];
    fireEvent.click(within(column()).getByRole("button", { name: "Verify uploads" }));
    expect(await within(column()).findByText("2 files are missing on R2.")).toBeTruthy();
    win.routes["POST /hosts/check"] = () => [
      200,
      { id: "c9", title: "Check", dev: false, check: { host: "R2", missing: [], strays: ["s"] } },
    ];
    fireEvent.click(within(column()).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(column()).getByRole("button", { name: "Verify uploads" }));
    expect(await within(column()).findByText("Every file is in storage.")).toBeTruthy();
    expect(within(column()).getByText("Leftover files")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Delete 1 leftover file" }));
    await waitFor(() => expect(ran(win.calls, "c9")).toBe(true));
    fireEvent.click(within(column()).getByRole("button", { name: "Repair site data" }));
    expect(await within(column()).findByText("01 a.jpg: pin")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Repair" }));
    await waitFor(() => expect(ran(win.calls, "c10")).toBe(true));
    win.routes["POST /hosts/fill"] = () => [
      200,
      { id: "c10", title: "Fill", dev: false, filled: { items: [] } },
    ];
    fireEvent.click(within(column()).getByRole("button", { name: "Repair site data" }));
    expect(
      await within(column()).findByText("Its site data has every preview, map pin and license."),
    ).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Done" }));
    expect(runs(win.calls)).toBe(before + 2);
    win.routes["POST /hosts/fill"] = () => [400, { error: "no host" }];
    fireEvent.click(within(column()).getByRole("button", { name: "Repair site data" }));
    expect(await within(column()).findByText("no host")).toBeTruthy();
  });

  test("another album opens with its own parts: no half-made edit, its own cover", async () => {
    const ICE = "studio/albums/iceland";
    const one = win.routes["GET /albums/one"];
    win.routes["GET /albums/one"] = (req) =>
      req.query["id"] === ICE
        ? [200, { ...TRIP_ALBUM, id: ICE, title: "Iceland", cover: { album: ICE, entry: "2" } }]
        : (one as NonNullable<typeof one>)(req);
    win.routes["GET /albums/media"] = () => [200, TRIP_MEDIA];
    const store = await open();
    const cover = (): HTMLImageElement =>
      column().querySelector(".album-cover") as HTMLImageElement;
    expect(await within(column()).findByRole("heading", { name: "Antarctica" })).toBeTruthy();
    act(() => store.openAlbum(ICE));
    expect(await within(column()).findByRole("heading", { name: "Iceland" })).toBeTruthy();
    fireEvent.error(cover());
    expect(cover().hidden).toBe(true);
    fireEvent.click(await within(column()).findByRole("button", { name: "Edit" }));
    fireEvent.change(within(column()).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice" },
    });
    // Back to one read already, its parts show at once, as they are.
    act(() => store.openAlbum(ANT));
    expect(within(column()).getByRole("heading", { name: "Antarctica" })).toBeTruthy();
    expect(within(column()).queryByRole("form", { name: "Details" })).toBeNull();
    expect(cover().hidden).toBe(false);
  });

  test("is deleted from its foot", async () => {
    await open();
    fireEvent.click(within(column()).getByRole("button", { name: "Delete album…" }));
    const del = await screen.findByRole("dialog", { name: "Delete Antarctica" });
    fireEvent.click(await within(del).findByRole("button", { name: "Cancel" }));
    del.dispatchEvent(new Event("close"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("an album with no files up yet can take a new short name", async () => {
    win.routes["GET /albums"] = () => [
      200,
      { albums: [{ ...ALBUMS[0], count: 0 }, ...ALBUMS.slice(1)], problems: [] },
    ];
    await open();
    fireEvent.click(within(await rowMenu("Antarctica")).getByRole("menuitem", { name: "Rename…" }));
    const rename = screen.getByRole("dialog", { name: "Rename Antarctica" });
    fireEvent.change(within(rename).getByRole("textbox", { name: "Short name" }), {
      target: { value: "ice" },
    });
    fireEvent.click(within(rename).getByRole("button", { name: "Save…" }));
    await waitFor(() =>
      expect(sent("/albums/rename")).toEqual({ id: ANT, title: "Antarctica", name: "ice" }),
    );
  });

  test("a folder can't be added before the settings are read", async () => {
    win.routes["GET /local"] = () => new Promise(() => undefined);
    await open();
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("the local settings aren't read yet")).toBeTruthy();
  });

  test("folded, the rail shows the cover, Sync and how many pictures need attention", async () => {
    await open();
    press("[");
    const rail = document.querySelector(".album-rail") as HTMLElement;
    const cover = rail.querySelector("img") as HTMLImageElement;
    expect(cover.getAttribute("alt")).toBe("Antarctica");
    expect(rail.querySelector(".attention")?.textContent).toBe("1 need attention");
    fireEvent.click(
      within(rail).getByRole("button", {
        name: "Sync 5 changes. 4 new · 1 edited. Shows a preview first.",
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "Sync" });
    expect(await within(dialog).findByRole("region", { name: "To send" })).toBeTruthy();
    dialog.dispatchEvent(new Event("close"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Sync" })).toBeNull());
    fireEvent.error(cover);
    expect(cover.hidden).toBe(true);
  });

  test("folded with no album picked, the rail has no Sync", async () => {
    await open(null);
    // The list opens by itself; closed, the keys reach the window again.
    fireEvent.click(switcher());
    press("[");
    const rail = document.querySelector(".album-rail") as HTMLElement;
    expect(within(rail).queryByRole("button")).toBeNull();
  });
});

describe("a client gallery", { tags: ["smoke"] }, () => {
  test("lists, makes, copies and revokes its links", async () => {
    await open("studio/clients/lee");
    const links = await screen.findByRole("form", { name: "New link" });
    expect(await within(column()).findByText("for Lee")).toBeTruthy();
    expect(await within(column()).findByText(/, 1 shared/)).toBeTruthy();
    expect(within(column()).getByText("Client gallery")).toBeTruthy();
    expect(within(column()).getByText("Published")).toBeTruthy();
    expect(within(column()).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(column()).queryByRole("button", { name: "Repair site data" })).toBeNull();
    fireEvent.click(within(column()).getByRole("button", { name: "Copy" }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("http://x/#t");
    fireEvent.click(within(column()).getByRole("button", { name: "Revoke" }));
    const revoke = await screen.findByRole("region", { name: "Revoke" });
    fireEvent.click(within(revoke).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(ran(win.calls, "c8")).toBe(true));
    fireEvent.click(within(links).getByRole("checkbox", { name: "Downloads" }));
    fireEvent.change(within(links).getByRole("spinbutton", { name: "Days" }), {
      target: { value: "7" },
    });
    fireEvent.change(within(links).getByRole("textbox", { name: "Note" }), {
      target: { value: "for Ana" },
    });
    fireEvent.click(within(links).getByRole("button", { name: "New link" }));
    expect(
      await within(column()).findByText(/lets the client download the originals, for 7 days/),
    ).toBeTruthy();
    expect(sent("/links/new")).toEqual({
      path: "studio/clients/lee",
      download: true,
      days: 7,
      note: "for Ana",
    });
    fireEvent.click(within(column()).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(links).getByRole("checkbox", { name: "Downloads" }));
    fireEvent.change(within(links).getByRole("spinbutton", { name: "Days" }), {
      target: { value: "" },
    });
    fireEvent.change(within(links).getByRole("textbox", { name: "Note" }), {
      target: { value: "" },
    });
    fireEvent.click(within(links).getByRole("button", { name: "New link" }));
    expect(await within(column()).findByText(/shows the photos only, with no end/)).toBeTruthy();
  });

  test("with no links yet, or links that can't be read", async () => {
    win.routes["GET /links"] = () => [200, []];
    await open("studio/clients/lee");
    expect(await within(column()).findByText("No links yet.")).toBeTruthy();
  });

  test("whose links can't be read says why", async () => {
    win.routes["GET /links"] = () => [500, { error: "no bucket" }];
    await open("studio/clients/lee");
    expect(await within(column()).findByText("no bucket")).toBeTruthy();
  });
});

describe("an item nothing has been sent for", { tags: ["smoke"] }, () => {
  test("waits for a folder, then takes one", async () => {
    await open(BENCH);
    expect(await within(column()).findByText("0 items, 0 on the site")).toBeTruthy();
    expect(within(column()).getByText("Add a folder to sync its pictures.")).toBeTruthy();
    expect(within(column()).queryByRole("button", { name: "Delete album…" })).toBeNull();
    await waitFor(() => expect(win.calls.some((c) => c.path === "/local")).toBe(true));
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: { albums: { [BENCH]: [{ path: "/pics/new", skip: [] }] } },
      }),
    );
    expect(await screen.findByText("Added new to Bench")).toBeTruthy();
  });

  test("with a folder attached, can be let go of", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...ALBUMS[2],
        attached: [
          { path: "/pics/bench", skip: [], subfolders: true, skipFolders: [], state: "connected" },
        ],
      },
    ];
    await open(BENCH);
    expect(await within(column()).findByRole("button", { name: "Delete album…" })).toBeTruthy();
  });
});
