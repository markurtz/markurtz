// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The collected changes: kept on the server with the browser's, taken out once written, listed
// with what changed since, and written together through the one review.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement, useEffect, useState } from "react";
import { ShellContext } from "../../../../src/page/shell/context.ts";
import { describe, expect, test } from "vitest";
import type { AlbumMedia, Change } from "../../../../src/page/api.ts";
import { SaveEdits, useForgetVerdicts } from "../../../../src/page/changes/index.tsx";
import { setChange } from "../../../../src/page/changes/model.ts";
import { lent, openKept, server, withChanges, useSettledSaves } from "../../../helpers/changes.ts";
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
useSettledSaves();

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

/** Save edits, with a button that stands for a write the review made. */
const Written = () => {
  const [writes, setWrites] = useState(0);
  return createElement(
    ShellContext.Provider,
    { value: { ...lent, cloud: () => undefined, jobs: [], writes } },
    createElement(SaveEdits),
    createElement(
      "button",
      { type: "button", onClick: () => setWrites((n) => n + 1) },
      "Files written",
    ),
  );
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
    expect(await screen.findByText("The changes can't be kept: disk full")).toBeTruthy();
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

describe("saving edits", { tags: ["smoke"] }, () => {
  test("previews the ready changes together; the site's part follows once the files are written", async () => {
    withEdits();
    win.routes["POST /cloud-edit/preview"] = () => [
      200,
      {
        id: "e2",
        title: "Alt text for IMG_9.jpg",
        album: ANT,
        dev: false,
        pictures: [
          { entry: "9", name: "IMG_9.jpg", changes: [{ field: "alt", from: "", to: "A seal" }] },
        ],
        newTags: [],
      },
    ];
    const suggestion = setChange([B as never], "town", "X", { source: "suggestion" }) as Change;
    withChanges({
      changes: [setChange([A as never, C as never], "alt", "A seal") as Change, suggestion],
    });
    await openKept(testStore(ANT), createElement(Written));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    await waitFor(() =>
      expect(lent.review).toHaveBeenCalledWith(expect.objectContaining({ id: "1" })),
    );
    expect(win.calls.some((c) => c.path === "/cloud-edit/preview")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Files written" }));
    expect(await screen.findByRole("dialog", { name: "Alt text for IMG_9.jpg" })).toBeTruthy();
    expect(win.calls.filter((c) => c.path === "/cloud-edit/preview")).toHaveLength(1);
    expect(win.calls.find((c) => c.path === "/edits")?.body).toEqual({
      title: "Edits to 1 picture",
      edits: [{ files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], set: { alt: "A seal" } }],
    });
  });

  test("lists and reviews the changes of every album, naming the ones in another", async () => {
    withEdits();
    const OTHER = "studio/albums/iceland";
    const stack = A?.stack as NonNullable<NonNullable<typeof A>["stack"]>;
    const { cloud: _cloud, ...local } = A as NonNullable<typeof A>;
    const there = {
      ...local,
      id: "/pics/iceland/x.jpg",
      stack: {
        ...stack,
        fingerprint: "iceland-x",
        files: [{ ...stack.files[0], file: "/pics/iceland/x.jpg" }],
      },
    } as NonNullable<typeof A>;
    const routes = win.routes["GET /albums/media"];
    win.routes["GET /albums/media"] = (asked) =>
      asked.query["id"] === OTHER
        ? [200, { ...TRIP_MEDIA, album: OTHER, pictures: [there] }]
        : (routes as NonNullable<typeof routes>)(asked);
    const away = { ...(setChange([there as never], "alt", "A glacier") as Change), album: OTHER };
    const here = setChange([A as never], "alt", "A seal") as Change;
    withChanges({ changes: [away, here] });
    await openKept(testStore(ANT), createElement(SaveEdits));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    await waitFor(() => expect(win.calls.some((c) => c.path === "/edits")).toBe(true));
    expect(win.calls.find((c) => c.path === "/edits")?.body).toEqual({
      title: "Edits to 2 pictures",
      edits: expect.arrayContaining([
        { files: ["/pics/iceland/x.jpg"], set: { alt: "A glacier" } },
        { files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], set: { alt: "A seal" } },
      ]),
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
    await openKept(testStore(ANT), createElement(SaveEdits));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    await waitFor(() =>
      expect(lent.tell).toHaveBeenCalledWith({ text: "a.jpg changed", tone: "problem" }),
    );
    expect(win.calls.find((c) => c.path === "/edits")?.body).toMatchObject({
      title: "Edits to 2 pictures",
    });
  });

  test("sends a change of only cloud pictures to the cloud's review, which takes it", async () => {
    const only = setChange([C as never], "alt", "x") as Change;
    win.routes["POST /cloud-edit/preview"] = () => [
      200,
      {
        id: "e1",
        title: "In the cloud: Alt text for IMG_9.jpg",
        album: ANT,
        dev: false,
        pictures: [
          { entry: "9", name: "IMG_9.jpg", changes: [{ field: "alt", from: "", to: "x" }] },
        ],
        newTags: [],
      },
    ];
    win.routes["POST /cloud-edit/e1/run"] = () => [
      200,
      { title: "In the cloud: Alt text", written: 1, stamped: 0, failed: [], unstamped: [] },
    ];
    // A picture in another album stays in the change, for that album's review.
    const away = { ref: { files: ["/pics/other/z.jpg"] }, was: { alt: "" } };
    const wide = { ...only, id: "wide", targets: [...only.targets, away] };
    // A suggestion not accepted yet is not sent, and stays whole.
    const held = setChange([C as never], "town", "X", { source: "suggestion" }) as Change;
    withChanges({ changes: [only, wide, held] });
    const store = await openKept(testStore(ANT), createElement(SaveEdits));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    const review = await screen.findByRole("dialog", {
      name: "In the cloud: Alt text for IMG_9.jpg",
    });
    expect(win.calls.find((c) => c.path === "/cloud-edit/preview")?.body).toEqual({
      album: ANT,
      changes: [only, { ...wide, targets: only.targets }],
    });
    expect(win.calls.some((c) => c.path === "/edits")).toBe(false);
    // A change collected while the review is open was not sent, and stays too.
    const late = setChange([C as never], "title", "Late") as Change;
    act(() => store.addChange(late));
    fireEvent.click(within(review).getByRole("button", { name: /^Save \d/ }));
    await waitFor(() => expect(store.get().changes).not.toContainEqual(only));
    expect(store.get().changes).toHaveLength(3);
    expect(store.get().changes).toEqual(
      expect.arrayContaining([{ ...wide, targets: [away] }, held, late]),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("says why the cloud's review can't open", async () => {
    win.routes["POST /cloud-edit/preview"] = () => [
      400,
      { error: "these changes change nothing in the cloud" },
    ];
    withChanges({ changes: [setChange([C as never], "alt", "x") as Change] });
    await openKept(testStore(ANT), createElement(SaveEdits));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    await waitFor(() =>
      expect(lent.tell).toHaveBeenCalledWith({
        text: "these changes change nothing in the cloud",
        tone: "problem",
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("two windows and a broken file", { tags: ["smoke"] }, () => {
  test("a save after another window's joins both, this window's winning", async () => {
    const ours = { ref: { files: ["/x.jpg"] }, fact: "alt", source: "suggested" } as const;
    withChanges({ kept: [ours] });
    const store = await openKept();
    await waitFor(() => expect(server.stamp).toBe(1));
    // Another window keeps a change, a verdict and marks, one on the same fact as ours.
    const other = { ref: { files: ["/y.jpg"] }, fact: "alt", source: "saved" } as const;
    server.kept = {
      changes: [change("theirs")],
      verdicts: { theirs: "accepted" },
      kept: [{ ref: { files: ["/x.jpg"] }, fact: "alt", source: "saved" }, other],
    };
    server.stamp = 7;
    act(() => store.addChange(change("mine")));
    await waitFor(() =>
      expect(server.kept.changes.map((c) => c.id).toSorted()).toEqual(["mine", "theirs"]),
    );
    expect(
      store
        .get()
        .changes.map((c) => c.id)
        .toSorted(),
    ).toEqual(["mine", "theirs"]);
    expect(server.kept.verdicts).toEqual({ theirs: "accepted" });
    expect(server.kept.kept).toEqual([other, ours]);
  });

  test("a change dropped here doesn't come back from another window's save", async () => {
    withChanges({ changes: [change("gone"), change("stays")] });
    const store = await openKept();
    await waitFor(() => expect(store.get().changes.map((c) => c.id)).toEqual(["gone", "stays"]));
    // The launch's saves settle first.
    await act(() => new Promise((done) => setTimeout(done, 100)));
    // Another window saves meanwhile, still holding the change this window drops.
    server.kept = { ...server.kept, changes: [change("gone"), change("stays"), change("new")] };
    server.stamp = 99;
    act(() => store.dropChange("gone"));
    await waitFor(() =>
      expect(server.kept.changes.map((c) => c.id).toSorted()).toEqual(["new", "stays"]),
    );
    expect(store.get().changes.map((c) => c.id)).toEqual(["stays", "new"]);
  });

  test("a suggestion that now says something else lets its verdict go", async () => {
    withChanges({
      changes: [change("fill:a"), change("fill:b")],
      verdicts: { "fill:a": "accepted", "fill:b": "checked" },
    });
    const hold: { forget?: (ids: readonly string[]) => void } = {};
    const Forget = () => {
      const forget = useForgetVerdicts();
      useEffect(() => {
        hold.forget = forget;
      });
      return null;
    };
    await openKept(testStore(ANT), createElement(Forget));
    await waitFor(() => expect(server.stamp).toBeGreaterThan(0));
    const stamp = server.stamp;
    // None of these has a verdict: nothing is saved.
    act(() => hold.forget?.(["fill:c"]));
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(server.stamp).toBe(stamp);
    act(() => hold.forget?.(["fill:a"]));
    await waitFor(() => expect(server.kept.verdicts).toEqual({ "fill:b": "checked" }));
  });

  test("says when the kept changes can't be read", async () => {
    withChanges();
    win.routes["GET /changes"] = () => [400, { error: "changes.json: Unexpected token" }];
    await openKept();
    expect(
      await screen.findByText(
        "The changes kept on this computer can't be read, so none are kept now: changes.json: Unexpected token",
      ),
    ).toBeTruthy();
  });
});

describe("what the review leaves out", { tags: ["smoke"] }, () => {
  test("a value the files can't take waits, named; a value changed since is said", async () => {
    withEdits();
    const late = { ...(setChange([A as never], "taken", "x") as Change), set: { taken: "soon" } };
    withChanges({ changes: [late, setChange([A as never], "alt", "A seal") as Change] });
    await openKept(testStore(ANT), createElement(SaveEdits));
    reread({ a: { alt: "A walrus" } });
    // Saved once the files are read again, it says the value changed since.
    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: "Save edits…" }));
      expect(lent.tell).toHaveBeenCalledWith({
        text: "1 value was changed in the files since it was edited: a.jpg Alt text. Saving writes over it.",
      });
    });
    expect(lent.tell).toHaveBeenCalledWith({
      text: `${late.title} waits: Taken "soon" is not a time such as 2024-12-24 10:00:00.`,
      tone: "problem",
    });
  });

  test("names every value changed since, and waits with only a bad value", async () => {
    const late = { ...(setChange([A as never], "taken", "x") as Change), set: { taken: "soon" } };
    const both = setChange([A as never, B as never], "title", "T") as Change;
    withChanges({
      changes: [
        late,
        {
          ...both,
          targets: both.targets.map((t) => Object.assign({}, t, { was: { title: "Old" } })),
        },
      ],
    });
    await openKept(testStore(ANT), createElement(SaveEdits));
    fireEvent.click(await screen.findByRole("button", { name: "Save edits…" }));
    expect(lent.tell).toHaveBeenCalledWith({
      text: "2 values were changed in the files since they were edited: a.jpg Title, b.jpg Title. Saving writes over them.",
    });
  });
});

describe("from collecting to written", { tags: ["smoke"] }, () => {
  test("a change outlasts a reload, is reviewed and written, then leaves with its mark kept", async () => {
    withChanges();
    withEdits();
    const first = await openKept();
    act(() => first.addChange(setChange([B as never], "alt", "A seal") as Change));
    await waitFor(() => expect(server.kept.changes).toHaveLength(1));
    cleanup();
    // A new window, with nothing in its own storage, reads the change back.
    const store = await openKept(testStore(ANT), createElement(SaveEdits));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Save edits…" }));
    await waitFor(() => expect(lent.review).toHaveBeenCalled());
    expect(win.calls.find((c) => c.path === "/edits")?.body).toMatchObject({
      edits: [{ files: ["/pics/trip/b.jpg"], set: { alt: "A seal" } }],
    });
    // The write lands; the album is read again.
    reread({ b: { alt: "A seal" } });
    await waitFor(() => expect(store.get().changes).toEqual([]));
    await waitFor(() => expect(server.kept.changes).toEqual([]));
    expect(server.kept.kept).toEqual([
      {
        ref: expect.objectContaining({ files: ["/pics/trip/b.jpg"] }),
        fact: "alt",
        source: "saved",
      },
    ]);
  });
});
