// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test, vi } from "vitest";
import type { AlbumSync } from "../../../../../src/app/sync/plan.ts";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  besidesOf,
  cloudChanges,
  tickPictures,
} from "../../../../../src/site/panel/pictures/model.ts";
import { parseTag } from "../../../../../src/site/panel/pictures/Cells.tsx";
import {
  camerasOf,
  gearOf,
  groupsOf,
  stateOf,
} from "../../../../../src/site/panel/pictures/shape.ts";
import { PICTURE_WORDS } from "../../../../../src/site/panel/words.ts";
import { WORKSPACE_WORDS } from "../../../../../src/site/panel/pictures/words.ts";

/** A picture with files here, taken by this camera at this town. */
const shot = (id: string, camera: string, town: string): Picture =>
  ({
    id: `/f/${id}`,
    where: "local",
    facts: { who: [], what: [], scene: [], keywords: [], town, taken: "2024-12-24 10:00:00" },
    stack: {
      files: [{ file: `/f/${id}`, name: id }],
      standings: [],
      sources: [],
      gear: [
        { kind: "camera", name: camera },
        { kind: "lens", name: "RF 24-105mm" },
      ],
    },
  }) as unknown as Picture;

describe("what a run changes besides the pictures", { tags: ["smoke"] }, () => {
  test("new labels in the panel's words and the page's facts, never Toolkit's gear", () => {
    const sync = {
      parts: [
        {
          newTags: ["scene|Harbor", "plain"],
          newGear: ["Canon EOS R8"],
          albumFacts: { camera: "Canon EOS R8" },
        },
        { gallery: true },
      ],
    } as unknown as AlbumSync;
    expect(besidesOf(sync)).toEqual([
      "New tags join the site's labels: Scene: Harbor, plain",
      "This page's facts: camera: Canon EOS R8",
    ]);
  });

  test("an edit of a picture only the site has: a fact cleared is set empty", () => {
    expect(
      cloudChanges([
        {
          title: "t",
          edit: {
            files: [],
            cloud: [{ album: "a", entry: "1" }],
            set: { alt: "x" },
            clear: ["caption"],
          },
        },
        { title: "f", edit: { files: ["/f/a.jpg"], set: { alt: "y" } } },
      ]),
    ).toMatchObject([{ id: "held-0", set: { alt: "x", caption: "" }, add: [], remove: [] }]);
  });
});

describe("a tag typed", { tags: ["smoke"] }, () => {
  test("in its group, or the one typed in front; nothing for nothing", () => {
    expect(parseTag("  ", "what")).toBeUndefined();
    expect(parseTag("Ice", "what")).toBe("what|Ice");
    expect(parseTag("who: Ana", "what")).toBe("who|Ana");
  });
});

describe("cameras and gear", { tags: ["smoke"] }, () => {
  test("cameras most pictures first; gear by Toolkit's names; a day headed by its most place", () => {
    const pictures = [
      shot("a.jpg", "GoPro", "Ushuaia"),
      shot("b.jpg", "R8", "Drake"),
      shot("c.jpg", "R8", "Drake"),
    ];
    expect(camerasOf(pictures)).toEqual(["R8", "GoPro"]);
    expect(gearOf(pictures[1] as Picture)).toBe("R8 · RF 24-105mm");
    const items = pictures.map((picture) => ({
      picture,
      state: stateOf(picture, { album: "studio/albums/drake", placed: true, wantsAlt: true }),
    }));
    expect(groupsOf(items, "day", "time")[0]?.more).toBe("Drake");
  });
});

describe("the pictures' words", { tags: ["smoke"] }, () => {
  test("each says what it counts or names", () => {
    const P = PICTURE_WORDS;
    expect(P.unread("no disk")).toBe("The pictures can't be read: no disk");
    expect(P.picked(2)).toBe("2 picked");
    expect(P.filmOf("a.mp4")).toBe("a.mp4, played from its file");
    expect(P.heldOut(1)).toMatch(/^1 /);
    expect(P.removeTag("Ice")).toBe("Remove tag Ice");
    expect(P.tagAdded("Ice")).toBe("Tag Ice added");
    expect(P.tagRemoved("Ice")).toBe("Tag Ice removed");
    expect(P.offline(["/Volumes/A"])).toContain("/Volumes/A");
    expect(P.heldEdit("Words")).toBe("Words: waiting for Save edits.");
    const W = WORKSPACE_WORDS;
    expect(W.shownOf(2, 5)).toContain("2");
    expect(W.newN(2)).toBe("2 new");
    expect(W.changedN(1)).toBe("1 changed");
    expect(W.written(2)).toBe("Written into 2 files");
  });
});

describe("a tick as the list is told it", { tags: ["smoke"] }, () => {
  test("a file edited since it went up goes with the site's copy of it", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return Promise.resolve(Response.json({ stamp: "next" }));
    });
    const file = { file: "/shots/a.jpg", name: "a.jpg", kind: "image" };
    const edited = {
      fingerprint: "b".repeat(64),
      stack: { files: [file, { ...file, file: "/shots/a.cr3", kind: "source" }] },
      cloud: { name: "a.jpg", fingerprint: "a".repeat(64) },
    } as unknown as Picture;
    const same = { ...edited, fingerprint: "a".repeat(64) } as Picture;
    // One only the site has is known by the site's name.
    const sites = { id: "antarctica#4", cloud: { name: "d.jpg" } } as unknown as Picture;
    try {
      expect(
        await tickPictures("studio/albums/antarctica", "was", [edited, same, sites], false),
      ).toBe("next");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(sent).toEqual([
      {
        album: "studio/albums/antarctica",
        stamp: "was",
        off: [
          { fingerprint: "b".repeat(64), name: "a.jpg", file: "/shots/a.jpg" },
          { fingerprint: "a".repeat(64), name: "a.jpg" },
          { fingerprint: "a".repeat(64), name: "a.jpg", file: "/shots/a.jpg" },
          { name: "d.jpg" },
        ],
      },
    ]);
  });
});
