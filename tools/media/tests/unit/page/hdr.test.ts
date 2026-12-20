// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// HDR photos in the app: the tile's mark, the Dynamic range filter, the right column's line and
// note, and the full-window preview's HDR/SDR switch.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../src/page/api.ts";
import { countsOf, FILE_FACET } from "../../../src/page/filters/facets.ts";
import { colorLines, NOT_KEPT, NOTES, notesOf, rangeOf } from "../../../src/page/filters/range.ts";
import { facesOf } from "../../../src/page/views/single/index.tsx";
import { NO_FILTER } from "../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../helpers/page.ts";
import { open, tile, useWindow, win } from "../../helpers/window.ts";

useWindow();

/**
 * The trip's pictures: the first exported with HDR in Display P3, with a 16-bit Adobe RGB print
 * file, and big enough to print; the third an HDR file that loses it, with no profile.
 */
const ranged = (): Picture[] =>
  TRIP_MEDIA.pictures.map((p, i) => {
    if (!p.stack) return p;
    if (i === 0)
      return {
        ...p,
        stack: {
          ...p.stack,
          range: "hdr",
          width: 6000,
          height: 4000,
          color: { profile: "Display P3", bits: 8 },
          print: { file: "/pics/trip/a.tif", profile: "Adobe RGB (1998)", bits: 16 },
        },
      };
    if (i === 2) return { ...p, stack: { ...p.stack, range: "lost", color: { bits: 8 } } };
    return p;
  });

/** The picture the full-window preview shows. */
const img = (): HTMLImageElement =>
  document.querySelector(".single-picture img") as HTMLImageElement;

/** Opens the trip with its pictures ranged. */
const openRanged = () => {
  win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: ranged() }];
  return open();
};

describe("a photo's dynamic range", { tags: ["sanity"] }, () => {
  test("comes from its leader, else from what the site was sent; films have none", () => {
    const [hdr, , lost, cloud] = ranged() as [Picture, Picture, Picture, Picture];
    expect([rangeOf(hdr), rangeOf(lost), rangeOf(TRIP_MEDIA.pictures[1] as Picture)]).toEqual([
      "hdr",
      "lost",
      "sdr",
    ]);
    expect(rangeOf(cloud)).toBe("sdr");
    const sent = {
      ...cloud,
      cloud: { ...(cloud.cloud as NonNullable<Picture["cloud"]>), hdr: true as const },
    };
    expect(rangeOf(sent)).toBe("hdr");
    const film = cloudPicture(3);
    expect(
      rangeOf({
        ...film,
        cloud: { ...(film.cloud as NonNullable<Picture["cloud"]>), kind: "video" },
      }),
    ).toBeUndefined();
  });

  test("the File filter counts HDR, SDR, a print file and HDR not kept, and finds each", () => {
    const all = ranged();
    const counts = countsOf(all, NO_FILTER, { album: ANT }, [FILE_FACET])["file"] ?? {};
    expect(FILE_FACET.values.map((v) => [v.name, counts[v.value]])).toEqual([
      ["HDR", 1],
      ["SDR", all.filter((p) => rangeOf(p) === "sdr").length],
      ["Has print file", 1],
      ["HDR not kept", 1],
    ]);
  });

  test("only the HDR leader's face has an HDR preview", () => {
    const [hdr, sdr] = ranged() as [Picture, Picture];
    const faces = facesOf(hdr);
    expect(faces.map((f) => f.hdr !== undefined)).toEqual(faces.map((_, i) => i === 0));
    expect(faces[0]?.hdr).toContain("size=hdr");
    expect(facesOf(sdr).some((f) => f.hdr)).toBe(false);
  });
});

describe("HDR in the window", { tags: ["sanity"] }, () => {
  test("the tiles mark HDR and a print file; the right column says the color and its notes", async () => {
    const store = await openRanged();
    expect(tile("a.jpg").querySelector(".tile-hdr")?.textContent).toBe("HDR");
    expect(tile("a.jpg").querySelector(".tile-print")?.textContent).toBe("Print");
    expect(tile("b.jpg").querySelector(".tile-hdr")).toBeNull();
    expect(tile("b.jpg").querySelector(".tile-print")).toBeNull();
    act(() => store.pick((ranged()[0] as Picture).id));
    const panel = screen.getByRole("complementary", { name: "Selected" });
    expect(within(panel).getByText("Color: Display P3 · 8-bit · HDR")).toBeTruthy();
    expect(within(panel).getByText("Print file: Adobe RGB (1998) · 16-bit TIFF")).toBeTruthy();
    expect(within(panel).queryByText(NOT_KEPT)).toBeNull();
    act(() => store.pick((ranged()[2] as Picture).id));
    expect(within(panel).getByText("Color: sRGB · 8-bit · HDR not kept")).toBeTruthy();
    expect(within(panel).getByText(NOT_KEPT)).toBeTruthy();
    expect(within(panel).getByText(NOTES.noProfile)).toBeTruthy();
  });

  test("the full-window preview shows HDR, switches to SDR, and falls back to SDR", async () => {
    await openRanged();
    fireEvent.doubleClick(tile("a.jpg"));
    const range = screen.getByRole("group", { name: "Dynamic range" });
    expect(img().getAttribute("src")).toContain("size=hdr");
    expect(img().className).toBe("single-hdr");
    fireEvent.click(within(range).getByRole("button", { name: "SDR" }));
    expect(img().getAttribute("src")).toContain("size=preview");
    expect(within(range).getByRole("button", { name: "SDR" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(range).getByRole("button", { name: "HDR" }));
    fireEvent.error(img());
    expect(img().getAttribute("src")).toContain("size=preview");
    // The RAW's tab has no switch.
    fireEvent.click(screen.getByRole("tab", { name: "RAW .CR3" }));
    expect(screen.queryByRole("group", { name: "Dynamic range" })).toBeNull();
  });
});

describe("a photo's file notes", { tags: ["sanity"] }, () => {
  test("too small to print, a print file to re-export, no profile, a print file alone", () => {
    const base = ranged()[0] as Picture;
    const stack = base.stack as NonNullable<Picture["stack"]>;
    const { print: _print, ...bare } = stack;
    const withStack = (more: Partial<NonNullable<Picture["stack"]>>): Picture => ({
      ...base,
      stack: { ...stack, ...more },
    });
    const without = (more: Partial<NonNullable<Picture["stack"]>>): Picture => ({
      ...base,
      stack: { ...bare, ...more },
    });
    expect(notesOf(base)).toEqual([]);
    expect(notesOf(withStack({ width: 2048, height: 1365 }))).toEqual([NOTES.small]);
    expect(
      notesOf(withStack({ print: { file: "a.tif", profile: "Display P3", bits: 16 } })),
    ).toEqual([NOTES.printColor]);
    expect(
      notesOf(withStack({ print: { file: "a.tif", profile: "ProPhoto RGB", bits: 8 } })),
    ).toEqual([NOTES.printColor]);
    expect(notesOf(withStack({ print: { file: "a.tif" } }))).toEqual([NOTES.printColor]);
    const alone = without({ id: "/pics/trip/z.tif" });
    expect(notesOf(alone)).toEqual([NOTES.printAlone]);
    // A photo only on the site has no file to note, nor a color line.
    const cloud = cloudPicture(5);
    expect([notesOf(cloud), colorLines(cloud)]).toEqual([[], []]);
    expect(colorLines(without({ color: { profile: "sP3C" } }))).toEqual([
      "Color: Display P3 · HDR",
    ]);
    expect(colorLines(withStack({ print: { file: "a.tif" } }))[1]).toBe("Print file: sRGB · TIFF");
  });
});
