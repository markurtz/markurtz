// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings as the album column changes them: folders attached, changed, taken off,
// and Local only folders added.
import { describe, expect, test } from "vitest";
import type { Local } from "../../../../src/page/api.ts";
import {
  withFolder,
  withFolders,
  withLoose,
  withoutFolder,
} from "../../../../src/page/album/local.ts";

const A = "studio/albums/a";
const B = "studio/albums/b";
const LOCAL: Local = {
  albums: { [A]: [{ path: "/x", skip: [] }], [B]: [{ path: "/x", skip: [] }] },
  loose: ["/l"],
  timeline: [],
};

describe("the local settings", { tags: ["smoke"] }, () => {
  test("a folder joins an album once, leaving Local only, and changes in place", () => {
    const joined = withFolders(LOCAL, A, ["/x", "/l"]);
    expect(joined.albums[A]).toEqual([
      { path: "/x", skip: [] },
      { path: "/l", skip: [] },
    ]);
    expect(joined.loose).toEqual([]);
    expect(withFolders(LOCAL, "studio/albums/new", ["/n"]).albums["studio/albums/new"]).toEqual([
      { path: "/n", skip: [] },
    ]);
    expect(
      withFolder(LOCAL, A, { path: "/x", select: "4+ stars", skip: ["a.jpg"] }).albums[A],
    ).toEqual([{ path: "/x", select: "4+ stars", skip: ["a.jpg"] }]);
  });

  test("a folder taken off goes back to Local only, unless another album or the list has it", () => {
    const off = withoutFolder(LOCAL, A, "/x");
    expect(off.albums).toEqual({ [B]: [{ path: "/x", skip: [] }] });
    expect(off.loose).toEqual(["/l"]);
    const last = withoutFolder(off, B, "/x");
    expect(last).toMatchObject({ albums: {}, loose: ["/l", "/x"] });
    const twice = withoutFolder({ ...LOCAL, loose: ["/x"] }, "studio/albums/none", "/x");
    expect(twice.loose).toEqual(["/x"]);
    const kept = withoutFolder(withFolders(LOCAL, A, ["/y"]), A, "/y");
    expect(kept.albums[A]).toEqual([{ path: "/x", skip: [] }]);
  });

  test("Local only folders are added once", () => {
    expect(withLoose(LOCAL, ["/l", "/m"]).loose).toEqual(["/l", "/m"]);
  });
});
