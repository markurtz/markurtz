// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// HDR photos in the app: the tile's mark, the Dynamic range filter, the right column's line and
// note, and the full-window preview's HDR/SDR switch.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../src/page/api.ts";
import { countsOf, RANGE_FACET } from "../../../src/page/filters/facets.ts";
import { NOT_KEPT, rangeOf } from "../../../src/page/filters/range.ts";
import { facesOf } from "../../../src/page/views/single/index.tsx";
import { NO_FILTER } from "../../../src/page/store/store.ts";
import { ANT, cloudPicture, TRIP_MEDIA } from "../../helpers/page.ts";
import { open, tile, useWindow, win } from "../../helpers/window.ts";

useWindow();

/** The trip's pictures, the first exported with HDR and the third an HDR file that loses it. */
const ranged = (): Picture[] =>
  TRIP_MEDIA.pictures.map((p, i) => {
    const range = i === 0 ? "hdr" : i === 2 ? "lost" : undefined;
    return range && p.stack ? { ...p, stack: { ...p.stack, range } } : p;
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

  test("the filter counts HDR, SDR and HDR not kept, and finds each", () => {
    const all = ranged();
    const counts = countsOf(all, NO_FILTER, { album: ANT }, [RANGE_FACET])["range"] ?? {};
    expect(RANGE_FACET.values.map((v) => [v.name, counts[v.value]])).toEqual([
      ["HDR", 1],
      ["SDR", all.filter((p) => rangeOf(p) === "sdr").length],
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
  test("the HDR tile has a mark; the right column says its range, and how to keep a lost one", async () => {
    const store = await openRanged();
    expect(tile("a.jpg").querySelector(".tile-hdr")?.textContent).toBe("HDR");
    expect(tile("b.jpg").querySelector(".tile-hdr")).toBeNull();
    act(() => store.pick((ranged()[0] as Picture).id));
    const panel = screen.getByRole("complementary", { name: "Selected" });
    expect(within(panel).getByText("Dynamic range: HDR")).toBeTruthy();
    expect(within(panel).queryByText(NOT_KEPT)).toBeNull();
    act(() => store.pick((ranged()[2] as Picture).id));
    expect(within(panel).getByText("Dynamic range: HDR not kept")).toBeTruthy();
    expect(within(panel).getByText(NOT_KEPT)).toBeTruthy();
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
