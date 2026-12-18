// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What making, renaming and deleting albums does to the local settings, and a delete that wasn't
// confirmed.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { EMPTY, type Local, readLocal, saveLocal } from "../../../../src/app/albums/local.ts";
import { attachTo, deleteAlbum, forgotten, renamedIn } from "../../../../src/app/sync/albums.ts";
import { scratch } from "../../../helpers/media.ts";

const A = "studio/albums/a";
const B = "studio/albums/b";
const LOCAL: Local = {
  ...EMPTY,
  albums: {
    [A]: [{ path: "/x", skip: [] }],
    [B]: [
      { path: "/x", skip: [] },
      { path: "/y", skip: [] },
    ],
  },
};

describe("the local settings of albums", { tags: ["smoke"] }, () => {
  test("a new album takes its folders, once each", () => {
    expect(attachTo(LOCAL, A, [{ path: "/x" }, { path: "/l", select: "3+ stars" }])).toEqual({
      ...LOCAL,
      albums: {
        ...LOCAL.albums,
        [A]: [
          { path: "/x", skip: [] },
          { path: "/l", select: "3+ stars", skip: [] },
        ],
      },
    });
  });

  test("a renamed album keeps its folders; one with none changes nothing", () => {
    expect(Object.keys(renamedIn(LOCAL, A, "studio/albums/c").albums)).toEqual([
      B,
      "studio/albums/c",
    ]);
    expect(renamedIn(LOCAL, "studio/albums/none", A)).toBe(LOCAL);
  });

  test("a deleted album's folders are attached to it no longer, and stay where they are", () => {
    expect(forgotten(LOCAL, B)).toEqual({ ...EMPTY, albums: { [A]: [{ path: "/x", skip: [] }] } });
    expect(forgotten(LOCAL, "studio/albums/none")).toEqual(LOCAL);
  });

  test("an album only in the settings is deleted only when its address is confirmed", async () => {
    const file = join(scratch(), "settings.yaml");
    saveLocal(LOCAL, file);
    await expect(deleteAlbum(A, false, file, {})).rejects.toThrow(`type ${A} to delete it`);
    expect(readLocal(file).albums[A]).toBeTruthy();
  });
});
