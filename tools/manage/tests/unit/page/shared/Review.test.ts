// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A write's review: each field's change, the guesses to accept, then the write.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Previewed, Written } from "../../../../src/page/api.ts";
import { Review } from "../../../../src/page/shared/Review.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../../helpers/page.ts";

afterEach(tidyPage);

/** A fixer's preview of two pictures. */
const FIX: Previewed = {
  id: "7",
  title: "Places for 2 pictures",
  choose: true,
  changes: [
    { file: "/pics/trip/b.jpg", field: "town", from: "", to: "Ushuaia", key: "b place" },
    { file: "/pics/trip/b.jpg", field: "lat", from: "", to: "-54.8", key: "b place" },
    { file: "/pics/trip/c.jpg", field: "zone", from: "-03:00", to: "", key: "c time" },
  ],
  guesses: [
    { file: "/pics/trip/b.jpg", facts: ["town"], reason: "near a.jpg", round: 2 },
    { file: "/pics/trip/c.jpg", facts: ["zone"], reason: "from its place" },
  ],
  gaps: [{ file: "/pics/trip/e.jpg", facts: ["town", "zone"] }],
  conflicts: [{ file: "/pics/trip/f.jpg", fact: "zone", values: ["+01:00", "+02:00"] }],
  rounds: 2,
  skipped: ["/pics/trip/notes.txt"],
  records: { files: 1, items: ["studio/albums/antarctica"] },
  held: [],
  pictures: false,
};

/** What a write did. */
const WROTE: Written = {
  written: 2,
  failed: [{ file: "/pics/trip/c.jpg", error: "locked" }],
  lightroom: ["/pics/trip"],
  log: "L1",
};

const open = (preview: Previewed, routes: Routes = {}) => {
  const calls: Call[] = fakeBrowser(routes);
  const onClose = vi.fn<() => void>();
  const onWritten = vi.fn<(title: string, done: Written) => void>();
  show(createElement(Review, { preview, onClose, onWritten }));
  return { calls, onClose, onWritten };
};

/** The write button, whatever its count. */
const writeButton = (): HTMLButtonElement =>
  screen.getByRole("button", { name: /^Save \d/ }) as HTMLButtonElement;

describe("review", { tags: ["smoke"] }, () => {
  test("shows each picture of a choice a picture at a time", async () => {
    const B = "/pics/trip/b.jpg\u0000who";
    const C = "/pics/trip/c.jpg\u0000who";
    const { calls } = open(
      {
        ...FIX,
        title: "Who › Ana for 2 pictures of Ana",
        pictures: true,
        rounds: 0,
        guesses: [],
        gaps: [{ file: "/pics/trip/b.jpg", facts: ["town"] }],
        conflicts: [],
        skipped: [],
        changes: [
          { file: "/pics/trip/b.jpg", field: "who", from: "", to: "Ana", key: B },
          { file: "/pics/trip/b.CR3", field: "who", from: "", to: "Ana", key: B },
          { file: "/pics/trip/c.jpg", field: "who", from: "", to: "Ana", key: C },
        ],
      },
      { "POST /previews/7/write": () => [200, WROTE] },
    );
    // One picture each: a paired RAW shows under its picture, and what's missing isn't listed.
    expect(document.querySelectorAll(".edits-picture img")).toHaveLength(2);
    // Each value is a row: picture, fact, now and after.
    expect(screen.getByRole("columnheader", { name: "After" })).toBeTruthy();
    expect(screen.getAllByText("Ana")).toHaveLength(3);
    expect(screen.queryByText(/still has no/)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select every picture" }));
    // A picture's files go together, under one box.
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("checkbox")[2] as HTMLElement);
    fireEvent.click(writeButton());
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ accept: [C] });
  });

  test("lets guesses be accepted one by one or all at once, then writes them", async () => {
    const { calls, onClose, onWritten } = open(FIX, {
      "POST /previews/7/write": () => [200, WROTE],
    });
    expect(screen.getByRole("dialog", { name: "Places for 2 pictures" })).toBeTruthy();
    expect(screen.getByText("3 edits in 2 files · settled in 2 rounds")).toBeTruthy();
    expect(screen.getByText("b.jpg: Round 2: near a.jpg")).toBeTruthy();
    expect(screen.getByText("c.jpg: from its place")).toBeTruthy();
    expect(
      screen.getByText("f.jpg: zone kept going +01:00, then +02:00, so it stays."),
    ).toBeTruthy();
    expect(screen.getByText("e.jpg still has no town, zone.")).toBeTruthy();
    expect(screen.getByText("Records too: studio/albums/antarctica.")).toBeTruthy();
    expect(screen.getByText("Left alone: notes.txt.")).toBeTruthy();
    const every = screen.getByRole("checkbox", { name: "Accept every guess" });
    fireEvent.click(every);
    expect(writeButton().disabled).toBe(true);
    expect(writeButton().textContent).toBe("Save 0 edits");
    fireEvent.click(every);
    expect(writeButton().textContent).toBe("Save 3 edits");
    // A place's facts go together, under one box: unticking it leaves out the town and the lat.
    const boxes = screen.getAllByRole("checkbox").slice(1);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]?.getAttribute("aria-label")).toBe("Write Town for b.jpg");
    fireEvent.click(boxes[0] as HTMLElement);
    expect(writeButton().textContent).toBe("Save 1 edit");
    fireEvent.click(boxes[1] as HTMLElement);
    fireEvent.click(boxes[0] as HTMLElement);
    fireEvent.click(boxes[1] as HTMLElement);
    expect(writeButton().textContent).toBe("Save 3 edits");
    fireEvent.click(writeButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.at(-1)?.body).toEqual({ accept: ["b place", "c time"] });
    expect(onWritten).toHaveBeenCalledWith("Places for 2 pictures", WROTE);
  });

  test("shows a tag by its levels, not its raw path", () => {
    open({
      ...FIX,
      choose: false,
      changes: [
        { file: "/pics/trip/b.jpg", field: "what", from: "", to: "Birds|Penguin", key: "b what" },
      ],
      guesses: [],
    });
    expect(screen.getByText("Birds › Penguin")).toBeTruthy();
  });

  test("writes an edit whole, and says why a write failed", async () => {
    const { calls, onClose } = open(
      {
        ...FIX,
        choose: false,
        changes: FIX.changes.slice(0, 1),
        guesses: [],
        gaps: [],
        conflicts: [],
        skipped: [],
        records: { files: 0, items: [] },
      },
      {
        "POST /previews/7/write": () => [400, { error: "that preview is gone: preview it again" }],
      },
    );
    expect(screen.getByText("1 edit in 1 file")).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Save 1 edit" }));
    expect(await screen.findByText("that preview is gone: preview it again")).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  test("says which fields an undo leaves alone", () => {
    open({
      ...FIX,
      choose: false,
      held: [
        { file: "/pics/trip/a.jpg", field: "title" },
        { file: "/pics/trip/a.jpg", field: "alt" },
        { file: "/pics/trip/b.jpg", field: "caption" },
      ],
    });
    expect(screen.getByText("a.jpg: Title, Alt changed since, so they stay.")).toBeTruthy();
    expect(screen.getByText("b.jpg: Caption changed since, so it stays.")).toBeTruthy();
  });

  test("with nothing to change, and a fixer settled in one round", () => {
    const { records: _records, ...rest } = FIX;
    open({ ...rest, changes: [], choose: false });
    expect(screen.getByText("Nothing would change.")).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    tidyPage();
    open({ ...rest, rounds: 1 });
    expect(screen.getByText("3 edits in 2 files · settled in 1 round")).toBeTruthy();
  });
});
