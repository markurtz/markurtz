// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings as the album column changes them: folders attached, changed and taken off.
import { describe, expect, test } from "vitest";
import type { Local } from "../../../../src/page/api.ts";
import { withFolder, withFolders, withoutFolder } from "../../../../src/page/album/local.ts";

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
