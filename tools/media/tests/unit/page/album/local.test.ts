// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings as the album column changes them: folders attached, changed and taken off.
import { describe, expect, test } from "vitest";
import type { Local } from "../../../../src/page/api.ts";
import {
  folderFor,
  withExcluded,
  withFolder,
  withFolders,
  withFolderSet,
  withoutFolder,
} from "../../../../src/page/album/local.ts";

const A = "studio/albums/a";
const B = "studio/albums/b";
const LOCAL: Local = {
  albums: { [A]: [{ path: "/x", skip: [] }], [B]: [{ path: "/x", skip: [] }] },
  timeline: [],
};

describe("the local settings", { tags: ["smoke"] }, () => {
  test("a folder joins an album once, and changes in place", () => {
    const joined = withFolders(LOCAL, A, ["/x", "/l"]);
    expect(joined.albums[A]).toEqual([
      { path: "/x", skip: [] },
      { path: "/l", skip: [] },
    ]);
    expect(withFolders(LOCAL, "studio/albums/new", ["/n"]).albums["studio/albums/new"]).toEqual([
      { path: "/n", skip: [] },
    ]);
    expect(
      withFolder(LOCAL, A, { path: "/x", select: "4+ stars", skip: ["a.jpg"] }).albums[A],
    ).toEqual([{ path: "/x", select: "4+ stars", skip: ["a.jpg"] }]);
  });

  test("a folder taken off leaves that album only, and an album with none left goes", () => {
    const off = withoutFolder(LOCAL, A, "/x");
    expect(off.albums).toEqual({ [B]: [{ path: "/x", skip: [] }] });
    expect(withoutFolder(off, B, "/x")).toEqual({ albums: {}, timeline: [] });
    expect(withoutFolder(LOCAL, "studio/albums/none", "/x")).toEqual(LOCAL);
    const kept = withoutFolder(withFolders(LOCAL, A, ["/y"]), A, "/y");
    expect(kept.albums[A]).toEqual([{ path: "/x", skip: [] }]);
  });
});

describe("a folder's own settings", { tags: ["smoke"] }, () => {
  test("change one at a time, a setting back at its default leaving the file", () => {
    const off = withFolderSet(LOCAL, A, "/x", { subfolders: false, skipFolders: ["RAW"] });
    expect(off.albums[A]).toEqual([
      { path: "/x", skip: [], subfolders: false, skipFolders: ["RAW"] },
    ]);
    const back = withFolderSet(off, A, "/x", { subfolders: undefined, select: "3+ stars" });
    expect(back.albums[A]).toEqual([
      { path: "/x", skip: [], skipFolders: ["RAW"], select: "3+ stars" },
    ]);
    // A folder the album doesn't have is left alone.
    expect(withFolderSet(LOCAL, A, "/nope", { subfolders: false })).toBe(LOCAL);
  });

  test("files are excluded by hand on the folder they come in by, and included again", () => {
    const nested: Local = {
      albums: {
        [A]: [
          { path: "/x", skip: [] },
          { path: "/x/in", skip: ["Old.jpg"] },
        ],
      },
      timeline: [],
    };
    expect(folderFor(nested, A, "/x/in/deep/a.jpg")).toBe("/x/in");
    expect(folderFor(nested, A, "/x/b.jpg")).toBe("/x");
    expect(folderFor(nested, A, "/elsewhere/c.jpg")).toBeUndefined();
    expect(folderFor(nested, B, "/x/b.jpg")).toBeUndefined();
    const out = withExcluded(nested, A, ["/x/b.jpg", "/x/in/old.jpg", "/elsewhere/c.jpg"]);
    expect(out.albums[A]).toEqual([
      { path: "/x", skip: ["b.jpg"] },
      { path: "/x/in", skip: ["old.jpg"] },
    ]);
    // Once only, whatever its case.
    expect(withExcluded(out, A, ["/x/B.jpg"]).albums[A]?.[0]).toEqual({
      path: "/x",
      skip: ["B.jpg"],
    });
    expect(withExcluded(out, A, ["/x/b.jpg"], false).albums[A]?.[0]).toEqual({
      path: "/x",
      skip: [],
    });
  });
});
