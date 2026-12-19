// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Exclude from album: the selected pictures' files go on their folder's Excluded list, and Undo
// takes the same names off again.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Local } from "../../../../src/app/albums/local.ts";
import type { Picture } from "../../../../src/page/api.ts";
import {
  alsoExcluded,
  excludable,
  exclusionsOf,
  withExclusions,
} from "../../../../src/page/select/exclude.ts";
import { albumColumnRoutes, LOCAL } from "../../../helpers/albums.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";
import { open, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

const [a, b, , cloud] = TRIP_MEDIA.pictures as Picture[];

/** The selection bar. */
const bar = (): HTMLElement => screen.getByRole("toolbar", { name: "Selection" });

/** The selection bar's Exclude from album. */
const button = (): HTMLElement => within(bar()).getByRole("button", { name: "Exclude from album" });

describe("excluding", { tags: ["smoke"] }, () => {
  test("each picture's files go on the nearest attached folder that holds it", () => {
    const local: Local = {
      ...LOCAL,
      albums: {
        [ANT]: [
          { path: "/pics", skip: ["B.JPG"] },
          { path: "/pics/trip", skip: [] },
        ],
      },
    };
    const exclusions = exclusionsOf(local, ANT, [a, b, cloud, a] as Picture[]);
    expect(Object.fromEntries(exclusions)).toEqual({ "/pics/trip": ["a.jpg", "a.CR3", "b.jpg"] });
    // Names already on a list stay out, so Undo leaves them there.
    const outer = exclusionsOf(
      { ...local, albums: { [ANT]: [{ path: "/pics", skip: ["B.JPG"] }] } },
      ANT,
      [b] as Picture[],
    );
    expect(outer.size).toBe(0);
    // A picture in none of the album's folders has nothing to exclude.
    const elsewhere = { ...local, albums: { [ANT]: [{ path: "/other", skip: [] }] } };
    expect(exclusionsOf(elsewhere, ANT, [a] as Picture[]).size).toBe(0);
    expect(excludable(local, ANT, [a, cloud] as Picture[])).toBe(1);
    expect(excludable(undefined, ANT, [a] as Picture[])).toBe(0);
    expect(excludable(local, "studio/albums/none", [a] as Picture[])).toBe(0);
    const added = withExclusions(local, ANT, exclusions);
    expect(added.albums[ANT]?.map((f) => f.skip)).toEqual([["B.JPG"], ["a.jpg", "a.CR3", "b.jpg"]]);
    expect(withExclusions(added, ANT, exclusions, true).albums[ANT]).toEqual(local.albums[ANT]);
    expect(withExclusions(local, "studio/albums/none", exclusions)).toBe(local);
  });

  test("names the pictures elsewhere in the folder that share a name and go too", () => {
    const lead = a?.stack?.files[0] as NonNullable<Picture["stack"]>["files"][number];
    const twin = {
      ...a,
      id: "twin",
      stack: { ...a?.stack, files: [{ ...lead, file: "/pics/trip/sub/a.jpg" }] },
    } as Picture;
    const exclusions = new Map([["/pics/trip", ["a.jpg"]]]);
    const all = [a, b, cloud, twin] as Picture[];
    expect(alsoExcluded(exclusions, all, new Set([(a as Picture).id]))).toBe(1);
    expect(alsoExcluded(exclusions, all, new Set([(a as Picture).id, "twin"]))).toBe(0);
  });

  test("from the selection bar, with Undo in the toast", async () => {
    albumColumnRoutes(win.routes);
    const puts: Local[] = [];
    const put = win.routes["PUT /local"];
    win.routes["PUT /local"] = (call) => {
      puts.push((call.body as { local: Local }).local);
      return (put as NonNullable<typeof put>)(call);
    };
    const store = await open();
    fireEvent.click(tile("IMG_9.jpg"));
    // A picture with no file here can't be excluded.
    await waitFor(() => expect(button()).toHaveProperty("disabled", true));
    fireEvent.click(tile("a.jpg"), { metaKey: true });
    await waitFor(() => expect(button()).toHaveProperty("disabled", false));
    fireEvent.click(button());
    await screen.findByText("1 picture excluded from the album");
    expect(screen.getByText(/Sync won't remove copies already on the site\.$/)).toBeTruthy();
    expect(puts[0]?.albums[ANT]?.[0]?.skip).toEqual(["a.jpg", "a.CR3"]);
    // Once excluded, asking again says so and writes nothing.
    fireEvent.click(button());
    expect(await screen.findByText("These pictures are already excluded.")).toBeTruthy();
    expect(puts).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(puts[1]?.albums[ANT]?.[0]?.skip).toEqual([]));
    act(() => store.clear());
  });

  test("says so when the settings refuse it", async () => {
    albumColumnRoutes(win.routes);
    win.routes["PUT /local"] = () => [400, { error: "the settings changed" }];
    await open();
    fireEvent.click(tile("a.jpg"));
    await waitFor(() => expect(button()).toHaveProperty("disabled", false));
    fireEvent.click(button());
    expect(await screen.findByText("Not excluded: the settings changed")).toBeTruthy();
  });
});
