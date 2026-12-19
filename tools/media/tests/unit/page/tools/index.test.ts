// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Settings, from the top bar: location history, where writes go, the site's storage, and the
// library's lists (Tags, People and releases, Import faces from Lightroom), each a page inside it.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { OPEN_SETTINGS } from "../../../../src/page/tools/index.tsx";
import { ANT } from "../../../helpers/page.ts";
import {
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

/** Opens Settings, then one of its library pages when named, and gives the panel. */
const tool = (name = "Settings"): HTMLElement => {
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const panel = screen.getByRole("dialog", { name: "Settings" });
  if (name !== "Settings") fireEvent.click(within(panel).getByRole("button", { name }));
  return panel;
};

/** Asks for Settings as the map does, and says whether no one took it. */
const ask = (detail?: object): boolean =>
  globalThis.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail, cancelable: true }));

/** A kept cloud preview's run, as the server answers it. */
const ran = (id: string): boolean => win.calls.some((c) => c.path === `/cloud/${id}/run`);

describe("Settings", { tags: ["smoke"] }, () => {
  test("opens the library's pages inside it, with a way back, and holds the window's keys", async () => {
    win.routes["GET /tags"] = () => [200, TAGS];
    win.routes["GET /faces"] = () => [200, []];
    await open();
    expect(screen.queryByRole("button", { name: "Tools" })).toBeNull();
    let panel = tool("Tags");
    expect(within(panel).getByRole("heading", { name: "Tags" })).toBeTruthy();
    // While a panel is open, Esc is the panel's: it doesn't also clear the selection.
    fireEvent.click(tile("a.jpg"));
    press("Escape");
    expect(pressed()).toEqual(["a.jpg"]);
    for (const name of ["People and releases", "Import faces from Lightroom"]) {
      fireEvent.click(within(panel).getByRole("button", { name: "← Settings" }));
      // Each action in the list says more in a line of its own.
      const row = within(panel).getByRole("button", { name });
      expect(row.getAttribute("aria-describedby")).toBeTruthy();
      fireEvent.click(row);
      expect(within(panel).getByRole("heading", { name })).toBeTruthy();
    }
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    // Keyboard shortcuts closes Settings and shows them.
    panel = tool();
    fireEvent.click(within(panel).getByRole("button", { name: "Keyboard shortcuts" }));
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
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
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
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
    const blocked = within(people).getByText("Can't go public, no release").closest(".listed");
    expect(within(blocked as HTMLElement).getByText("b.jpg")).toBeTruthy();
    fireEvent.click(within(people).getByRole("button", { name: "Show Ben" }));
    expect(store.get().filter.tags).toEqual(["who|Ben"]);
    fireEvent.click(within(people).getByRole("button", { name: "Close" }));
    win.routes["GET /tags"] = () => [200, { ...TAGS, people: [] }];
  });

  test("lists the first few pictures that can't go public, and the rest when asked", async () => {
    const blocked = Array.from({ length: 10 }, (_, i) => `/pics/trip/p${i}.jpg`);
    win.routes["GET /tags"] = () => [
      200,
      { ...TAGS, people: [{ who: "Ben", pictures: 10, released: 0, blocked }] },
    ];
    await open();
    const people = tool("People and releases");
    const list = (await within(people).findByText("Can't go public, no release")).closest(
      ".listed",
    ) as HTMLElement;
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(list).getByRole("button", { name: "Show all 10" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
  });

  test("says when no one is tagged", async () => {
    win.routes["GET /tags"] = () => [200, { ...TAGS, people: [] }];
    await open();
    const people = tool("People and releases");
    expect(await within(people).findByText("No one is tagged yet.")).toBeTruthy();
  });
});

describe("Storage", { tags: ["smoke"] }, () => {
  test("verifies uploads, deletes old copies and repairs site data, each previewed first", async () => {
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
    const panel = tool();
    const storage = within(panel).getByRole("region", { name: "Storage" });
    const button = (name: string): HTMLElement => within(storage).getByRole("button", { name });
    // Each action's help line is its description.
    const verify = button("Verify uploads");
    expect(
      document.getElementById(verify.getAttribute("aria-describedby") as string)?.textContent,
    ).toMatch(/^Checks that every album's files are on the site's storage/);
    fireEvent.click(verify);
    expect(
      await within(storage).findByText("Checked 3 items on R2: 1 file missing, 1 leftover file."),
    ).toBeTruthy();
    expect(within(storage).getByText("no git here")).toBeTruthy();
    // The result shows under the action asked, and takes the focus, so it is seen and read first.
    const shown = verify.closest(".action-row")?.querySelector(".asked");
    expect(shown).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(shown));
    expect(within(storage).getByText(`${ANT}: a.jpg`)).toBeTruthy();
    // With a doubt about the storage, leftover files aren't deleted: there is only Done.
    fireEvent.click(button("Done"));

    fireEvent.click(button("Delete old copies"));
    expect(await within(storage).findByText("No old copies to delete.")).toBeTruthy();
    fireEvent.click(button("Done"));
    win.routes["POST /hosts/clean"] = () => [
      200,
      {
        id: "c6",
        title: "Clean up",
        cleaned: { host: "R2", old: ["a", "b"], deleted: 0, unknown: "maybe" },
      },
    ];
    fireEvent.click(button("Delete old copies"));
    expect(await within(storage).findByText(/^2 old copies no release has used/)).toBeTruthy();
    fireEvent.click(within(storage).getByRole("button", { name: "Delete 2 copies" }));
    await waitFor(() => expect(ran("c6")).toBe(true));
    expect(await screen.findByText("Old copies deleted")).toBeTruthy();

    fireEvent.click(button("Repair site data"));
    expect(await within(storage).findByText(`${ANT}: 01 a.jpg: pin`)).toBeTruthy();
    expect(within(storage).getByText("This writes to the albums' site records.")).toBeTruthy();
    fireEvent.click(button("Repair 1 item"));
    await waitFor(() => expect(ran("c7")).toBe(true));
    win.routes["POST /hosts/fill"] = () => [
      200,
      { id: "c7", title: "Fill in", filled: { items: [] } },
    ];
    fireEvent.click(button("Repair site data"));
    expect(
      await within(storage).findByText(
        "Every site record has its previews, map pins and licenses.",
      ),
    ).toBeTruthy();
    fireEvent.click(button("Done"));

    win.routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: {
          host: "R2",
          checked: 1,
          missing: [],
          strays: ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"],
          deleted: 0,
        },
      },
    ];
    win.routes["POST /cloud/c5/run"] = () => [400, { error: "the storage changed" }];
    fireEvent.click(button("Verify uploads"));
    expect(
      await within(storage).findByText(/^Deleting removes them from the site's storage/),
    ).toBeTruthy();
    // A long list shows its first lines, and all of them when asked.
    expect(within(storage).queryByText("s7")).toBeNull();
    fireEvent.click(within(storage).getByRole("button", { name: "Show all 8" }));
    expect(within(storage).getByText("s8")).toBeTruthy();
    expect(within(storage).queryByRole("button", { name: "Show all 8" })).toBeNull();
    fireEvent.click(within(storage).getByRole("button", { name: "Delete 8 leftover files" }));
    expect(await within(storage).findByText("the storage changed")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    win.routes["POST /hosts/check"] = () => [500, { error: "no storage" }];
    fireEvent.click(button("Verify uploads"));
    expect(await within(storage).findByText("no storage")).toBeTruthy();
  });

  test("waits while writes go to Dev: the site's storage has no dev copy", async () => {
    win.routes["GET /mode"] = () => [200, { dev: true }];
    await open();
    const storage = within(tool()).getByRole("region", { name: "Storage" });
    expect(await within(storage).findByText(/These work on the production site only/)).toBeTruthy();
    for (const name of ["Verify uploads", "Delete old copies", "Repair site data"])
      expect(within(storage).getByRole("button", { name })).toHaveProperty("disabled", true);
  });
});

/** The settings file, as the stand-in server keeps it, with its stamp. */
const keepLocal = (timeline: string[]) => {
  const kept = { local: { albums: {}, timeline }, stamp: 1 };
  win.routes["GET /local"] = () => [200, { local: kept.local, stamp: `s${kept.stamp}` }];
  win.routes["PUT /local"] = ({ body }) => {
    const put = body as { local: typeof kept.local; stamp: string };
    if (put.stamp !== `s${kept.stamp}`)
      return [400, { error: "the local settings changed since they were read: look again" }];
    kept.local = put.local;
    kept.stamp += 1;
    return [200, { local: kept.local, stamp: `s${kept.stamp}` }];
  };
  // What each file holds follows the settings.
  win.routes["GET /timeline"] = () => [
    200,
    {
      picker: true,
      files: kept.local.timeline.map((path) =>
        path.endsWith(".gpx")
          ? { path, name: path.slice(path.lastIndexOf("/") + 1), problem: "it has no timed points" }
          : {
              path,
              name: path.slice(path.lastIndexOf("/") + 1),
              points: path.includes("one") ? 1 : 412_330,
              from: Date.UTC(2019, 2, 10),
              to: path.includes("one") ? Date.UTC(2019, 2, 12) : Date.UTC(2026, 11, 1),
            },
      ),
    },
  ];
  return kept;
};

describe("location history", { tags: ["smoke"] }, () => {
  test("chooses, replaces and removes files with the Mac's picker, saying what each holds", async () => {
    const kept = keepLocal(["/data/Timeline.json", "/data/walk.gpx"]);
    const picks = ["/data/one.json", "/data/Timeline.json", undefined, "/data/new.json"];
    win.routes["POST /timeline/pick"] = () => {
      const path = picks.shift();
      return [200, path === undefined ? {} : { path }];
    };
    await open();
    const history = within(tool()).getByRole("region", { name: "Location history" });
    expect(await within(history).findByText("Mar 2019 to Dec 2026 · 412,330 points")).toBeTruthy();
    expect(within(history).getByText("Can't be read: it has no timed points")).toBeTruthy();
    // Replace puts the file chosen in the old one's place.
    fireEvent.click(within(history).getByRole("button", { name: "Replace walk.gpx" }));
    await waitFor(() =>
      expect(kept.local.timeline).toEqual(["/data/Timeline.json", "/data/one.json"]),
    );
    expect(await within(history).findByText("Mar 2019 · 1 point")).toBeTruthy();
    // A file already listed is listed once.
    fireEvent.click(within(history).getByRole("button", { name: "Add another file…" }));
    await waitFor(() =>
      expect(kept.local.timeline).toEqual(["/data/one.json", "/data/Timeline.json"]),
    );
    // A cancelled picker changes nothing.
    fireEvent.click(within(history).getByRole("button", { name: "Replace one.json" }));
    await waitFor(() => expect(read("/timeline/pick")).toBe(3));
    expect(kept.stamp).toBe(3);
    fireEvent.click(within(history).getByRole("button", { name: "Remove Timeline.json" }));
    await waitFor(() => expect(kept.local.timeline).toEqual(["/data/one.json"]));
    fireEvent.click(within(history).getByRole("button", { name: "Remove one.json" }));
    await waitFor(() => expect(kept.local.timeline).toEqual([]));
    fireEvent.click(await within(history).findByRole("button", { name: "Choose a file…" }));
    await waitFor(() => expect(kept.local.timeline).toEqual(["/data/new.json"]));
    // Settings changed elsewhere since they were read are refused, and say so.
    kept.stamp += 5;
    fireEvent.click(await within(history).findByRole("button", { name: "Remove new.json" }));
    expect(
      await within(history).findByText(
        "the local settings changed since they were read: look again",
      ),
    ).toBeTruthy();
  });

  test("tells files of the same name apart by their folders", async () => {
    keepLocal(["/a/Timeline.json", "/Timeline.json", "/b/walk.gpx"]);
    await open();
    const history = within(tool()).getByRole("region", { name: "Location history" });
    expect(await within(history).findByText("Timeline.json (a)")).toBeTruthy();
    expect(within(history).getByText("Timeline.json (/)")).toBeTruthy();
    expect(within(history).getByText("walk.gpx")).toBeTruthy();
    expect(within(history).getByRole("button", { name: "Remove Timeline.json (a)" })).toBeTruthy();
  });

  test("opens at Location history when another part of the window asks for it", async () => {
    keepLocal([]);
    await open();
    let unheard = true;
    act(() => {
      unheard = ask({ section: "location-history" });
    });
    expect(unheard).toBe(false);
    const panel = screen.getByRole("dialog", { name: "Settings" });
    const heading = within(panel).getByRole("heading", { name: "Location history" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    // With no section, Settings opens at its top.
    act(() => {
      unheard = ask();
    });
    expect(unheard).toBe(false);
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });

  test("takes a typed path where there is no picker, and says what it can't read", async () => {
    const kept = keepLocal([]);
    const files = win.routes["GET /timeline"] as NonNullable<(typeof win.routes)[string]>;
    win.routes["GET /timeline"] = async (call) => {
      const [status, body] = await files(call);
      return [status, { ...(body as object), picker: false }];
    };
    await open();
    const history = within(tool()).getByRole("region", { name: "Location history" });
    const box = await within(history).findByRole("textbox", { name: "File path" });
    // Nothing typed adds nothing.
    fireEvent.click(within(history).getByRole("button", { name: "Add file" }));
    fireEvent.change(box, { target: { value: " ~/Downloads/Timeline.json " } });
    fireEvent.click(within(history).getByRole("button", { name: "Add file" }));
    await waitFor(() => expect(kept.local.timeline).toEqual(["~/Downloads/Timeline.json"]));
    await waitFor(() => expect((box as HTMLInputElement).value).toBe(""));
    expect(within(history).queryByRole("button", { name: /^Replace/ })).toBeNull();
    // A path that can't be saved stays in the box.
    kept.stamp += 5;
    fireEvent.change(box, { target: { value: "/x.json" } });
    fireEvent.click(within(history).getByRole("button", { name: "Add file" }));
    expect(await within(history).findByText(/changed since they were read/)).toBeTruthy();
    expect((box as HTMLInputElement).value).toBe("/x.json");
  });

  test("says when the files or the settings can't be read", async () => {
    win.routes["GET /timeline"] = () => [500, { error: "the settings file is empty" }];
    win.routes["GET /local"] = () => [400, { error: "settings.yaml: the file is empty" }];
    await open();
    const history = within(tool()).getByRole("region", { name: "Location history" });
    expect(within(history).getByText("Reading your location history…")).toBeTruthy();
    expect(await within(history).findByText("the settings file is empty")).toBeTruthy();
  });
});

describe("writes go to", { tags: ["smoke"] }, () => {
  test("Production or Dev, sent at once", async () => {
    await open();
    const writes = within(tool()).getByRole("radiogroup", { name: "Writes go to" });
    const dev = await within(writes).findByRole("radio", { name: "Dev" });
    await waitFor(() => expect(dev).toHaveProperty("disabled", false));
    expect(within(writes).getByRole("radio", { name: "Production" })).toHaveProperty(
      "checked",
      true,
    );
    fireEvent.click(dev);
    await waitFor(() => expect(dev).toHaveProperty("checked", true));
    expect(sent(true)).toBe(true);
    fireEvent.click(within(writes).getByRole("radio", { name: "Production" }));
    await waitFor(() => expect(sent(false)).toBe(true));
    win.routes["PUT /dev"] = () => [500, { error: "can't switch" }];
    fireEvent.click(await within(writes).findByRole("radio", { name: "Dev" }));
    expect(await screen.findByText("can't switch")).toBeTruthy();
  });
});
