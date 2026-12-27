// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What Fill in finds for a page's pictures, as the views mark it: a sure source (a spark) or a
// best guess (a "?" with ✓), with the edits that keep a guess, and only for what a file lacks.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { guessesOf, useGuesses } from "../../../../../src/site/panel/places/guesses.ts";
import type { Suggestion } from "../../../../../src/site/panel/places/model.ts";

const GUESS_WAIT = 400;

/** A picture with files here: its facts, and its files' own (before any edit waiting). */
const pic = (
  name: string,
  facts: Record<string, unknown> = {},
  own: Record<string, unknown> = facts,
): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: { files: [{ file: `/p/${name}` }], facts: own },
  }) as unknown as Picture;

const FULL = {
  taken: "2024-12-24 10:00:00",
  zone: "-03:00",
  lat: -54.8,
  lon: -68.3,
  town: "Ushuaia",
  country: "Argentina",
};

/** What a picture is given by the one suggestion the tool finds for it. */
const guessed = async (picture: Picture, found: Omit<Suggestion, "target">) => {
  vi.stubGlobal("fetch", async () => Response.json({ suggestions: [{ target: 0, ...found }] }));
  return (await guessesOf([picture])).get(picture.id);
};

afterEach(() => vi.unstubAllGlobals());

describe("a suggestion's place or time", { tags: ["smoke"] }, () => {
  const picture = pic("a.jpg", { taken: "2024-12-24 13:10:00" });

  test("lent by a neighbor is a guess, with the edits that keep it", async () => {
    const g = (
      await guessed(picture, {
        set: { lat: "-64.7", lon: "-63.9", town: "Petermann Island", zone: "-03:00" },
        reasons: ["from IMG_5214.CR3, 4 min before", "the time zone where it was taken (X)"],
        notes: [
          { reason: "from IMG_5214.CR3, 4 min before", facts: ["place"] },
          { reason: "the time zone where it was taken (X)", facts: ["zone"], sure: true },
        ],
      })
    )?.place;
    expect(g).toMatchObject({
      how: "guess",
      text: "Petermann Island",
      reasons: ["From IMG_5214.CR3, 4 min before"],
    });
    expect(g?.accept?.[0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { lat: "-64.7", lon: "-63.9", town: "Petermann Island" },
    });
    // The edit is named for its place, with the place's reason alone.
    expect(g?.accept?.[0]?.title).toBe("Place for a.jpg (from IMG_5214.CR3, 4 min before)");
  });

  test("from the track or the place's zone is filled for you, with no accept", async () => {
    const place = (
      await guessed(picture, {
        set: { lat: "1", lon: "2", town: "T" },
        reasons: ["from the track at its time"],
        notes: [{ reason: "from the track at its time", facts: ["place"], sure: true }],
      })
    )?.place;
    expect(place).toEqual({
      how: "auto",
      text: "T",
      name: "T",
      track: true,
      reasons: ["From your track"],
      at: { lat: 1, lon: 2 },
    });
    const time = (
      await guessed(picture, {
        set: { zone: "-03:00" },
        reasons: ["the time zone where it was taken (Y)"],
        notes: [{ reason: "the time zone where it was taken (Y)", facts: ["zone"], sure: true }],
      })
    )?.time;
    expect(time).toMatchObject({
      how: "auto",
      text: "Dec 24 13:10 −03:00",
      taken: "2024-12-24 13:10:00",
      zone: "-03:00",
    });
  });

  test("a town named from the file's GPS says so; a camera clock off is a guess", async () => {
    const named = await guessed(picture, { set: { town: "U" }, reasons: [], notes: [] });
    expect(named?.place).toEqual({
      how: "auto",
      text: "U",
      name: "U",
      reasons: ["From GPS in the file"],
    });
    const time = (
      await guessed(picture, {
        set: { taken: "2024-12-24 16:10:00" },
        reasons: ["the camera clock looks +3h off: the track fits only after moving it"],
        notes: [
          {
            reason: "the camera clock looks +3h off: the track fits only after moving it",
            facts: ["taken"],
          },
        ],
      })
    )?.time;
    expect(time?.how).toBe("guess");
    expect(time?.accept).toHaveLength(1);
    // A time's edit says it is a time's.
    expect(time?.accept?.[0]?.title).toBe(
      "Time for a.jpg (the camera clock looks +3h off: the track fits only after moving it)",
    );
    expect(named?.time).toBeUndefined();
  });
});

describe("a fill that says again what the picture has", { tags: ["smoke"] }, () => {
  test("is no fill: a place you set stays yours, with no source of the fill's", async () => {
    const set = pic("s.jpg", { lat: -54.8, lon: -68.3, town: "Ushuaia", country: "AR" });
    const found = {
      set: { lat: "-54.8", lon: "-68.3", town: "Ushuaia", country: "AR" },
      reasons: ["from the track at its time"],
      notes: [{ reason: "from the track at its time", facts: ["place"], sure: true as const }],
    };
    expect(await guessed(set, found)).toBeUndefined();
  });
});

describe("the page's guesses", { tags: ["smoke"] }, () => {
  let asked: unknown[];
  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      asked.push(JSON.parse(String(init?.body)));
      return Response.json({
        suggestions: [
          {
            target: 0,
            set: { lat: "1", lon: "2", town: "T" },
            reasons: ["from X, 1 min after"],
            notes: [{ reason: "from X, 1 min after", facts: ["place"] }],
          },
          { target: 5, set: { town: "lost" }, reasons: [], notes: [] },
        ],
        gaps: [],
      });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("asks for what the files lack, with the rest as context and edits waiting as known", async () => {
    const pictures = [
      pic(
        "a.jpg",
        { taken: "2024-12-24 10:00:00", zone: "-03:00" },
        { taken: "2024-12-24 09:00:00" },
      ),
      pic("b.jpg", FULL),
      { id: "a#1", where: "cloud", facts: {}, cloud: { name: "c" } } as unknown as Picture,
    ];
    const { result } = renderHook(() => useGuesses(pictures));
    expect(result.current.guesses.size).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(asked).toEqual([
      {
        kind: "all",
        targets: [["/p/a.jpg"]],
        context: ["/p/b.jpg"],
        known: [{ file: "/p/a.jpg", set: { taken: "2024-12-24 10:00:00", zone: "-03:00" } }],
      },
    ]);
    expect(result.current.guesses.get("/p/a.jpg")?.place).toMatchObject({
      how: "guess",
      text: "T",
    });
  });

  test("a named place needs no town; a number held as text is the file's own value", async () => {
    const { town: _, ...rest } = FULL;
    const named = pic("n.jpg", { ...rest, location: "Neko Harbor" });
    // An edit waiting holds the point as text: the same point is nothing new to tell the fill.
    const held = pic(
      "h.jpg",
      { taken: "2024-12-24 10:00:00", lat: "-54.8", lon: "-68.3" },
      { taken: "2024-12-24 10:00:00", lat: -54.8, lon: -68.3 },
    );
    const { result, rerender } = renderHook(
      ({ pictures }: { pictures: readonly Picture[] }) => useGuesses(pictures),
      { initialProps: { pictures: [named] } },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(asked).toEqual([]);
    rerender({ pictures: [named, held] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(asked).toEqual([{ kind: "all", targets: [["/p/h.jpg"]], context: ["/p/n.jpg"] }]);
    // A place renamed is asked about again: its name is part of what the fill reads.
    rerender({ pictures: [pic("n.jpg", { ...rest, location: "Paradise Bay" }), held] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(asked).toHaveLength(2);
    expect(result.current.guesses.size).toBeGreaterThanOrEqual(0);
  });

  test("asks nothing when every file has its place and time", async () => {
    const { result } = renderHook(() => useGuesses([pic("b.jpg", FULL)]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(asked).toEqual([]);
    expect(result.current.guesses.size).toBe(0);
  });

  test("a fill that fails leaves no guesses", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "no" }, { status: 500 }));
    const { result } = renderHook(() => useGuesses([pic("a.jpg")]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GUESS_WAIT);
    });
    expect(result.current.guesses.size).toBe(0);
  });
});
