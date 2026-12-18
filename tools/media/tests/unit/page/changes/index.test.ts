// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The collected changes: kept on the server with the browser's, taken out once written, listed
// with what changed since, and written together through the one review.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, test } from "vitest";
import type { AlbumMedia, Change } from "../../../../src/page/api.ts";
import { ChangesList } from "../../../../src/page/changes/index.tsx";
import { setChange } from "../../../../src/page/changes/model.ts";
import { lent, openKept, server, withChanges } from "../../../helpers/changes.ts";
import {
  ANT,
  change,
  cloudPicture,
  FakeEvents,
  TRIP_MEDIA,
  testStore,
} from "../../../helpers/page.ts";
import { useWindow, win, withEdits } from "../../../helpers/window.ts";

useWindow();

const [A, B, , C] = TRIP_MEDIA.pictures as AlbumMedia["pictures"];

/** The trip album's media, with a picture's facts changed as a write would. */
const reread = (facts: Partial<Record<"a" | "b", object>>): void => {
  win.routes["GET /albums/media"] = () => [
    200,
    {
      ...TRIP_MEDIA,
      pictures: TRIP_MEDIA.pictures.map((p) => {
        const name = p.id.slice(-5, -4) as "a" | "b";
        return facts[name] ? { ...p, facts: { ...p.facts, ...facts[name] } } : p;
      }),
    },
  ];
  act(() => FakeEvents.tell({ type: "changed", folder: "/pics/trip" }));
};

describe("keeping the changes", { tags: ["smoke"] }, () => {
  test("joins the server's to the browser's, and keeps every change after", async () => {
    withChanges({ changes: [change("server")] });
    const store = testStore(ANT);
    store.addChange(change("browser"));
    await openKept(store);
    await waitFor(() =>
      expect(server.kept.changes.map((c) => c.id).toSorted()).toEqual(["browser", "server"]),
    );
    act(() => store.dropChange("browser"));
    await waitFor(() => expect(server.kept.changes.map((c) => c.id)).toEqual(["server"]));
  });

  test("says when the server can't keep them; the window keeps them still", async () => {
    withChanges();
    win.routes["PUT /changes"] = () => [500, { error: "disk full" }];
    const store = await openKept();
    act(() => store.addChange(change("x")));
    await waitFor(() =>
      expect(lent.tell).toHaveBeenCalledWith({
        text: "The changes can't be kept: disk full",
        tone: "problem",
      }),
    );
    expect(store.get().changes).toHaveLength(1);
  });

  test("takes out what a write did, keeping Saved while the next Sync changes it", async () => {
    const alt = setChange([A as never, B as never], "alt", "A seal") as Change;
    withChanges({ changes: [alt] });
    const store = await openKept();
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    reread({ b: { alt: "A seal" } });
    await waitFor(() => expect(store.get().changes[0]?.targets).toHaveLength(1));
    await waitFor(() =>
      expect(server.kept.kept).toEqual([
        {
          ref: expect.objectContaining({ files: ["/pics/trip/b.jpg"] }),
          fact: "alt",
          source: "saved",
        },
      ]),
    );
    reread({ a: { alt: "A seal" }, b: { alt: "A seal" } });
    await waitFor(() => expect(store.get().changes).toEqual([]));
    // A reread that changes nothing writes nothing.
    const puts = win.calls.filter((c) => c.method === "PUT").length;
    reread({ a: { alt: "A seal" }, b: { alt: "A seal" } });
    await waitFor(() =>
      expect(win.calls.filter((c) => c.path === "/albums/media").length).toBeGreaterThan(2),
    );
    expect(win.calls.filter((c) => c.method === "PUT").length).toBe(puts);
  });
});

describe("the list and the review", { tags: ["smoke"] }, () => {
  test("says when nothing waits", async () => {
    withChanges();
    await openKept(testStore(ANT), createElement(ChangesList));
    expect(screen.getByText("No changes waiting.")).toBeTruthy();
  });

  test("lists each change with its reason, Accept for a suggestion, and Drop", async () => {
    const suggestion = setChange([A as never], "town", "Ushuaia", {
      source: "suggestion",
      reason: "Timeline",
    }) as Change;
    const edit = setChange([A as never], "alt", "A seal") as Change;
    withChanges({ changes: [suggestion, edit] });
    const store = await openKept(testStore(ANT), createElement(ChangesList));
    const list = await screen.findByText("Town: Ushuaia for a.jpg");
    expect(within(list.closest("li") as HTMLElement).getByText("Timeline")).toBeTruthy();
    fireEvent.click(
      within(list.closest("li") as HTMLElement).getByRole("button", { name: "Accept" }),
    );
    await waitFor(() => expect(server.kept.verdicts).toEqual({ [suggestion.id]: "accepted" }));
    expect(
      within(list.closest("li") as HTMLElement).queryByRole("button", { name: "Accept" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Drop ${edit.title}` }));
    expect(store.get().changes.map((c) => c.id)).toEqual([suggestion.id]);
  });

  test("names a value the file changed since its change was made", async () => {
    withChanges({ changes: [setChange([A as never], "alt", "A seal") as Change] });
    await openKept(testStore(ANT), createElement(ChangesList));
    reread({ a: { alt: "A walrus" } });
    expect(
      await screen.findByText("a.jpg: Alt text changed since, from A penguin to A walrus."),
    ).toBeTruthy();
  });

  test("previews the ready changes together; pictures only in the cloud wait for it", async () => {
    withEdits();
    const suggestion = setChange([B as never], "town", "X", { source: "suggestion" }) as Change;
    withChanges({
      changes: [setChange([A as never, C as never], "alt", "A seal") as Change, suggestion],
    });
    await openKept(testStore(ANT), createElement(ChangesList));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    await waitFor(() =>
      expect(lent.review).toHaveBeenCalledWith(expect.objectContaining({ id: "1" })),
    );
    expect(lent.tell).toHaveBeenCalledWith({
      text: "1 picture is only in the cloud: cloud editing writes it.",
    });
    expect(win.calls.find((c) => c.path === "/edits")?.body).toEqual({
      title: "Changes to 1 picture",
      edits: [{ files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], set: { alt: "A seal" } }],
    });
  });

  test("says why a preview failed, and how many cloud pictures wait", async () => {
    win.routes["POST /edits"] = () => [400, { error: "a.jpg changed" }];
    const D = cloudPicture(8);
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, pictures: [...TRIP_MEDIA.pictures, D] },
    ];
    withChanges({
      changes: [
        setChange([A as never, B as never], "title", "T") as Change,
        setChange([C as never, D], "alt", "x") as Change,
      ],
    });
    await openKept(testStore(ANT), createElement(ChangesList));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    await waitFor(() =>
      expect(lent.tell).toHaveBeenCalledWith({ text: "a.jpg changed", tone: "problem" }),
    );
    expect(lent.tell).toHaveBeenCalledWith({
      text: "2 pictures are only in the cloud: cloud editing writes them.",
    });
    expect(win.calls.find((c) => c.path === "/edits")?.body).toMatchObject({
      title: "Changes to 2 pictures",
    });
  });

  test("leaves to the cloud a change of only cloud pictures", async () => {
    withChanges({ changes: [setChange([C as never], "alt", "x") as Change] });
    await openKept(testStore(ANT), createElement(ChangesList));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    expect(lent.tell).toHaveBeenCalledWith({
      text: "1 picture is only in the cloud: cloud editing writes it.",
    });
    expect(win.calls.some((c) => c.path === "/edits")).toBe(false);
  });
});
