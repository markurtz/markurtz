// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Tools menu: Tags, People and releases, Faces, Host upkeep and Settings, each in its drawer.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { ANT } from "../../../helpers/page.ts";
import {
  menu,
  open,
  press,
  pressed,
  read,
  tile,
  undoPreview,
  useWindow,
  win,
} from "../../../helpers/window.ts";

useWindow();

/** The library's tags, as the server gives them. */
const TAGS = {
  who: [
    { tag: "Family", pictures: 2 },
    { tag: "Family|Ana", pictures: 2 },
  ],
  what: [{ tag: "penguin", pictures: 1 }],
  scene: [],
  keywords: [{ tag: "trip", pictures: 3 }],
  people: [
    { who: "Family|Ana", pictures: 2, released: 1, blocked: ["/pics/trip/b.jpg"] },
    { who: "Ben", pictures: 1, released: 1, blocked: [] },
  ],
};

/** Whether the page asked for dev (or production). */
const sent = (dev: boolean): boolean =>
  win.calls.some((c) => c.path === "/dev" && (c.body as { dev: boolean }).dev === dev);

/** Opens a tool from the menu, and gives its drawer. */
const tool = (name: string): HTMLElement => {
  fireEvent.click(within(menu()).getByRole("menuitem", { name }));
  return screen.getByRole("dialog", { name });
};

/** A kept cloud preview's run, as the server answers it. */
const ran = (id: string): boolean => win.calls.some((c) => c.path === `/cloud/${id}/run`);

describe("the Tools menu", { tags: ["smoke"] }, () => {
  test("opens each tool in a drawer, which holds the window's keys", async () => {
    win.routes["GET /tags"] = () => [200, TAGS];
    win.routes["GET /faces"] = () => [200, []];
    win.routes["GET /local"] = () => [
      200,
      { local: { albums: {}, loose: [], timeline: [] }, stamp: "s1" },
    ];
    await open();
    const tags = tool("Tags");
    // While a drawer is open, Esc is the drawer's: it doesn't also clear the selection.
    fireEvent.click(tile("a.jpg"));
    press("Escape");
    expect(pressed()).toEqual(["a.jpg"]);
    fireEvent.click(within(tags).getByRole("button", { name: "Close" }));
    for (const name of ["People and releases", "Faces", "Host upkeep", "Settings"]) {
      const drawer = tool(name);
      fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog", { name })).toBeNull();
    }
    // A second press closes the menu unused.
    menu();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("the Tags tool", { tags: ["smoke"] }, () => {
  test("shows the tag tree, a tag's pictures, and renames, merges and retires", async () => {
    win.routes["GET /tags"] = () => [200, TAGS];
    win.routes["POST /tags/change"] = ({ body }) => [
      200,
      undoPreview("T1", `Change ${(body as { verb: string }).verb}`),
    ];
    const store = await open();
    let tags = tool("Tags");
    expect(await within(tags).findByText("Plain keywords: trip (3)")).toBeTruthy();
    expect(within(tags).getByText("None yet.")).toBeTruthy();
    // A tag sits under the levels above it.
    const ana = within(tags).getByRole("checkbox", { name: "Ana" });
    expect((ana.closest("li") as HTMLElement).style.paddingInlineStart).toBe("1.1rem");
    fireEvent.click(within(tags).getByRole("button", { name: "Show Family|Ana: 2" }));
    expect(store.get().filter.tags).toEqual(["who|Family|Ana"]);

    fireEvent.click(ana);
    fireEvent.change(within(tags).getByRole("textbox", { name: "New name" }), {
      target: { value: "Family|Anna" },
    });
    fireEvent.click(within(tags).getByRole("button", { name: "Rename" }));
    expect(await screen.findByRole("dialog", { name: "Change rename" })).toBeTruthy();
    expect(win.calls.at(-1)?.body).toEqual({
      verb: "rename",
      tags: ["who|Family|Ana"],
      into: "Family|Anna",
    });
    expect(screen.queryByRole("dialog", { name: "Tags" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    tags = tool("Tags");
    fireEvent.click(await within(tags).findByRole("checkbox", { name: "Ana" }));
    fireEvent.click(within(tags).getByRole("checkbox", { name: "penguin" }));
    expect(within(tags).queryByRole("button", { name: "Rename" })).toBeNull();
    fireEvent.click(within(tags).getByRole("checkbox", { name: "penguin" }));
    fireEvent.click(within(tags).getByRole("checkbox", { name: "Family" }));
    fireEvent.click(within(tags).getByRole("button", { name: "Retire" }));
    await screen.findByRole("dialog", { name: "Change retire" });
    expect(win.calls.at(-1)?.body).toEqual({
      verb: "retire",
      tags: ["who|Family|Ana", "who|Family"],
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    win.routes["POST /tags/change"] = () => [400, { error: "no tag who|Nope" }];
    tags = tool("Tags");
    fireEvent.click(await within(tags).findByRole("checkbox", { name: "Family" }));
    fireEvent.click(within(tags).getByRole("checkbox", { name: "Ana" }));
    fireEvent.click(within(tags).getByRole("button", { name: "Merge" }));
    expect(await within(tags).findByText("no tag who|Nope")).toBeTruthy();
  });

  test("says what it can't read", async () => {
    win.routes["GET /tags"] = () => [500, { error: "exiftool stopped" }];
    await open();
    const tags = tool("Tags");
    expect(within(tags).getByText("Reading the library's tags…")).toBeTruthy();
    expect(await within(tags).findByText("exiftool stopped")).toBeTruthy();
    fireEvent.click(within(tags).getByRole("button", { name: "Close" }));
    const people = tool("People and releases");
    expect(await within(people).findByText("exiftool stopped")).toBeTruthy();
  });
});

describe("the People and releases tool", { tags: ["smoke"] }, () => {
  test("lists everyone, their releases, and what can't go public", async () => {
    win.routes["GET /tags"] = () => [200, TAGS];
    const store = await open();
    const people = tool("People and releases");
    expect(await within(people).findByText("1 of 2 released")).toBeTruthy();
    expect(within(people).getByText("Can't go public: b.jpg")).toBeTruthy();
    fireEvent.click(within(people).getByRole("button", { name: "Show Ben" }));
    expect(store.get().filter.tags).toEqual(["who|Ben"]);
    fireEvent.click(within(people).getByRole("button", { name: "Close" }));
    win.routes["GET /tags"] = () => [200, { ...TAGS, people: [] }];
  });

  test("says when no one is tagged", async () => {
    win.routes["GET /tags"] = () => [200, { ...TAGS, people: [] }];
    await open();
    const people = tool("People and releases");
    expect(await within(people).findByText("No one is tagged yet.")).toBeTruthy();
  });
});

describe("the Host upkeep tool", { tags: ["smoke"] }, () => {
  test("checks, cleans up and fills in, each previewed first", async () => {
    win.routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: {
          host: "R2",
          checked: 3,
          missing: [{ path: ANT, name: "a.jpg" }],
          strays: ["s1"],
          unknown: "no git here",
          deleted: 0,
        },
      },
    ];
    win.routes["POST /hosts/clean"] = () => [
      200,
      { id: "c6", title: "Clean up", cleaned: { host: "R2", old: [], deleted: 0 } },
    ];
    win.routes["POST /hosts/fill"] = () => [
      200,
      { id: "c7", title: "Fill in", filled: { items: [{ path: ANT, added: ["01 a.jpg: pin"] }] } },
    ];
    for (const id of ["c5", "c6", "c7"])
      win.routes[`POST /cloud/${id}/run`] = () => [200, { title: id, done: {} }];
    await open();
    const hosts = tool("Host upkeep");
    const button = (name: string): HTMLElement => within(hosts).getByRole("button", { name });
    fireEvent.click(button("Check the host"));
    expect(
      await within(hosts).findByText("3 items on R2: 1 files missing, 1 strays."),
    ).toBeTruthy();
    expect(within(hosts).getByText("no git here")).toBeTruthy();
    expect(within(hosts).getByText(`${ANT}: a.jpg`)).toBeTruthy();
    // With a doubt about the host, strays aren't deleted: there is only Done.
    fireEvent.click(button("Done"));

    fireEvent.click(button("Clean up"));
    expect(await within(hosts).findByText("Nothing to clean up.")).toBeTruthy();
    fireEvent.click(button("Done"));
    win.routes["POST /hosts/clean"] = () => [
      200,
      {
        id: "c6",
        title: "Clean up",
        cleaned: { host: "R2", old: ["a", "b"], deleted: 0, unknown: "maybe" },
      },
    ];
    fireEvent.click(button("Clean up"));
    fireEvent.click(await within(hosts).findByRole("button", { name: "Delete 2 copies" }));
    await waitFor(() => expect(ran("c6")).toBe(true));
    expect(await screen.findByText("Host cleaned up")).toBeTruthy();

    fireEvent.click(button("Fill in records"));
    expect(await within(hosts).findByText(`${ANT} 01 a.jpg: pin`)).toBeTruthy();
    fireEvent.click(button("Fill them in"));
    await waitFor(() => expect(ran("c7")).toBe(true));
    win.routes["POST /hosts/fill"] = () => [
      200,
      { id: "c7", title: "Fill in", filled: { items: [] } },
    ];
    fireEvent.click(button("Fill in records"));
    expect(
      await within(hosts).findByText("Every record has its previews, pins and licenses."),
    ).toBeTruthy();
    fireEvent.click(button("Done"));

    win.routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: { host: "R2", checked: 1, missing: [], strays: ["s"], deleted: 0 },
      },
    ];
    win.routes["POST /cloud/c5/run"] = () => [400, { error: "the host changed" }];
    fireEvent.click(button("Check the host"));
    fireEvent.click(await within(hosts).findByRole("button", { name: "Delete 1 strays" }));
    expect(await within(hosts).findByText("the host changed")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    win.routes["POST /hosts/check"] = () => [500, { error: "no host" }];
    fireEvent.click(button("Check the host"));
    expect(await within(hosts).findByText("no host")).toBeTruthy();
  });
});

describe("the Settings tool", { tags: ["smoke"] }, () => {
  test("adds and takes out Timeline files and Local only folders, and picks the host", async () => {
    let local = { albums: {}, loose: ["/pics/loose"], timeline: ["/data/Timeline.json"] };
    let stamp = 1;
    win.routes["GET /local"] = () => [200, { local, stamp: `s${stamp}` }];
    win.routes["PUT /local"] = ({ body }) => {
      const put = body as { local: typeof local; stamp: string };
      if (put.stamp !== `s${stamp}`)
        return [400, { error: "the local settings changed since they were read: look again" }];
      local = put.local;
      stamp += 1;
      return [200, { local, stamp: `s${stamp}` }];
    };
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/pics/new", "/pics/loose"] }];
    await open();
    const settings = tool("Settings");
    expect(within(settings).getByText("Reading the settings…")).toBeTruthy();
    expect(await within(settings).findByText("Timeline.json")).toBeTruthy();
    fireEvent.change(within(settings).getByRole("textbox", { name: "Timeline file" }), {
      target: { value: " ~/Downloads/Timeline 2.json " },
    });
    fireEvent.click(within(settings).getAllByRole("button", { name: "Add" })[0] as HTMLElement);
    await waitFor(() =>
      expect(local.timeline).toEqual(["/data/Timeline.json", "~/Downloads/Timeline 2.json"]),
    );
    fireEvent.click(within(settings).getByRole("button", { name: "Take out /data/Timeline.json" }));
    await waitFor(() => expect(local.timeline).toEqual(["~/Downloads/Timeline 2.json"]));
    // Nothing typed adds nothing.
    fireEvent.click(within(settings).getAllByRole("button", { name: "Add" })[1] as HTMLElement);
    fireEvent.change(within(settings).getByRole("textbox", { name: "Folder" }), {
      target: { value: "/pics/other" },
    });
    fireEvent.click(within(settings).getAllByRole("button", { name: "Add" })[1] as HTMLElement);
    await waitFor(() => expect(local.loose).toEqual(["/pics/loose", "/pics/other"]));
    fireEvent.click(within(settings).getByRole("button", { name: "Choose folders…" }));
    await waitFor(() => expect(local.loose).toEqual(["/pics/loose", "/pics/other", "/pics/new"]));
    fireEvent.click(within(settings).getByRole("button", { name: "Take out /pics/other" }));
    await waitFor(() => expect(local.loose).toEqual(["/pics/loose", "/pics/new"]));

    fireEvent.click(within(settings).getByRole("radio", { name: "Dev" }));
    await waitFor(() => expect(sent(true)).toBe(true));
    await waitFor(() =>
      expect(within(settings).getByRole("radio", { name: "Dev" })).toHaveProperty("checked", true),
    );
    fireEvent.click(within(settings).getByRole("radio", { name: "Production" }));
    await waitFor(() => expect(sent(false)).toBe(true));

    // Settings changed elsewhere since they were read are refused, and say so.
    stamp += 5;
    fireEvent.click(within(settings).getByRole("button", { name: "Take out /pics/new" }));
    expect(
      await within(settings).findByText(
        "the local settings changed since they were read: look again",
      ),
    ).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [
      400,
      { error: "choosing a folder needs macOS: paste its path" },
    ];
    fireEvent.click(within(settings).getByRole("button", { name: "Choose folders…" }));
    expect(
      await within(settings).findByText("choosing a folder needs macOS: paste its path"),
    ).toBeTruthy();
    win.routes["POST /pick-folders"] = () => [200, { paths: [] }];
    fireEvent.click(within(settings).getByRole("button", { name: "Choose folders…" }));
    await waitFor(() => expect(read("/pick-folders")).toBe(3));
  });

  test("says when the settings can't be read", async () => {
    win.routes["GET /local"] = () => [400, { error: "settings.yaml: the file is empty" }];
    await open();
    const settings = tool("Settings");
    expect(await within(settings).findByText("settings.yaml: the file is empty")).toBeTruthy();
  });
});
