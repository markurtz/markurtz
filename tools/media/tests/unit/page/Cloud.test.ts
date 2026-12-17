// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The cloud panel against a stand-in server: sending a folder, an item's page and a gallery's
// links, and the hosts' upkeep, each previewed and then run.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CloudPanel } from "../../../src/page/Cloud.tsx";
import {
  type Call,
  fakeBrowser,
  libraryRoutes,
  type Routes,
  show,
  tidyPage,
} from "../../helpers/page.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee";

let routes: Routes;
let calls: Call[];
let tell: ReturnType<typeof vi.fn<(toast: { text: string }) => void>>;

/** A send's preview: an album the run makes, with what stays, and a gallery. */
const sendPlan = {
  id: "c1",
  title: "Send /pics/trip",
  dev: false,
  plan: {
    host: "local (public/media)",
    items: [
      {
        kind: "item",
        path: ANT,
        folder: "/pics/trip",
        makes: ANT,
        rule: "3+ stars, not private",
        steps: [
          { outcome: "new", n: 1, name: "a.jpg" },
          { outcome: "renamed", n: 2, name: "b2.jpg", was: "b.jpg" },
        ],
        counts: { new: 1, renamed: 1 },
        leftOut: 0,
        notPassing: [],
        kept: ["c.heic: export it as a JPEG"],
        gaps: { "d.jpg": ["alt text"] },
        unreleased: { "e.jpg": ["Alex"] },
        newTags: ["what|ice"],
        newGear: ["Canon EOS R5"],
        albumFacts: {},
      },
      {
        kind: "gallery",
        path: LEE,
        folder: "/pics/lee",
        host: "local",
        dev: false,
        rule: "every file",
        steps: [],
        counts: {},
        kept: [],
        details: false,
        zip: false,
        todo: false,
      },
    ],
  },
};

const item = (draft: boolean) => ({
  item: {
    path: ANT,
    kind: "album",
    files: [
      { n: 1, name: "a.jpg", draft: true },
      { n: 2, name: "b.jpg" },
    ],
    ...(draft ? { draft: true } : {}),
  },
  history: [
    { at: "2026-12-17T10:00:00Z", command: "media app: sync", notes: ["2 new"] },
    { at: "2026-12-16T10:00:00Z", command: "media app: set" },
  ],
});

beforeEach(() => {
  routes = {
    ...libraryRoutes(),
    "GET /awaiting": () => [200, [ANT]],
    "POST /sync/preview": () => [200, sendPlan],
    "POST /cloud/c1/run": () => [200, { title: "Send", done: [] }],
    "GET /item": ({ query }) =>
      query["path"] === ANT ? [200, item(false)] : [400, { error: "no record" }],
    "POST /items/switch": () => [200, { id: "c2", title: "Make a draft of x", changed: {} }],
    "POST /items/remove-files": () => [200, { id: "c3", title: "Remove a.jpg", removed: {} }],
    "POST /items/remove": ({ body }) => [
      200,
      {
        id: "c4",
        title: "Delete",
        removed: {
          path: (body as { path: string }).path,
          files: ["src/content/media/x.yaml"],
          hosted: 2,
          links: ["l1"],
        },
      },
    ],
    "POST /hosts/check": () => [
      200,
      {
        id: "c5",
        title: "Check the host",
        check: {
          host: "R2",
          checked: 3,
          missing: [{ path: ANT, name: "a.jpg", keys: ["k"] }],
          strays: ["old/x.webp"],
          unknown: "no git here",
          deleted: 0,
        },
      },
    ],
    "POST /hosts/clean": () => [
      200,
      {
        id: "c6",
        title: "Clean up",
        cleaned: { host: "R2", old: [], unknown: "no git", deleted: 0 },
      },
    ],
    "POST /hosts/fill": () => [
      200,
      { id: "c7", title: "Fill in", filled: { items: [{ path: ANT, added: ["01 a.jpg: pin"] }] } },
    ],
    "GET /links": () => [
      200,
      [
        {
          gallery: "lee",
          id: "l1",
          download: true,
          made: "2026-12-10T00:00:00Z",
          state: "live",
          note: "for Lee",
          url: "http://x/#t",
          shares: [{ id: "s", download: false, photos: 2, made: "x" }],
        },
        {
          gallery: "lee",
          id: "l2",
          download: false,
          made: "2026-12-01T00:00:00Z",
          state: "revoked",
          shares: [],
        },
      ],
    ],
    "POST /links/new": () => [200, { id: "c8", title: "New link", link: { id: "" } }],
    "POST /links/revoke": () => [200, { id: "c9", title: "Revoke", dev: true }],
    "POST /folders/settings": () => [200, { id: "c10", title: "Settings", dev: false }],
    "POST /items/set": () => [
      200,
      { id: "c11", title: "Change", dev: false, changed: { notes: ["title: Ice"] } },
    ],
    "GET /items/kinds": () => [200, ["album", "project"]],
    "POST /items/new": ({ body }) => [
      200,
      {
        id: "c12",
        title: "New",
        dev: false,
        made: { path: `studio/albums/${(body as { title?: string }).title ?? "x"}`, draft: true },
      },
    ],
  };
  for (const id of ["c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10", "c11", "c12"])
    routes[`POST /cloud/${id}/run`] = () => [200, { title: id, done: {} }];
  calls = fakeBrowser(routes);
  tell = vi.fn<(toast: { text: string }) => void>();
  Object.assign(navigator, { clipboard: { writeText: vi.fn<(t: string) => Promise<void>>() } });
});

afterEach(tidyPage);

const panel = (folder: string | undefined, picked = "") =>
  show(createElement(CloudPanel, { folder, item: picked, onTell: tell }));

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

const ran = (id: string): Call | undefined => calls.find((c) => c.path === `/cloud/${id}/run`);

describe("sending", { tags: ["smoke"] }, () => {
  test("shows each part of the preview, then sends it", async () => {
    panel("/pics/trip");
    expect(await screen.findByText(ANT, { selector: "li" })).toBeTruthy();
    fireEvent.click(button("Send this folder…"));
    expect(
      await screen.findByText(`There is no item for these files yet: sending makes ${ANT}.`),
    ).toBeTruthy();
    for (const text of [
      "c.heic: export it as a JPEG",
      "d.jpg: has no alt text",
      "e.jpg: names Alex",
      "what|ice",
      "Canon EOS R5",
      "Client gallery",
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText(/was b\.jpg/)).toBeTruthy();
    fireEvent.click(button("Send 1 file"));
    await waitFor(() => expect(tell).toHaveBeenCalled());
    expect(tell.mock.calls[0]?.[0].text).toBe("Sent trip");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("can't send what is blocked, says why a preview failed, and cancels", async () => {
    const [part] = sendPlan.plan.items;
    routes["POST /sync/preview"] = () => [
      200,
      {
        ...sendPlan,
        plan: { ...sendPlan.plan, items: [{ ...part, counts: {}, blocked: "release" }] },
      },
    ];
    panel("/pics/trip");
    fireEvent.click(button("Send this folder…"));
    expect(
      await screen.findByText("Nothing goes: someone named has no model release."),
    ).toBeTruthy();
    expect((button("Bring records up to date") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();

    routes["POST /sync/preview"] = () => [
      200,
      { ...sendPlan, plan: { ...sendPlan.plan, items: [{ ...part, blocked: "gaps" }] } },
    ];
    fireEvent.click(button("Send this folder…"));
    expect(await screen.findByText("Nothing goes: files lack facts the site needs.")).toBeTruthy();
    fireEvent.click(button("Close"));

    routes["POST /sync/preview"] = () => [400, { error: "no files in /pics/trip" }];
    fireEvent.click(button("Send this folder…"));
    expect(await screen.findByText("no files in /pics/trip")).toBeTruthy();
  });

  test("tells a send that failed", async () => {
    routes["POST /cloud/c1/run"] = () => [400, { error: "changed since the preview" }];
    panel("/pics/trip");
    fireEvent.click(button("Send this folder…"));
    fireEvent.click(await screen.findByRole("button", { name: "Send 1 file" }));
    expect(await screen.findByText("changed since the preview")).toBeTruthy();
  });
});

describe("where a send goes", { tags: ["smoke"] }, () => {
  test("is picked with its rule, tags and gaps, and can be saved for the folder", async () => {
    panel("/pics/trip");
    fireEvent.click(button("Send this folder…"));
    expect(await screen.findByText("Production")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Where it goes" });
    expect(within(form).getByRole("option", { name: "studio/clients/lee" })).toBeTruthy();
    fireEvent.change(within(form).getByRole("combobox", { name: "Goes to" }), {
      target: { value: ANT },
    });
    fireEvent.change(within(form).getByRole("textbox", { name: "Pick by" }), {
      target: { value: "4+ stars" },
    });
    fireEvent.change(within(form).getByRole("combobox", { name: "Tags" }), {
      target: { value: "keep" },
    });
    fireEvent.click(within(form).getByRole("checkbox", { name: "Send with missing facts" }));
    fireEvent.click(button("Look again"));
    await waitFor(() =>
      expect(calls.findLast((c) => c.path === "/sync/preview")?.body).toEqual({
        paths: ["/pics/trip"],
        to: ANT,
        select: "4+ stars",
        tagsMode: "keep",
        allowGaps: true,
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Always send this folder there…" }));
    expect(
      await screen.findByText(`From now on this folder goes to ${ANT}, picked by 4+ stars.`),
    ).toBeTruthy();
    expect(calls.find((c) => c.path === "/folders/settings")?.body).toEqual({
      folder: "/pics/trip",
      to: [{ item: ANT, select: "4+ stars" }],
    });
    fireEvent.click(button("Save"));
    await waitFor(() => expect(ran("c10")).toBeTruthy());
    expect(tell).toHaveBeenLastCalledWith({ text: "Folder settings saved" });
  });

  test("can be a new client gallery, named in words", async () => {
    panel("/pics/trip");
    fireEvent.click(button("Send this folder…"));
    const form = await screen.findByRole("form", { name: "Where it goes" });
    fireEvent.change(within(form).getByRole("combobox", { name: "Goes to" }), {
      target: { value: "new gallery" },
    });
    fireEvent.click(button("Look again"));
    await waitFor(() =>
      expect(calls.findLast((c) => c.path === "/sync/preview")?.body).toEqual({
        paths: ["/pics/trip"],
      }),
    );
    expect(screen.queryByRole("button", { name: "Always send this folder there…" })).toBeNull();
    fireEvent.change(within(form).getByRole("textbox", { name: "Gallery name" }), {
      target: { value: " Lee's Party! " },
    });
    fireEvent.click(button("Look again"));
    await waitFor(() =>
      expect(calls.findLast((c) => c.path === "/sync/preview")?.body).toEqual({
        paths: ["/pics/trip"],
        to: "studio/clients/lee-s-party",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Always send this folder there…" }));
    expect(
      await screen.findByText("From now on this folder goes to studio/clients/lee-s-party."),
    ).toBeTruthy();
  });
});

describe("making and changing items", { tags: ["smoke"] }, () => {
  test("a new item is made from the folder, as previewed", async () => {
    panel("/pics/trip");
    fireEvent.click(button("New item…"));
    const drawer = await screen.findByRole("dialog", { name: "New item" });
    expect(await within(drawer).findByRole("option", { name: "project" })).toBeTruthy();
    fireEvent.change(within(drawer).getByRole("textbox", { name: "Title" }), {
      target: { value: "ice" },
    });
    fireEvent.change(within(drawer).getByRole("textbox", { name: "Short name" }), {
      target: { value: "ice-2" },
    });
    fireEvent.click(within(drawer).getByRole("checkbox", { name: "Start as a draft" }));
    const fromFolder = within(drawer).getByRole("checkbox", { name: "From this folder's files" });
    fireEvent.click(fromFolder);
    fireEvent.click(fromFolder);
    fireEvent.click(button("Look first"));
    expect(await screen.findByText(/Makes studio\/albums\/ice, as a draft/)).toBeTruthy();
    expect(calls.find((c) => c.path === "/items/new")?.body).toEqual({
      kind: "album",
      draft: false,
      title: "ice",
      name: "ice-2",
      from: "/pics/trip",
    });
    fireEvent.click(button("Make it"));
    await waitFor(() => expect(ran("c12")).toBeTruthy());
    expect(tell).toHaveBeenLastCalledWith({ text: "Made studio/albums/ice" });
  });

  test("a new item with no folder open starts empty", async () => {
    routes["GET /items/kinds"] = () => [400, { error: "no" }];
    panel(undefined);
    fireEvent.click(button("New item…"));
    const drawer = await screen.findByRole("dialog", { name: "New item" });
    expect(within(drawer).queryByRole("checkbox", { name: /folder/ })).toBeNull();
    fireEvent.change(within(drawer).getByRole("combobox", { name: "Kind" }), {
      target: { value: "album" },
    });
    fireEvent.click(button("Look first"));
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/items/new")?.body).toEqual({
        kind: "album",
        draft: true,
      }),
    );
    expect(await screen.findByText(/Makes studio\/albums\/x, as a draft/)).toBeTruthy();
  });

  test("an item's fields and its picked files are changed, as previewed", async () => {
    routes["GET /item"] = () => [
      200,
      {
        ...item(false),
        item: { ...item(false).item, facts: { title: "Antarctica", moment: 3 }, summary: "moment" },
      },
    ];
    panel(undefined, ANT);
    fireEvent.click(button("Open item"));
    const drawer = await screen.findByRole("dialog", { name: ANT });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Edit…" }));
    const form = screen.getByRole("form", { name: `Change ${ANT}` });
    expect(within(form).getByRole("textbox", { name: "Title" }).getAttribute("placeholder")).toBe(
      "Antarctica",
    );
    expect(
      within(form).getByRole("textbox", { name: "One line" }).getAttribute("placeholder"),
    ).toBe("3");
    expect(within(form).getByText("Every file")).toBeTruthy();
    expect((button("Review changes") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    expect(screen.queryByRole("form", { name: `Change ${ANT}` })).toBeNull();

    fireEvent.click(within(drawer).getByRole("checkbox", { name: /a\.jpg/ }));
    fireEvent.click(button("Edit…"));
    const again = screen.getByRole("form", { name: `Change ${ANT}` });
    expect(within(again).getByText("The 1 picked file")).toBeTruthy();
    const type = (name: string, value: string): void => {
      fireEvent.change(within(again).getByRole("textbox", { name }), { target: { value } });
    };
    type("Title", " Ice ");
    type("Cover (file number)", "2");
    type("Caption", "Resting");
    type("Alt text", "  ");
    type("Tags (what|ice;scene|landing)", "what|ice");
    fireEvent.change(within(again).getByRole("combobox", { name: "New tags" }), {
      target: { value: "replace" },
    });
    fireEvent.click(button("Review changes"));
    expect(await screen.findByText("title: Ice")).toBeTruthy();
    expect(calls.find((c) => c.path === "/items/set")?.body).toEqual({
      path: ANT,
      set: {
        title: "Ice",
        cover: 2,
        caption: "Resting",
        tags: "what|ice",
        tagsMode: "replace",
        numbers: [1],
      },
    });
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(ran("c11")).toBeTruthy());
    expect(tell).toHaveBeenLastCalledWith({ text: `Changed ${ANT}` });

    routes["POST /items/set"] = () => [
      200,
      { id: "c11", title: "Change", dev: true, changed: { notes: [] } },
    ];
    fireEvent.click(button("Edit…"));
    fireEvent.change(
      within(screen.getByRole("form", { name: `Change ${ANT}` })).getByRole("textbox", {
        name: "Caption",
      }),
      { target: { value: "x" } },
    );
    fireEvent.click(button("Review changes"));
    expect(await screen.findByText("Nothing changes.")).toBeTruthy();
    expect(screen.getByText("Dev")).toBeTruthy();
  });
});

describe("an item", { tags: ["smoke"] }, () => {
  test("is switched, trimmed, checked and deleted, each previewed", async () => {
    panel(undefined, ANT);
    expect((button("Send this folder…") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button("Open item"));
    const drawer = await screen.findByRole("dialog", { name: ANT });
    expect(await within(drawer).findByText("Live")).toBeTruthy();
    expect(within(drawer).getByText("media app: sync")).toBeTruthy();
    expect(within(drawer).getByText("2 new")).toBeTruthy();

    fireEvent.click(button("Make a draft…"));
    expect(await screen.findByText(/leaves every page/)).toBeTruthy();
    fireEvent.click(button("Make a draft"));
    await waitFor(() => expect(ran("c2")).toBeTruthy());
    expect(tell).toHaveBeenLastCalledWith({ text: `${ANT} is a draft` });

    expect((button("Remove picked…") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(drawer).getByRole("checkbox", { name: /a\.jpg/ }));
    fireEvent.click(within(drawer).getByRole("checkbox", { name: /b\.jpg/ }));
    fireEvent.click(within(drawer).getByRole("checkbox", { name: /b\.jpg/ }));
    fireEvent.click(button("Remove picked…"));
    expect(await screen.findByText(/a\.jpg leave the item/)).toBeTruthy();
    fireEvent.click(button("Remove it"));
    await waitFor(() => expect(ran("c3")).toBeTruthy());
    expect(calls.find((c) => c.path === "/items/remove-files")?.body).toEqual({
      path: ANT,
      names: ["a.jpg"],
    });

    // What is in use is unknown here, so the strays are listed and none can be deleted.
    fireEvent.click(button("Check the host"));
    expect(await screen.findByText("1 files missing on R2.")).toBeTruthy();
    expect(screen.getByText("no git here")).toBeTruthy();
    fireEvent.click(button("Done"));
    await waitFor(() => expect(ran("c5")).toBeTruthy());

    fireEvent.click(button("Delete…"));
    expect(await screen.findByText(/Deletes src\/content\/media\/x\.yaml/)).toBeTruthy();
    const go = button("Delete");
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /Type/ }), { target: { value: ANT } });
    fireEvent.click(go);
    await waitFor(() => expect(ran("c4")?.body).toEqual({ typed: ANT }));
  });

  test("a draft is put live, a failed preview says why, and a cancelled one goes", async () => {
    routes["GET /item"] = () => [200, item(true)];
    routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: { host: "R2", checked: 1, missing: [], strays: [], deleted: 0 },
      },
    ];
    panel(undefined, ANT);
    fireEvent.click(button("Open item"));
    fireEvent.click(await screen.findByRole("button", { name: "Put live…" }));
    expect(await screen.findByText(/shows on the site/)).toBeTruthy();
    fireEvent.click(button("Cancel"));
    expect(screen.queryByText(/shows on the site/)).toBeNull();
    fireEvent.click(button("Check the host"));
    expect(await screen.findByText("Every file is on the host.")).toBeTruthy();
    fireEvent.click(button("Done"));
    await waitFor(() => expect(tell).toHaveBeenLastCalledWith({ text: "Host checked" }));
    routes["POST /items/switch"] = () => [400, { error: "no record" }];
    fireEvent.click(button("Put live…"));
    expect(await screen.findByText("no record")).toBeTruthy();
  });
});

describe("a client gallery", { tags: ["smoke"] }, () => {
  test("lists, makes, copies and revokes links, and is deleted with them", async () => {
    panel(undefined, LEE);
    fireEvent.click(button("Open item"));
    expect(await screen.findByText("for Lee")).toBeTruthy();
    expect(screen.getByText(/made 2026-12-10, downloads, 1 shared/)).toBeTruthy();
    expect(screen.getByText("Revoked")).toBeTruthy();
    expect(screen.queryByText("no record")).toBeNull();
    fireEvent.click(button("Copy"));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("http://x/#t");

    fireEvent.click(button("Revoke"));
    expect(await screen.findByText(/stop working within a minute/)).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("region", { name: "Revoke" })).getByRole("button", {
        name: "Revoke",
      }),
    );
    await waitFor(() => expect(ran("c9")).toBeTruthy());
    expect(calls.find((c) => c.path === "/links/revoke")?.body).toEqual({ path: LEE, id: "l1" });

    fireEvent.click(screen.getByRole("checkbox", { name: "Downloads" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Days" }), { target: { value: "7" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "Lee" } });
    fireEvent.click(button("New link"));
    expect(
      await screen.findByText(/lets the client download the originals, for 7 days/),
    ).toBeTruthy();
    expect(calls.find((c) => c.path === "/links/new")?.body).toEqual({
      path: LEE,
      download: true,
      days: 7,
      note: "Lee",
    });
    fireEvent.click(button("Make the link"));
    await waitFor(() => expect(ran("c8")).toBeTruthy());
    fireEvent.click(screen.getByRole("checkbox", { name: "Downloads" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Days" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "" } });
    fireEvent.click(button("New link"));
    expect(await screen.findByText(/shows the photos only, with no end/)).toBeTruthy();

    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Delete…"));
    expect(
      await screen.findByText("Its 1 links are revoked and its 2 files deleted."),
    ).toBeTruthy();
  });

  test("with no links yet", async () => {
    routes["GET /links"] = () => [200, []];
    panel(undefined, LEE);
    fireEvent.click(button("Open item"));
    expect(await screen.findByText("No links yet.")).toBeTruthy();
  });
});

describe("the hosts", { tags: ["smoke"] }, () => {
  test("are checked, cleaned up and filled in", async () => {
    panel(undefined);
    expect(screen.getByRole("button", { name: "Open item" }).getAttribute("title")).toBe(
      "Pick an item or gallery first",
    );
    fireEvent.click(button("Hosts"));
    fireEvent.click(await screen.findByRole("button", { name: "Check the host" }));
    expect(await screen.findByText("3 items on R2: 1 files missing, 1 strays.")).toBeTruthy();
    expect(screen.getByText("no git here")).toBeTruthy();
    expect(screen.getByText(`${ANT}: a.jpg`)).toBeTruthy();
    fireEvent.click(button("Done"));
    await waitFor(() => expect(ran("c5")).toBeTruthy());

    fireEvent.click(button("Clean up"));
    expect(await screen.findByText("Nothing to clean up.")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    routes["POST /hosts/clean"] = () => [
      200,
      { id: "c6", title: "Clean up", cleaned: { host: "R2", old: ["a", "b"], deleted: 0 } },
    ];
    fireEvent.click(button("Clean up"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete 2 copies" }));
    await waitFor(() => expect(ran("c6")).toBeTruthy());

    fireEvent.click(button("Fill in records"));
    expect(await screen.findByText(`${ANT} 01 a.jpg: pin`)).toBeTruthy();
    fireEvent.click(button("Fill them in"));
    await waitFor(() => expect(ran("c7")).toBeTruthy());
    routes["POST /hosts/fill"] = () => [200, { id: "c7", title: "Fill in", filled: { items: [] } }];
    fireEvent.click(button("Fill in records"));
    expect(
      await screen.findByText("Every record has its previews, pins and licenses."),
    ).toBeTruthy();
    routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: { host: "R2", checked: 1, missing: [], strays: ["s"], deleted: 0 },
      },
    ];
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Check the host"));
    expect(await screen.findByRole("button", { name: "Delete 1 strays" })).toBeTruthy();
  });

  test("nothing awaits a deploy", async () => {
    routes["GET /awaiting"] = () => [200, []];
    panel("/pics/trip");
    await waitFor(() => expect(calls.some((c) => c.path === "/awaiting")).toBe(true));
    expect(screen.queryByText("Awaiting a deploy")).toBeNull();
  });
});
