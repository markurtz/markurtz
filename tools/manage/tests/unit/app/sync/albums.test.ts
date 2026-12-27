// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What making, renaming and deleting albums does to the local settings, and a delete that wasn't
// confirmed.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { type Local, readLocal } from "../../../../src/app/albums/local.ts";
import { readHeld, writeHeld } from "../../../../src/app/albums/held.ts";
import { waitingFile } from "../../../../src/app/cloud-edit/waiting.ts";
import { historyDir, historyFile } from "../../../../src/app/history/log.ts";
import {
  albumGone,
  albumMoved,
  attachTo,
  deleteAlbum,
  forgotten,
  renamedIn,
} from "../../../../src/app/sync/albums.ts";
import { scratch } from "../../../helpers/media.ts";
import { EMPTY, saveLocal } from "../../../helpers/settings.ts";

const A = "studio/albums/a";
const B = "studio/albums/b";
const LOCAL: Local = {
  ...EMPTY,
  albums: {
    [A]: [{ path: "/x" }],
    [B]: [{ path: "/x" }, { path: "/y" }],
  },
};

describe("the local settings of albums", { tags: ["smoke"] }, () => {
  test("a new album takes its folders, once each", () => {
    expect(attachTo(LOCAL, A, [{ path: "/x" }, { path: "/l" }])).toEqual({
      ...LOCAL,
      albums: { ...LOCAL.albums, [A]: [{ path: "/x" }, { path: "/l" }] },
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
    expect(forgotten(LOCAL, B)).toEqual({ ...EMPTY, albums: { [A]: [{ path: "/x" }] } });
    expect(forgotten(LOCAL, "studio/albums/none")).toEqual(LOCAL);
  });

  test("an album only in the settings is deleted only when its address is confirmed", async () => {
    const file = join(scratch(), "settings.yaml");
    saveLocal(LOCAL, file);
    await expect(deleteAlbum(A, false, file, {})).rejects.toThrow(`type ${A} to delete it`);
    expect(readLocal(file).albums[A]).toBeTruthy();
  });

  test("a deleted album leaves no held or waiting edits, and a moved one takes its files along", async () => {
    const file = join(scratch(), "settings.yaml");
    saveLocal(LOCAL, file);
    const keep = (album: string): void => {
      writeHeld(file, album, { held: [{ edit: { files: ["/x/a.jpg"] } }], carried: [] }, "");
      mkdirSync(historyDir(file), { recursive: true });
      writeFileSync(waitingFile(file, album), "[]\n");
      writeFileSync(historyFile(file, album), "");
    };
    keep(A);
    await deleteAlbum(A, false, file, { confirm: [A] });
    expect(readLocal(file).albums).toEqual({ [B]: LOCAL.albums[B] });
    expect(readHeld(file, A).held).toEqual([]);
    expect(existsSync(waitingFile(file, A))).toBe(false);
    // Moved: the folders, the waiting edits and the history are the new address's.
    keep(B);
    const C = "studio/albums/c";
    expect(albumMoved(file, B, C)?.albums).toEqual({ [C]: LOCAL.albums[B] });
    expect([waitingFile(file, C), historyFile(file, C)].map((f) => existsSync(f))).toEqual([
      true,
      true,
    ]);
    expect(existsSync(waitingFile(file, B))).toBe(false);
    // One with nothing kept and no folders changes nothing.
    expect(albumMoved(file, A, "studio/albums/d")).toBeUndefined();
    expect(albumGone(file, A)).toBeUndefined();
    expect(albumGone(file, C)?.albums).toEqual({});
    expect(existsSync(historyFile(file, C))).toBe(true);
  });
});
