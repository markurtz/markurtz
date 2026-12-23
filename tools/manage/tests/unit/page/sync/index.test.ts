// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album's Sync in the window: its line, its preview in four lists ticked whole or picture by
// picture, its options, and the run of exactly what the preview showed.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import {
  breakdownOf,
  buttonText,
  heldText,
  nextSync,
  outcomeWords,
} from "../../../../src/page/sync/index.tsx";
import type { Status } from "../../../../src/page/api.ts";
import { ALBUMS, ANT, BENCH, picture, stack, TRIP_ALBUM } from "../../../helpers/page.ts";
import { albumColumnRoutes, ran, SYNC } from "../../../helpers/albums.ts";
import { open, read, useWindow, win } from "../../../helpers/window.ts";

const blocked = (name: string, why: string[]) =>
  picture(stack(name, undefined, { standings: [{ to: ANT, status: "blocked", why }] }), "local");

const st = (name: string, status: Status, why?: string[]) =>
  picture(stack(name, undefined, { standings: [{ to: ANT, status, ...(why ? { why } : {}) }] }));

useWindow();

beforeEach(() => {
  albumColumnRoutes(win.routes);
});

/** The Sync preview, opened from the album column. */
const openSync = async (): Promise<HTMLElement> => {
  fireEvent.click(screen.getByRole("button", { name: /^Sync \d+ change/ }));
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

/** A Sync preview with one picture to send and the page part given. */
const preview = (page: unknown) => () =>
  [
    200,
    {
      id: "c1",
      title: "Sync antarctica",
      dev: false,
      sync: { ...SYNC, update: [], remove: [], parts: [SYNC.parts[1]], offline: [], page },
    },
  ] as const;

describe("the Sync button", { tags: ["smoke"] }, () => {
  test("carries what the next Sync sends, with each kind under it", async () => {
    await open();
    const button = screen.getByRole("button", { name: "Sync 5 changes" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(screen.getByText("4 new · 1 edited. Shows a preview first.")).toBeTruthy();
  });

  test("waits for a folder on an item with nothing sent yet", async () => {
    await open(BENCH);
    expect(await screen.findByText("Add a folder to sync its pictures.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sync" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("counts nothing for an album that couldn't be checked, and its preview says why", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: ANT,
        pictures: [blocked("b.jpg", ["no alt text"])],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
        unchecked: { reason: "no bucket" },
      },
    ];
    await open(ANT, false);
    expect(await screen.findByText("Couldn't check this album. See the preview.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sync" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole("button", { name: /blocked/ })).toBeNull();
    // Unchecked, what is on the site isn't known, so the count leaves it out.
    expect(screen.queryByText(/on the site$/)).toBeNull();
    // Its preview says why, with no choices, and asks for nothing.
    fireEvent.click(screen.getByRole("button", { name: "Sync" }));
    const dialog = screen.getByRole("dialog", { name: "Sync" });
    expect(within(dialog).getByText("Couldn't check this album: no bucket.")).toBeTruthy();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expect(read("/album-sync/preview")).toBe(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Sync" })).toBeNull();
  });

  test("an album with no record yet says where to make it, in its preview", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: ANT,
        pictures: [blocked("b.jpg", ["no alt text"])],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
        unchecked: { reason: "it has no record yet", noRecord: true },
      },
    ];
    await open(ANT, false);
    fireEvent.click(await screen.findByRole("button", { name: "Sync" }));
    const dialog = screen.getByRole("dialog", { name: "Sync" });
    expect(
      within(dialog).getByText(
        "This album has no site record yet. Create it with New in the album list.",
      ),
    ).toBeTruthy();
  });

  test("offers the first Sync of an item nothing was sent for, which makes its record", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      { ...ALBUMS.find((a) => a.id === BENCH), attached: TRIP_ALBUM.attached },
    ];
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: BENCH,
        pictures: [blocked("b.jpg", ["no alt text"])],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
      },
    ];
    await open(BENCH, false);
    expect(
      await screen.findByText("The first Sync creates its site record. Shows a preview first."),
    ).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sync" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  test("is greyed out and up to date with nothing to send, naming what is held back", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: ANT,
        pictures: [
          picture(stack("a.jpg", undefined, { standings: [{ to: ANT, status: "public" }] })),
          blocked("b.jpg", ["no alt text", "no place"]),
          blocked("c.jpg", ["no alt text"]),
        ],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
      },
    ];
    const store = await open(ANT, false);
    const button = (await screen.findByRole("button", { name: "Up to date" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Nothing to sync.")).toBeTruthy();
    // What is held back filters the middle to it.
    fireEvent.click(screen.getByRole("button", { name: "2 blocked: no alt text, no place" }));
    expect(store.get().filter.values).toEqual({ sync: ["blocked"] });
  });

  test("counts the page edits waiting, and goes for them alone", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        album: ANT,
        pictures: [
          picture(stack("a.jpg", undefined, { standings: [{ to: ANT, status: "public" }] })),
        ],
        absent: [],
        offline: [],
        problems: [],
        unsure: [],
        duplicates: [],
      },
    ];
    const edits = [
      { op: "intro", title: "Intro", text: "Hi." },
      { op: "top", title: "Top: Side", layout: "side" },
    ];
    win.routes["GET /page"] = () => [
      200,
      {
        page: { kind: "page", stamp: "s", layout: {}, head: {}, problems: [] },
        draft: { base: "s", edits },
      },
    ];
    win.routes["POST /album-sync/preview"] = () => [
      200,
      {
        id: "c1",
        title: "Sync antarctica",
        dev: false,
        sync: {
          ...SYNC,
          send: [],
          update: [],
          remove: [],
          parts: [],
          offline: [],
          page: { file: `src/content/${ANT}/page.yaml`, edits: ["Intro", "Top: Side"] },
        },
      },
    ];
    await open(ANT, false);
    const button = (await screen.findByRole("button", {
      name: "Sync 2 page edits",
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(screen.getByText("2 page edits. Shows a preview first.")).toBeTruthy();
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Sync" });
    const page = await within(dialog).findByRole("region", { name: "Page" });
    expect(
      within(page).getByText(`2 page edits written into src/content/${ANT}/page.yaml`),
    ).toBeTruthy();
    expect(
      within(page)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Intro", "Top: Side"]);
    expect(within(dialog).getByRole("button", { name: "Write 2 page edits" })).toBeTruthy();
  });

  test("a page part that can't be written says so loudly; one naming what leaves stops the Sync", async () => {
    win.routes["POST /album-sync/preview"] = preview({
      file: "page.yaml",
      edits: ["Intro"],
      refused: 'section "kayak": no picture or film has the scene tag "Kayaking"',
    });
    await open();
    let dialog = await openSync();
    expect(
      within(dialog).getByText(
        '1 page edit can\'t be written: section "kayak": no picture or film has the scene tag "Kayaking". They keep waiting, and the rest of this Sync goes without them. Fix them in the Page view.',
      ),
    ).toBeTruthy();
    expect(
      ((await within(dialog).findByRole("button", { name: "Sync 1 picture" })) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    win.routes["POST /album-sync/preview"] = preview({
      file: "page.yaml",
      edits: [],
      leaving: ['block "hi" sits by file 2, which this Sync takes away'],
    });
    dialog = await openSync();
    expect(
      await within(dialog).findByText('block "hi" sits by file 2, which this Sync takes away'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        (within(dialog).getByRole("button", { name: "Sync 1 picture" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
  });

  test("counts each kind, and names the two commonest reasons a picture is held back", () => {
    const next = nextSync(
      [
        st("a.jpg", "ready"),
        st("b.jpg", "changed"),
        st("c.jpg", "deselected"),
        st("d.jpg", "blocked", ["no release for Ana", "no place"]),
        st("e.jpg", "blocked", ["no release for Bo", "no alt text"]),
        st("f.jpg", "blocked", ["no time zone"]),
        st("g.jpg", "blocked"),
        st("h.jpg", "public"),
      ],
      ANT,
    );
    expect(next).toEqual({
      new: 1,
      edited: 1,
      removing: 1,
      blocked: 4,
      why: ["no release", "no alt text", "no place", "no time zone"],
    });
    expect(buttonText(next)).toBe("Sync 3 changes");
    expect(breakdownOf(next)).toBe("1 new · 1 edited · 1 removing");
    expect(heldText(next)).toBe("4 blocked: no release, no alt text, and more");
    const one = nextSync([st("a.jpg", "ready")], ANT);
    expect(buttonText(one)).toBe("Sync 1 change");
    expect(heldText(one)).toBe("");
    expect(heldText({ ...one, blocked: 1 })).toBe("1 blocked");
    expect(buttonText(nextSync([], ANT))).toBe("Up to date");
    expect(buttonText(nextSync([], ANT), 1)).toBe("Sync 1 page edit");
    expect(buttonText(next, 2)).toBe("Sync 3 changes");
    expect(breakdownOf(next, 2)).toBe("1 new · 1 edited · 1 removing · 2 page edits");
  });
});

describe("an outcome's words", { tags: ["smoke"] }, () => {
  test("copies sent again, for new pixels or new words, are Edited; never Repaired", () => {
    expect(
      ["new", "re-edited", "repaired", "renamed", "details changed", "leaving"].map(outcomeWords),
    ).toEqual(["New", "Edited", "Edited", "Renamed", "Details changed", "Leaving"]);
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
    // One held back before (no alt text) goes live now: unticked, it stays held for this Sync.
    expect(within(list("To update")).getByText("Held back before, now going live")).toBeTruthy();
    expect(within(list("To remove")).getByText("IMG_9.jpg")).toBeTruthy();
    expect(within(list("To write back")).getByText("Nothing.")).toBeTruthy();
    // A picture found in the album shows its thumbnail; one only the cloud has, by its name.
    expect(list("To send").querySelector("img")?.getAttribute("src")).toContain(
      "/_manage/api/thumb",
    );
    expect(list("To remove").querySelector("img")?.getAttribute("src")).toContain(
      "/_manage/api/albums/thumb",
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
    // What can't go is listed, unticked, with why, and can't be ticked.
    const h = within(list("To send")).getByRole("checkbox", { name: /h\.jpg/ }) as HTMLInputElement;
    expect([h.checked, h.disabled]).toEqual([false, true]);
    expect(within(list("To send")).getByText("Blocked: no alt text")).toBeTruthy();
    // Folded under its count, so the rest and the button stay in sight.
    expect(within(list("To send")).getByText("1 blocked").tagName).toBe("SUMMARY");
    expect(within(list("To send")).getByText("1")).toBeTruthy();
    fireEvent.click(within(list("To update")).getByRole("checkbox", { name: /b\.jpg/ }));
    // The tick shows at once, once, while it looks again.
    const out = within(list("To update")).getAllByRole("checkbox", { name: /b\.jpg/ });
    expect(out.map((c) => (c as HTMLInputElement).checked)).toEqual([false]);
    expect(within(dialog).getByText("Looking again…").tagName).toBe("OUTPUT");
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
    // Ticked back at once, before the next look has it.
    expect(
      (within(list("To update")).getByRole("checkbox", { name: /b\.jpg/ }) as HTMLInputElement)
        .checked,
    ).toBe(true);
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
    expect(within(dialog).getByText(/Site edits not in files: 1 picture has/)).toBeTruthy();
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
    expect(within(dialog).getByText(/Site edits not in files: 2 pictures have/)).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: /^Sync \d+ change/ }));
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
    expect(document.querySelector("img.album-cover")).toBeNull();
  });
});
