// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album column in the window: the drop-down (sections, search, New, each row's menu), the
// album's parts (Status, Folders, Details, Links, Upkeep, Delete), and its folded rail.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ALBUMS, ANT, change, TRIP_ALBUM } from "../../../helpers/page.ts";
import { albumColumnRoutes, ran } from "../../../helpers/albums.ts";
import { count, open, press, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

beforeEach(() => {
  albumColumnRoutes(win.routes);
  Object.assign(navigator, { clipboard: { writeText: vi.fn<(t: string) => Promise<void>>() } });
});

/** The album column. */
const column = (): HTMLElement => screen.getByRole("navigation", { name: "Album" });

/** The drop-down, opened from the album's name. */
const picker = (): HTMLElement => {
  if (!screen.queryByRole("region", { name: "Albums" }))
    fireEvent.click(within(column()).getByRole("button", { name: "Antarctica" }));
  return screen.getByRole("region", { name: "Albums" });
};

/** The body of a call the page made to a path, the last time. */
const sent = (path: string): unknown => win.calls.findLast((c) => c.path === path)?.body;

describe("the drop-down", { tags: ["smoke"] }, () => {
  test("opens first on a first launch, and picks an album by section", async () => {
    const store = await open(null);
    expect(screen.getByText("Pick an album.")).toBeTruthy();
    const list = screen.getByRole("region", { name: "Albums" });
    expect(await within(list).findByRole("heading", { name: "Albums" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "2024" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "Client galleries" })).toBeTruthy();
    expect(within(list).getByRole("heading", { name: "Research and talks" })).toBeTruthy();
    expect(within(list).getByTitle("Needs you")).toBeTruthy();
    // Every section has New, even an empty one.
    expect(within(list).getByRole("button", { name: "New in Recipes" })).toBeTruthy();
    // The search box leaves only the sections with an album whose name or path has the words.
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "clients/" } });
    expect(within(list).queryByRole("heading", { name: "Albums" })).toBeNull();
    expect(within(list).queryByRole("heading", { name: "Recipes" })).toBeNull();
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "" } });
    // A cover the cloud can't show is hidden, not shown broken.
    const cover = list.querySelector(".album-row img") as HTMLImageElement;
    fireEvent.error(cover);
    expect(cover.hidden).toBe(true);
    fireEvent.click(within(list).getByRole("button", { name: /^Antarctica/ }));
    expect(store.get().album).toBe(ANT);
    expect(screen.queryByRole("region", { name: "Albums" })).toBeNull();
    await waitFor(() => tile("a.jpg"));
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

  test("opens by itself when the album open can't be read", async () => {
    await open("studio/albums/gone");
    expect(await screen.findByRole("region", { name: "Albums" })).toBeTruthy();
  });

  test("each row's menu opens, renames, switches and deletes, each looked at first", async () => {
    const store = await open();
    const row = await within(picker()).findByRole("button", { name: "More for Antarctica" });
    fireEvent.click(row);
    const menu = screen.getByRole("menu", { name: "Antarctica" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Rename…" }));
    const rename = screen.getByRole("dialog", { name: "Rename Antarctica" });
    // Its files are up, so its short name stays.
    expect(
      (within(rename).getByRole("textbox", { name: "Short name" }) as HTMLInputElement).disabled,
    ).toBe(true);
    fireEvent.change(within(rename).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice" },
    });
    fireEvent.click(within(rename).getByRole("button", { name: "Look first" }));
    expect(await within(rename).findByText("renamed from antarctica")).toBeTruthy();
    expect(sent("/albums/rename")).toEqual({ id: ANT, title: "Ice", name: "antarctica" });
    fireEvent.click(within(rename).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(store.get().album).toBe("studio/albums/ice"));
    expect(screen.queryByRole("dialog", { name: "Rename Antarctica" })).toBeNull();
    store.openAlbum(ANT);

    fireEvent.click(await within(picker()).findByRole("button", { name: "More for Antarctica" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Make a draft…" }));
    const draft = screen.getByRole("dialog", { name: "Make Antarctica a draft" });
    expect(await within(draft).findByText(/leaves every page/)).toBeTruthy();
    fireEvent.click(within(draft).getByRole("button", { name: "Make a draft" }));
    await waitFor(() => expect(ran(win.calls, "c4")).toBe(true));

    fireEvent.click(await within(picker()).findByRole("button", { name: "More for Antarctica" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
    const del = screen.getByRole("dialog", { name: "Delete Antarctica" });
    expect(await within(del).findByText("The site's file src/content/media/x.yaml")).toBeTruthy();
    expect(within(del).getByText("2 files on the host, deleted at the next clean-up")).toBeTruthy();
    expect(within(del).getByText("trip goes back to Local only")).toBeTruthy();
    const go = within(del).getByRole("button", { name: "Delete" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(del).getByRole("textbox"), { target: { value: ANT } });
    fireEvent.click(go);
    await waitFor(() => expect(sent("/cloud/c5/run")).toEqual({ typed: ANT }));

    // Open from the menu, and a menu that closes again.
    fireEvent.click(await within(picker()).findByRole("button", { name: "More for Lee" }));
    expect(screen.queryByRole("menuitem", { name: "Rename…" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(store.get().album).toBe("studio/clients/lee");
  });

  test("a draft is put live; a Local only folder is forgotten; a dialog closes unused", async () => {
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
          hosted: 0,
          links: ["l"],
          folders: [],
        },
      },
    ];
    await open();
    fireEvent.click(await within(picker()).findByRole("button", { name: "More for Antarctica" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Put live…" }));
    const live = screen.getByRole("dialog", { name: "Put Antarctica live" });
    expect(
      await within(live).findByText("It shows on the site after the next deploy."),
    ).toBeTruthy();
    fireEvent.click(within(live).getByRole("button", { name: "Cancel" }));
    fireEvent.click(await within(picker()).findByRole("button", { name: "More for loose" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Forget…" }));
    const forget = screen.getByRole("dialog", { name: "Delete loose" });
    expect(await within(forget).findByText("Its 1 links, revoked")).toBeTruthy();
    forget.dispatchEvent(new Event("close"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete loose" })).toBeNull());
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
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Kind" }), {
      target: { value: "project" },
    });
    expect(within(dialog).getByText("Shown at /lab/projects/cave")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Kind" }), {
      target: { value: "album" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add folder…" }));
    expect(await within(dialog).findByText("new")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add folder…" }));
    await waitFor(() => expect(within(dialog).getAllByText("new")).toHaveLength(1));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Pick by" }), {
      target: { value: "4+ stars" },
    });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Start as a draft" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Look first" }));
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
    fireEvent.click(within(dialog).getByRole("button", { name: "Make it" }));
    await waitFor(() => expect(store.get().album).toBe("studio/albums/ice cave"));

    // A client gallery: never a draft, and a folder taken off again.
    fireEvent.click(
      await within(picker()).findByRole("button", { name: "New in Client galleries" }),
    );
    const gallery = screen.getByRole("dialog", { name: "New" });
    expect(within(gallery).queryByRole("checkbox")).toBeNull();
    fireEvent.change(within(gallery).getByRole("textbox", { name: "Title" }), {
      target: { value: "Lee" },
    });
    fireEvent.click(within(gallery).getByRole("button", { name: "Add folder…" }));
    fireEvent.click(await within(gallery).findByRole("button", { name: "Take new off" }));
    fireEvent.click(within(gallery).getByRole("button", { name: "Look first" }));
    expect(
      await within(gallery).findByText(
        "Makes studio/albums/lee. Add a folder to it to send its pictures.",
      ),
    ).toBeTruthy();
    expect(sent("/albums/new")).toEqual({ kind: "gallery", title: "Lee", folders: [] });
  });

  test("New among the Local only folders adds folders from the picker", async () => {
    await open();
    fireEvent.click(await within(picker()).findByRole("button", { name: "New in Local only" }));
    await waitFor(() =>
      expect(sent("/local")).toEqual({
        local: expect.objectContaining({ loose: ["/pics/loose", "/pics/new"] }),
        stamp: "s1",
      }),
    );
    expect(await screen.findByText("Added /pics/new")).toBeTruthy();
    // Several at once, or none when the picker was cancelled.
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/a", "/b"] }];
    fireEvent.click(await within(picker()).findByRole("button", { name: "New in Local only" }));
    expect(await screen.findByText("Added 2 folders")).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [200, { paths: [] }];
    const puts = win.calls.filter((c) => c.path === "/local" && c.method === "PUT").length;
    fireEvent.click(await within(picker()).findByRole("button", { name: "New in Local only" }));
    await waitFor(() => expect(win.calls.at(-1)?.path).toBe("/pick-folders"));
    expect(win.calls.filter((c) => c.path === "/local" && c.method === "PUT")).toHaveLength(puts);
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/c"] }];
    win.routes["PUT /local"] = () => [400, { error: "the local settings changed" }];
    fireEvent.click(await within(picker()).findByRole("button", { name: "New in Local only" }));
    expect(await screen.findByText("the local settings changed")).toBeTruthy();
  });
});

describe("the album", { tags: ["smoke"] }, () => {
  test("shows its cover, kind and Status, each count filtering the middle", async () => {
    const store = await open();
    expect(within(column()).getByText("Album · Live · 4")).toBeTruthy();
    expect(column().querySelector(".album-cover")?.getAttribute("src")).toBe(
      `/api/albums/thumb?album=${encodeURIComponent(ANT)}&entry=1`,
    );
    fireEvent.error(column().querySelector(".album-cover") as HTMLElement);
    expect((column().querySelector(".album-cover") as HTMLImageElement).hidden).toBe(true);
    const status = (name: RegExp) => within(column()).getByRole("button", { name });
    fireEvent.click(status(/^Out of sync 1/));
    expect(store.get().filter.status).toBe("out");
    fireEvent.click(status(/^Not sent 4/));
    expect(store.get().filter.status).toBe("ready");
    // A count of none is left out.
    expect(within(column()).queryByRole("button", { name: /^Blocked/ })).toBeNull();
    fireEvent.click(status(/^Cloud only 1/));
    expect(store.get().filter.where).toBe("cloud");
    fireEvent.click(status(/^All 7/));
    expect(store.get().filter.where).toBe("");
    expect(within(column()).queryByRole("button", { name: /^Changes/ })).toBeNull();
    store.addChange(change("x"));
    fireEvent.click(await within(column()).findByRole("button", { name: /^Changes 1/ }));
    expect(store.get().filter.only).toEqual(["/pics/trip/a.jpg"]);
    expect(count()).toBe("1 of 7");
  });

  test("lists its folders with their state, rule and skip list, and changes them", async () => {
    await open();
    const folders = column();
    expect(within(folders).getByText("Changed · 1 new, 1 changed")).toBeTruthy();
    expect(within(folders).getByText("Offline")).toBeTruthy();
    fireEvent.click(
      within(folders).getAllByRole("button", { name: "Change trip" })[0] as HTMLElement,
    );
    const rules = within(folders).getAllByRole("form")[0] as HTMLElement;
    expect(rules.getAttribute("aria-label")).toBe("trip rules");
    fireEvent.change(within(rules).getByRole("textbox", { name: "Pick by" }), {
      target: { value: "4+ stars" },
    });
    fireEvent.change(within(rules).getByRole("textbox", { name: /Never send/ }), {
      target: { value: "a.jpg\n\n b.jpg " },
    });
    fireEvent.click(within(rules).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent("/local")).toEqual({
        local: expect.objectContaining({
          albums: {
            [ANT]: [
              { path: "/pics/trip", skip: ["a.jpg", "b.jpg"], select: "4+ stars" },
              { path: "/drive/trip", select: "3+ stars", skip: ["x.jpg"] },
            ],
          },
        }),
        stamp: "s1",
      }),
    );
    expect(await screen.findByText("Saved trip")).toBeTruthy();
  });

  test("takes a folder off, and adds folders from the picker", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_ALBUM,
        attached: [
          { path: "/pics/trip", skip: [], state: "connected" },
          { path: "/drive/trip", select: "3+ stars", skip: ["x.jpg"], state: "offline" },
        ],
      },
    ];
    await open();
    expect(within(column()).getByText("Picked by 3+ stars · 1 skipped")).toBeTruthy();
    fireEvent.click(
      within(column()).getAllByRole("button", { name: "Change trip" })[1] as HTMLElement,
    );
    fireEvent.click(within(column()).getByRole("button", { name: "Take it off" }));
    await waitFor(() =>
      expect(sent("/local")).toMatchObject({
        local: {
          albums: { [ANT]: [{ path: "/pics/trip" }] },
          loose: ["/pics/loose", "/drive/trip"],
        },
      }),
    );
    expect(await screen.findByText("trip is off Antarctica")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("new now feeds Antarctica")).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/x", "/y"] }];
    fireEvent.click(within(column()).getByRole("button", { name: "Add folder…" }));
    expect(await screen.findByText("2 folders now feed Antarctica")).toBeTruthy();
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
      within(column()).getByText("No folder yet: its pictures are the cloud's only."),
    ).toBeTruthy();
    expect(within(column()).getByText("Add a folder to sync")).toBeTruthy();
  });

  test("shows its details and changes them, looked at first", async () => {
    await open();
    expect(await within(column()).findByText("Ice and light")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Edit…" }));
    const form = within(column()).getByRole("form", { name: "Details" });
    const go = within(form).getByRole("button", { name: "Look first" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(form).getByRole("textbox", { name: "Cover" }), {
      target: { value: " 2 " },
    });
    fireEvent.change(within(form).getByRole("textbox", { name: "Title" }), {
      target: { value: "Ice" },
    });
    fireEvent.click(go);
    expect(await within(column()).findByText("title: Ice")).toBeTruthy();
    expect(sent("/albums/details")).toEqual({ id: ANT, set: { cover: 2, title: "Ice" } });
    fireEvent.click(within(column()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(ran(win.calls, "c6")).toBe(true));
    expect(await within(column()).findByRole("button", { name: "Edit…" })).toBeTruthy();
  });

  test("says when its page can't be read, and leaves out a line it has no field for", async () => {
    win.routes["GET /item"] = () => [400, { error: "no record" }];
    await open();
    expect(await within(column()).findByText("no record")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Edit…" }));
    expect(within(column()).queryByRole("textbox", { name: "One line" })).toBeNull();
    fireEvent.click(within(column()).getByRole("button", { name: "Done" }));
  });

  test("looks after its host: checks it and fills in its record", async () => {
    await open();
    // Fill in, for the album's places and times, sits beside them.
    expect(await within(column()).findByRole("button", { name: "Fill in" })).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Check the host" }));
    expect(await within(column()).findByText("1 files missing on R2.")).toBeTruthy();
    expect(within(column()).getByText("no git")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Done" }));
    win.routes["POST /hosts/check"] = () => [
      200,
      { id: "c9", title: "Check", dev: false, check: { host: "R2", missing: [], strays: ["s"] } },
    ];
    fireEvent.click(within(column()).getByRole("button", { name: "Check the host" }));
    expect(await within(column()).findByText("Every file is on the host.")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Delete 1 strays" }));
    await waitFor(() => expect(ran(win.calls, "c9")).toBe(true));
    fireEvent.click(within(column()).getByRole("button", { name: "Fill in the record" }));
    expect(await within(column()).findByText("01 a.jpg: pin")).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Fill them in" }));
    await waitFor(() => expect(ran(win.calls, "c10")).toBe(true));
    win.routes["POST /hosts/fill"] = () => [
      200,
      { id: "c10", title: "Fill", dev: false, filled: { items: [] } },
    ];
    fireEvent.click(within(column()).getByRole("button", { name: "Fill in the record" }));
    expect(
      await within(column()).findByText("Its record has its previews, pins and licenses."),
    ).toBeTruthy();
    fireEvent.click(within(column()).getByRole("button", { name: "Done" }));
    win.routes["POST /hosts/fill"] = () => [400, { error: "no host" }];
    fireEvent.click(within(column()).getByRole("button", { name: "Fill in the record" }));
    expect(await within(column()).findByText("no host")).toBeTruthy();
  });

  test("is deleted from its foot", async () => {
    await open();
    fireEvent.click(within(column()).getByRole("button", { name: "Delete…" }));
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
    fireEvent.click(await within(picker()).findByRole("button", { name: "More for Antarctica" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
    const rename = screen.getByRole("dialog", { name: "Rename Antarctica" });
    fireEvent.change(within(rename).getByRole("textbox", { name: "Short name" }), {
      target: { value: "ice" },
    });
    fireEvent.click(within(rename).getByRole("button", { name: "Look first" }));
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

  test("folded, the rail shows the cover, Sync and how many pictures need you", async () => {
    await open();
    press("[");
    const rail = document.querySelector(".album-rail") as HTMLElement;
    const cover = rail.querySelector("img") as HTMLImageElement;
    expect(cover.getAttribute("alt")).toBe("Antarctica");
    expect(rail.querySelector(".attention")?.textContent).toBe("1");
    expect(within(rail).getByRole("button", { name: "Sync" }).getAttribute("title")).toBe(
      "1 to send · 1 to update",
    );
    fireEvent.error(cover);
    expect(cover.hidden).toBe(true);
  });
});

describe("a client gallery", { tags: ["smoke"] }, () => {
  test("lists, makes, copies and revokes its links", async () => {
    await open("studio/clients/lee");
    const links = await screen.findByRole("form", { name: "New link" });
    expect(await within(column()).findByText("for Lee")).toBeTruthy();
    expect(await within(column()).findByText(/, 1 shared/)).toBeTruthy();
    expect(within(column()).queryByRole("button", { name: "Edit…" })).toBeNull();
    expect(within(column()).queryByRole("button", { name: "Fill in the record" })).toBeNull();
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

describe("a Local only folder", { tags: ["smoke"] }, () => {
  test("becomes an album, or joins one", async () => {
    const store = await open("/pics/loose");
    expect(await within(column()).findByRole("button", { name: "loose" })).toBeTruthy();
    expect(within(column()).queryByRole("button", { name: "Sync" })).toBeNull();
    expect(within(column()).getByRole("button", { name: "Forget this folder…" })).toBeTruthy();
    // Its pictures can be filled in, but it has no host to look after.
    expect(within(column()).getByRole("button", { name: "Fill in" })).toBeTruthy();
    expect(within(column()).queryByRole("button", { name: "Check the host" })).toBeNull();
    fireEvent.click(within(column()).getByRole("button", { name: "Make an album from it…" }));
    const dialog = screen.getByRole("dialog", { name: "New" });
    expect((within(dialog).getByRole("textbox", { name: "Title" }) as HTMLInputElement).value).toBe(
      "loose",
    );
    expect(within(dialog).getByText("loose")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Look first" }));
    await within(dialog).findByRole("button", { name: "Make it" });
    expect(sent("/albums/new")).toMatchObject({ folders: [{ path: "/pics/loose" }] });
    dialog.dispatchEvent(new Event("close"));

    const attach = within(column()).getByRole("form", { name: "Attach to an album" });
    const go = within(attach).getByRole("button", { name: "Attach" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(await within(attach).findByRole("combobox"), { target: { value: ANT } });
    fireEvent.click(go);
    await waitFor(() => expect(store.get().album).toBe(ANT));
    expect(sent("/local")).toMatchObject({
      local: { albums: { [ANT]: [{}, {}, { path: "/pics/loose", skip: [] }] }, loose: [] },
    });
    expect(await screen.findByText(`loose feeds ${ANT}`)).toBeTruthy();
  });

  test("says when it can't join", async () => {
    win.routes["PUT /local"] = () => [400, { error: "changed since" }];
    await open("/pics/loose");
    const attach = await within(column()).findByRole("form", { name: "Attach to an album" });
    fireEvent.change(await within(attach).findByRole("combobox"), { target: { value: ANT } });
    fireEvent.click(within(attach).getByRole("button", { name: "Attach" }));
    expect(await within(column()).findByText("changed since")).toBeTruthy();
  });
});
