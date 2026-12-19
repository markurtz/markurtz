// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// One picture alone: its files as tabs, its neighbors, and the keys that move.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { facesOf } from "../../../../../src/page/views/single/index.tsx";
import { ANT, change, cloudPicture, stack, TRIP_MEDIA } from "../../../../helpers/page.ts";
import { open, press, pressed, tile, useWindow, win } from "../../../../helpers/window.ts";

useWindow();

/** What Single shows of the picture. */
const single = (): HTMLElement => document.querySelector(".single") as HTMLElement;

/** Where the picture shown comes from. */
const shown = (): string | null | undefined =>
  single().querySelector(".single-picture img")?.getAttribute("src");

/** The name under the picture. */
const named = (): string | null | undefined => single().querySelector(".single-name")?.textContent;

/** The right column's caption field. */
const caption = (): HTMLElement =>
  document.querySelector<HTMLElement>('.right [aria-label="Caption"]') as HTMLElement;

describe("one picture", { tags: ["smoke"] }, () => {
  test("steps to the pictures before and after, and stops at the first", async () => {
    await open();
    fireEvent.doubleClick(tile("b.jpg"));
    expect(named()).toBe("b.jpg");
    expect(within(single()).getByText("2 of 7")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "The picture after" }));
    expect(named()).toBe("c.jpg");
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    expect(named()).toBe("a.jpg");
    expect(pressed()).toContain("a.jpg");
    expect(screen.getByRole("button", { name: "The picture before" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  test("single gives way to the empty state with nothing shown; the last has no after", async () => {
    const store = await open();
    store.setView("single");
    store.focus(`${ANT}#9`);
    // Only the site-only picture shows: there is none after it.
    act(() => store.setFilter({ values: { location: ["site"] } }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "The picture after" })).toHaveProperty(
        "disabled",
        true,
      ),
    );
    act(() => store.setFilter({ words: "nothing has this" }));
    expect(single()).toBeNull();
    expect(screen.getByText("No pictures match these filters.")).toBeTruthy();
  });

  test("its files are tabs: the export, the RAW, the web copy", async () => {
    await open();
    fireEvent.doubleClick(tile("a.jpg"));
    const tabs = screen.getByRole("tablist", { name: "Files" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Export .jpg", "RAW .CR3", "Web copy"]);
    expect(shown()).toContain("a.jpg");
    fireEvent.click(within(tabs).getByRole("tab", { name: "RAW .CR3" }));
    expect(shown()).toContain("a.CR3");
    expect(within(tabs).getByRole("tab", { name: "RAW .CR3" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.click(within(tabs).getByRole("tab", { name: "Web copy" }));
    expect(shown()).toContain("/api/albums/thumb");
    // A copy that won't load shows the placeholder, named, in place of a broken picture.
    fireEvent.error(document.querySelector(".single-picture img") as HTMLImageElement);
    expect(
      within(document.querySelector(".single-picture") as HTMLElement).getByText(
        "Preview not available",
      ),
    ).toBeTruthy();
  });

  test("the neighbors strip moves to the one clicked and shows their marks", async () => {
    const store = await open();
    act(() => store.addChange(change("1")));
    fireEvent.doubleClick(tile("c.jpg"));
    const strip = document.querySelector(".single-strip") as HTMLElement;
    expect(strip.querySelectorAll(".tile")).toHaveLength(7);
    expect(strip.querySelector(".mark-edit")?.closest(".tile")?.getAttribute("data-id")).toBe(
      "/pics/trip/a.jpg",
    );
    // The caption names what the next Sync does with the picture.
    expect(document.querySelector("figcaption .sync-badge")?.textContent).toBe("New");
    fireEvent.click(strip.querySelector('[data-id="/pics/trip/e.jpg"]') as HTMLElement);
    expect(named()).toBe("e.jpg");
  });
});

describe("one picture and the selection", { tags: ["sanity"] }, () => {
  test("with several picked, steps through those, which stay picked", async () => {
    const store = await open();
    act(() => {
      store.pick("/pics/trip/f.jpg");
      store.select(["/pics/trip/b.jpg", "/pics/trip/d.jpg", "/pics/trip/e.jpg"]);
      store.setView("single");
    });
    // The keyboard was on a picture not picked: Single opens on the first picked.
    expect(named()).toBe("b.jpg");
    expect(within(single()).getByText("1 of 3 selected")).toBeTruthy();
    press("ArrowRight");
    expect(named()).toBe("d.jpg");
    fireEvent.click(single().querySelector('[data-id="/pics/trip/e.jpg"]') as HTMLElement);
    expect(named()).toBe("e.jpg");
    expect(store.get().selected.size).toBe(3);
    expect(single().querySelectorAll(".single-strip .tile[aria-pressed=true]")).toHaveLength(3);
  });

  test("with one picked but hidden, the picture shown becomes the one picked", async () => {
    const store = await open();
    act(() => {
      store.pick("/pics/trip/f.jpg");
      store.setFilter({ words: "a.jpg" });
      store.setView("single");
    });
    expect(named()).toBe("a.jpg");
    expect([...store.get().selected]).toEqual(["/pics/trip/a.jpg"]);
  });

  test("the arrow buttons keep their own focus, and the arrow keys still move from them", async () => {
    await open();
    fireEvent.doubleClick(tile("a.jpg"));
    const after = screen.getByRole("button", { name: "The picture after" });
    after.focus();
    fireEvent.click(after);
    expect(named()).toBe("b.jpg");
    expect(document.activeElement).toBe(after);
    fireEvent.keyDown(after, { key: "ArrowRight" });
    expect(named()).toBe("c.jpg");
    // Space on the button is the button's.
    fireEvent.keyDown(after, { key: " " });
    expect(document.querySelector(".single")).toBeTruthy();
  });

  test("with several picked and only one shown, the hidden ones stay picked", async () => {
    const store = await open();
    act(() => {
      store.select(["/pics/trip/a.jpg", "/pics/trip/d.jpg"]);
      store.setFilter({ words: "a.jpg" });
      store.setView("single");
    });
    expect(named()).toBe("a.jpg");
    expect(within(single()).getByText("1 of 1 selected")).toBeTruthy();
    expect(store.get().selected.size).toBe(2);
    // None of them shown: Single shows what is, and still drops nothing.
    act(() => store.setFilter({ words: "c.jpg" }));
    expect(named()).toBe("c.jpg");
    expect(within(single()).getByText("1 of 1")).toBeTruthy();
    press("ArrowRight");
    expect(store.get().selected.size).toBe(2);
  });
});

describe("one picture's keys", { tags: ["sanity"] }, () => {
  test("arrows move, Page Down moves from a field and keeps its place, Space goes back", async () => {
    const store = await open();
    fireEvent.doubleClick(tile("a.jpg"));
    press("ArrowRight");
    expect(named()).toBe("b.jpg");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(named()).toBe("a.jpg");
    press("ArrowRight", { metaKey: true });
    press("x");
    expect(named()).toBe("a.jpg");
    // A field in the right column keeps the cursor as the picture changes.
    caption().focus();
    fireEvent.keyDown(caption(), { key: "PageDown" });
    expect(named()).toBe("b.jpg");
    await waitFor(() => expect(document.activeElement).toBe(caption()));
    // An arrow in a field is the field's.
    fireEvent.keyDown(caption(), { key: "ArrowRight" });
    expect(named()).toBe("b.jpg");
    caption().blur();
    press("PageUp");
    expect(named()).toBe("a.jpg");
    press(" ");
    expect(store.get().view).toBe("gallery");
  });

  test("the last picture goes no further", async () => {
    const store = await open();
    act(() => {
      store.pick("/pics/trip/f.jpg");
      store.setView("single");
    });
    press("ArrowRight");
    expect(named()).toBe("f.jpg");
  });
});

describe("a picture's faces", { tags: ["sanity"] }, () => {
  test("a picture alone, a sidecar, a film, a PDF and a file with no kind", () => {
    const st = stack("clip.mp4", undefined, {
      files: ["clip.xmp", "notes.pdf", "README", "VID_1.insv"],
    });
    const kinds = ["video", "sidecar", "pdf", "other", "source"] as const;
    const files = st.files.map((f, i) => ({ ...f, kind: kinds[i] as (typeof kinds)[number] }));
    const p: Picture = { id: st.id, where: "local", facts: st.facts, stack: { ...st, files } };
    expect(facesOf(p).map((f) => [f.name, f.src !== undefined, f.film === true])).toEqual([
      ["Film .mp4", true, true],
      ["Sidecar .xmp", false, false],
      ["PDF .pdf", true, false],
      ["File", false, false],
      ["360 film .insv", false, false],
    ]);
    const jpg = stack("only.jpg", undefined);
    expect(facesOf({ id: jpg.id, where: "local", facts: jpg.facts, stack: jpg })[0]?.name).toBe(
      "Picture .jpg",
    );
    const film = cloudPicture(3);
    const cloudFilm = {
      ...film,
      cloud: { ...(film.cloud as NonNullable<Picture["cloud"]>), kind: "video" as const },
    };
    expect(facesOf(cloudFilm)).toEqual([expect.objectContaining({ name: "Web copy", film: true })]);
    const file = {
      ...film,
      cloud: { ...(film.cloud as NonNullable<Picture["cloud"]>), kind: "file" as const },
    };
    expect(facesOf(file)).toEqual([]);
  });

  test("a face with no picture says so, and a picture with no face too", async () => {
    const sidecar = stack("only.xmp", "2024-12-28T08:00:00");
    const cloudFile = cloudPicture(4, "2024-12-28T08:30:00");
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [
          {
            id: sidecar.id,
            where: "local",
            facts: sidecar.facts,
            day: "2024-12-28",
            stack: {
              ...sidecar,
              standings: [{ to: ANT, status: "ready" }],
              files: [
                {
                  ...(sidecar.files[0] as NonNullable<Picture["stack"]>["files"][number]),
                  kind: "sidecar",
                },
              ],
            },
          },
          { ...cloudFile, cloud: { ...cloudFile.cloud, kind: "file" } },
          ...TRIP_MEDIA.pictures,
        ],
      },
    ];
    const store = await open();
    act(() => {
      store.pick(sidecar.id);
      store.setView("single");
    });
    expect(within(single()).getByText("only.xmp has no picture to show.")).toBeTruthy();
    press("ArrowRight");
    expect(within(single()).getByText("This picture has no file to show.")).toBeTruthy();
  });

  test("a 360 camera's film shows once it is exported", async () => {
    const clip = stack("VID_1.insv", "2024-12-28T08:00:00", {
      standings: [{ to: ANT, status: "blocked" }],
    });
    const files = clip.files.map((f) => Object.assign({}, f, { kind: "source" as const }));
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [{ id: clip.id, where: "local", facts: clip.facts, stack: { ...clip, files } }],
      },
    ];
    const store = await open(null);
    act(() => store.openAlbum(ANT));
    // Blocked until exported: the filter shows it alone.
    act(() => store.setFilter({ values: { sync: ["blocked"] } }));
    act(() => store.setView("single"));
    await waitFor(() =>
      expect(
        within(single()).getByText("VID_1.insv shows once its camera's app exports it."),
      ).toBeTruthy(),
    );
  });

  test("a local film plays from its file", async () => {
    const clip = stack("clip.mp4", "2024-12-28T08:00:00", {
      standings: [{ to: ANT, status: "ready" }],
    });
    const files = clip.files.map((f) => Object.assign({}, f, { kind: "video" as const }));
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [{ id: clip.id, where: "local", facts: clip.facts, stack: { ...clip, files } }],
      },
    ];
    const store = await open(null);
    act(() => store.openAlbum(ANT));
    act(() => store.setView("single"));
    const film = await waitFor(() => single().querySelector("video") as HTMLVideoElement);
    expect(film.getAttribute("src")).toBe("/api/film?file=%2Fpics%2Ftrip%2Fclip.mp4");
    expect(film.getAttribute("poster")).toContain("clip.mp4");
  });

  test("a film shows its mark", async () => {
    const film = cloudPicture(5, "2024-12-28T08:00:00");
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, pictures: [{ ...film, cloud: { ...film.cloud, kind: "video" } }] },
    ];
    const store = await open(null);
    act(() => store.openAlbum(ANT));
    act(() => store.setView("single"));
    await waitFor(() => expect(single().querySelector(".single-picture .tile-film")).toBeTruthy());
    expect(single().querySelector("video")).toBeNull();
  });

  test("a record's film plays from its web copy", async () => {
    const film = cloudPicture(6, "2024-12-28T08:00:00");
    const play = "https://media.example/films/6-1080.mp4";
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [{ ...film, cloud: { ...film.cloud, kind: "video", film: play } }],
      },
    ];
    const store = await open(null);
    act(() => store.openAlbum(ANT));
    act(() => store.setView("single"));
    const video = await waitFor(() => single().querySelector("video") as HTMLVideoElement);
    expect(video.getAttribute("src")).toBe(play);
  });
});
