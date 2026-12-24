// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Needs you's pictures: each page with a folder here says how many pictures are blocked and why,
// judged with its held edits, and how many best guesses wait; galleries and pages with no folder
// are left out.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import type { Need } from "../../../../src/site/needs.ts";
import { allNeeds, pagesToRead, pictureNeedsOf } from "../../../../src/site/panel/needed.ts";
import { forgetKept } from "../../../../src/site/panel/pictures/model.ts";

const ALBUM = "studio/albums/drake";
const PAGE = { album: ALBUM, address: "/studio/albums/drake/", title: "Drake" };

/** A picture with files here, new to the site, with these facts. */
const picture = (id: string, given: Record<string, unknown> = {}): Picture => {
  const facts = { who: [], what: [], scene: [], keywords: [], ...given };
  return {
    id: `/f/${id}`,
    where: "local",
    mark: "new",
    facts,
    stack: { files: [{ file: `/f/${id}`, name: id }], standings: [], sources: [], facts },
  } as unknown as Picture;
};

const FULL = { alt: "Ice", taken: "2024:12:24 10:18:00", zone: "-03:00", town: "Ushuaia" };

let held: unknown[] = [];
let fills: unknown[] = [];

beforeEach(() => {
  held = [];
  fills = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.replace(/^.*\/_manage\/api/, "");
    if (path.startsWith("/held")) return Response.json({ held, carried: [], version: 1 });
    if (path.startsWith("/albums/media"))
      return Response.json({
        pictures: [
          picture("a.jpg", FULL),
          picture("b.jpg", { ...FULL, alt: undefined }),
          picture("c.jpg", { ...FULL, alt: undefined }),
          picture("d.jpg", { ...FULL, town: undefined }),
          picture("e.jpg", { alt: "Sea" }),
        ],
      });
    if (path.startsWith("/places/fill")) return Response.json({ suggestions: fills });
    return Response.json({ error: "no route" }, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  forgetKept();
});

describe("what the pictures need", { tags: ["smoke"] }, () => {
  test("blocked pictures by what they need, judged with the edits held for them", async () => {
    held = [{ title: "Words of c.jpg", edit: { files: ["/f/c.jpg"], set: { alt: "Seals" } } }];
    expect((await pictureNeedsOf(PAGE)).map((n) => [n.kind, n.message, n.row])).toEqual([
      ["blocked", "1 picture · Needs words", "pictures"],
      ["blocked", "1 picture · Needs a place", "pictures"],
      ["blocked", "1 picture · Needs a time and a place", "pictures"],
    ]);
  });

  test("the best guesses still to check, counted once for the page", async () => {
    // One guessed from a neighbour (to check), one from the track (sure, not counted).
    fills = [
      {
        target: 0,
        set: { country: "Argentina" },
        reasons: [],
        notes: [{ reason: "from a picture 40 min before", facts: ["country"] }],
      },
      {
        target: 1,
        set: { country: "Argentina" },
        reasons: [],
        notes: [{ reason: "from the track at its time", facts: ["country"], sure: true }],
      },
    ];
    const needs = await pictureNeedsOf(PAGE);
    expect(needs.filter((n) => n.kind === "guess").map((n) => n.message)).toEqual([
      "1 best guess to check",
    ]);
  });

  test("only pages with a folder here, never a client gallery", () => {
    const pages = [
      PAGE,
      { ...PAGE, album: "studio/albums/away" },
      { ...PAGE, album: "studio/clients/x" },
    ];
    const list = {
      albums: [
        { id: ALBUM, folders: 1 },
        { id: "studio/albums/away", folders: 0 },
        { id: "studio/clients/x", folders: 2 },
      ],
      problems: [],
    } as never;
    expect(pagesToRead(pages, list).map((p) => p.album)).toEqual([ALBUM]);
  });

  test("the server's needs and the pictures', page by page, Home first", () => {
    const site = [
      { address: "/b/", title: "B", row: "details", message: "x", kind: "failed" },
      { address: "/", title: "Home", row: "details", message: "y", kind: "held" },
    ] as Need[];
    const pictures = [
      {
        address: "/a/",
        title: "A",
        row: "pictures",
        message: "2 pictures · Needs words",
        kind: "blocked",
      },
      {
        address: "/b/",
        title: "B",
        row: "pictures",
        message: "1 best guess to check",
        kind: "guess",
      },
    ] as const;
    expect(allNeeds(site, pictures).map((n) => [n.address, n.kind])).toEqual([
      ["/", "held"],
      ["/a/", "blocked"],
      ["/b/", "failed"],
      ["/b/", "guess"],
    ]);
  });
});
