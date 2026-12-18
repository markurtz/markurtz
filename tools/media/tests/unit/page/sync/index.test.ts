// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album's Sync in the window: its line, its preview in four lists ticked whole or picture by
// picture, its options, and the run of exactly what the preview showed.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import { summaryOf } from "../../../../src/page/sync/index.tsx";
import { ALBUMS, ANT, BENCH, picture, stack, TRIP_ALBUM } from "../../../helpers/page.ts";
import { albumColumnRoutes, ran, SYNC } from "../../../helpers/albums.ts";
import { open, useWindow, win } from "../../../helpers/window.ts";

useWindow();

beforeEach(() => {
  albumColumnRoutes(win.routes);
});

/** The Sync preview, opened from the album column. */
const openSync = async (): Promise<HTMLElement> => {
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));
  const dialog = screen.getByRole("dialog", { name: "Sync" });
  await within(dialog).findByRole("region", { name: "To send" });
  return dialog;
};

/** A To write back line: a picture with a cloud edit waiting. */
const waitingLine = (entry: string) => ({
  name: `${entry}.jpg`,
  outcome: "edited in the cloud",
  entry,
});

/** What the page asked the preview for, the last time. */
const asked = (): unknown => win.calls.findLast((c) => c.path === "/album-sync/preview")?.body;

describe("the Sync button", { tags: ["smoke"] }, () => {
  test("says what the next Sync would do", async () => {
    await open();
    expect(screen.getByText("1 to send · 1 to update")).toBeTruthy();
  });

  test("waits for a folder on an item with nothing sent yet", async () => {
    await open(BENCH);
    expect(await screen.findByText("Add a folder to sync")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sync" }).hasAttribute("disabled")).toBe(true);
  });

  test("says each way it would change the album, or that it is up to date", () => {
    const st = stack("a.jpg", undefined);
    expect(summaryOf([])).toBe("Up to date");
    expect(
      summaryOf([picture(st, "both", "leaving"), picture(st, "both", "new"), picture(st)]),
    ).toBe("1 to send · 1 to remove");
  });
});

describe("the Sync preview", { tags: ["smoke"] }, () => {
  test("shows four lists, what stays and why, then runs as shown", async () => {
    await open();
    const dialog = await openSync();
    expect(asked()).toEqual({ album: ANT, leave: [], stay: [] });
    const list = (name: string) => within(dialog).getByRole("region", { name });
    expect(within(list("To send")).getByText("d.jpg")).toBeTruthy();
    expect(within(list("To update")).getByText(/was old\.jpg/)).toBeTruthy();
    expect(within(list("To update")).getByText("Renamed")).toBeTruthy();
    expect(within(list("To remove")).getByText("IMG_9.jpg")).toBeTruthy();
    expect(within(list("To write back")).getByText("Nothing.")).toBeTruthy();
    // A picture found in the album shows its thumbnail; one only the cloud has, by its name.
    expect(list("To send").querySelector("img")?.getAttribute("src")).toContain("/api/thumb");
    expect(list("To remove").querySelector("img")?.getAttribute("src")).toContain(
      "/api/albums/thumb",
    );
    expect(within(dialog).getByText("To R2.")).toBeTruthy();
    expect(within(dialog).getByText("/drive/trip")).toBeTruthy();
    expect(
      within(dialog).getByText(`Its record doesn't exist yet: this Sync makes ${ANT}.`),
    ).toBeTruthy();
    expect(
      within(dialog).getByText("Nothing goes: someone named has no model release."),
    ).toBeTruthy();
    expect(within(dialog).getByText("e.jpg: names Ana")).toBeTruthy();
    expect(within(dialog).getByText("c.jpg: has no alt")).toBeTruthy();
    expect(within(dialog).getByText("what|Ice")).toBeTruthy();
    expect(within(dialog).getByText("Canon EOS R8")).toBeTruthy();
    expect(within(dialog).getByText("c.jpg: no alt text")).toBeTruthy();
    expect(within(dialog).getByText("Production")).toBeTruthy();
    // Blocked: the button waits.
    const go = within(dialog).getByRole("button", { name: "Sync 3 pictures" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
  });

  test("takes pictures out, picture by picture or a whole list, and puts them back", async () => {
    win.routes["POST /album-sync/preview"] = ({ body }) => {
      const { leave = [], stay = [] } = body as { leave?: string[]; stay?: string[] };
      return [
        200,
        {
          id: "c1",
          title: "Sync antarctica",
          dev: true,
          sync: {
            ...SYNC,
            parts: [],
            offline: [],
            host: "",
            send: SYNC.send.filter((l) => !leave.includes(l.file as string)),
            update: SYNC.update.filter((l) => !leave.includes(l.file as string)),
            remove: SYNC.remove.filter((l) => !stay.includes(l.entry as string)),
          },
        },
      ];
    };
    await open();
    const dialog = await openSync();
    expect(within(dialog).getByText("Dev")).toBeTruthy();
    const list = (name: string) => within(dialog).getByRole("region", { name });
    fireEvent.click(within(list("To update")).getByRole("checkbox", { name: /b\.jpg/ }));
    await waitFor(() =>
      expect(asked()).toEqual({ album: ANT, leave: ["/pics/trip/b.jpg"], stay: [] }),
    );
    // Still shown, unticked, so it can go back in.
    const b = (await within(list("To update")).findByRole("checkbox", {
      name: /b\.jpg/,
    })) as HTMLInputElement;
    await waitFor(() => expect(b.checked).toBe(false));
    expect(
      (within(list("To update")).getAllByRole("checkbox")[0] as HTMLInputElement).checked,
    ).toBe(false);
    fireEvent.click(b);
    await waitFor(() => expect(asked()).toEqual({ album: ANT, leave: [], stay: [] }));
    // A whole list out: the remove list's pictures stay on the site.
    fireEvent.click(within(list("To remove")).getAllByRole("checkbox")[0] as HTMLElement);
    await waitFor(() => expect(asked()).toEqual({ album: ANT, leave: [], stay: ["9"] }));
    fireEvent.click(await within(list("To remove")).findByRole("checkbox", { name: /To remove/ }));
    await waitFor(() => expect(asked()).toEqual({ album: ANT, leave: [], stay: [] }));
    // A line the album has no picture for is left out by its own file.
    fireEvent.click(within(list("To send")).getByRole("checkbox", { name: /d\.jpg/ }));
    await waitFor(() =>
      expect(asked()).toEqual({ album: ANT, leave: ["/pics/trip/d.jpg"], stay: [] }),
    );
    // How the tags join, and gaps.
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Tags" }), {
      target: { value: "keep" },
    });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Send with missing facts" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Send every picture again" }));
    expect(within(dialog).getByText(/one that is on the site now can be held back/)).toBeTruthy();
    await waitFor(() =>
      expect(asked()).toMatchObject({ tagsMode: "keep", allowGaps: true, force: true }),
    );
    fireEvent.submit(within(dialog).getByRole("form", { name: "How it syncs" }));
    const go = (await within(dialog).findByRole("button", {
      name: "Sync 2 pictures",
    })) as HTMLButtonElement;
    // Only once the ticks have settled and the look is fresh can it run.
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(ran(win.calls, "c1")).toBe(true));
    expect(await screen.findByText("Synced antarctica")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Sync" })).toBeNull();
  });

  test("holds back pictures with cloud edits waiting, and sends one anyway when ticked", async () => {
    const line = {
      name: "a.jpg",
      file: "/pics/trip/a.jpg",
      outcome: "edited in the cloud",
      entry: "1",
      edits: ["alt for a.jpg"],
    };
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, parts: [], offline: [], writeBack: [line] },
      },
    ];
    await open();
    const dialog = await openSync();
    expect(within(dialog).getByText(/Cloud edits waiting: 1 picture has/)).toBeTruthy();
    const back = within(dialog).getByRole("region", { name: "To write back" });
    expect(within(back).getByText("alt for a.jpg")).toBeTruthy();
    const a = within(back).getByRole("checkbox", { name: /a\.jpg/ }) as HTMLInputElement;
    expect(a.checked).toBe(false);
    fireEvent.click(a);
    await waitFor(() => expect(asked()).toMatchObject({ sendWaiting: ["1"] }));
    fireEvent.click(within(back).getByRole("checkbox", { name: /To write back/ }));
    await waitFor(() => expect(asked()).not.toHaveProperty("sendWaiting"));
  });

  test("names it pictures when more than one have cloud edits waiting", async () => {
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, parts: [], offline: [], writeBack: [waitingLine("1"), waitingLine("2")] },
      },
    ];
    await open();
    const dialog = await openSync();
    expect(within(dialog).getByText(/Cloud edits waiting: 2 pictures have/)).toBeTruthy();
  });

  test("says when a gallery loses Download all, as a photo is left out", async () => {
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync lee",
        dev: false,
        sync: {
          ...SYNC,
          offline: [],
          parts: [
            {
              kind: "gallery",
              path: "studio/clients/lee",
              folder: "/pics/lee",
              rule: "every picture",
              counts: {},
              kept: [],
              details: false,
              zip: false,
              noZip: true,
            },
          ],
        },
      },
    ];
    await open();
    const dialog = await openSync();
    expect(within(dialog).getByText(/the client loses "Download all"/)).toBeTruthy();
  });

  test("with nothing to send, brings the record up to date; with one, says picture", async () => {
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, send: [], update: [], remove: [], parts: [], offline: [] },
      },
    ];
    await open();
    let dialog = await openSync();
    expect(
      within(dialog).getByRole("button", { name: "Bring the record up to date" }),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, update: [], remove: [], parts: [SYNC.parts[1]], offline: [] },
      },
    ];
    dialog = await openSync();
    expect(await within(dialog).findByRole("button", { name: "Sync 1 picture" })).toBeTruthy();
    expect(within(dialog).queryByText(/Nothing goes/)).toBeNull();
  });

  test("says why a preview failed", async () => {
    win.routes["POST /album-sync/preview"] = () => [400, { error: "no files" }];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Sync" }));
    expect(await screen.findByText("no files")).toBeTruthy();
  });

  test("a gap-blocked part says so", async () => {
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, parts: [{ ...SYNC.parts[0], makes: undefined, blocked: "gaps" }] },
      },
    ];
    await open();
    const dialog = await openSync();
    expect(
      within(dialog).getByText("Nothing goes: pictures lack facts the site needs."),
    ).toBeTruthy();
  });

  test.each([
    ["live", "its pictures go live."],
    ["draft", "its pictures start as drafts."],
  ] as const)("an item's first Sync says it: %s", async (starts, said) => {
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: { ...SYNC, parts: [{ ...SYNC.parts[0], makes: undefined, starts }] },
      },
    ];
    await open();
    const dialog = await openSync();
    expect(within(dialog).getByText(`First Sync of ${ANT}: ${said}`)).toBeTruthy();
  });

  test("the folder's album with no cover still opens it", async () => {
    win.routes["GET /albums/one"] = () => [200, { ...TRIP_ALBUM, cover: undefined }];
    win.routes["GET /albums"] = () => [
      200,
      { albums: [{ ...ALBUMS[0], cover: undefined }], problems: [] },
    ];
    await open();
    expect(document.querySelector(".album-cover")).toBeNull();
  });
});
