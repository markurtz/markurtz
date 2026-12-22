// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Fast tagging: the tag box, the quick tags on keys 1 to 9, and paint, each collecting changes.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createSession, resetSession, SESSION_KEY } from "../../../../src/page/tags/session.ts";
import { open, press, tile, useWindow, win } from "../../../helpers/window.ts";
import { ANT } from "../../../helpers/page.ts";

useWindow();

beforeEach(() => {
  resetSession(createSession(null));
  win.routes["GET /tags"] = () => [
    200,
    {
      who: [{ tag: "Family|Ana", pictures: 2 }],
      what: [],
      scene: [{ tag: "Beach", pictures: 1 }],
      keywords: [],
      people: [],
    },
  ];
});

afterEach(() => {
  resetSession();
});

/** The right column's Tags section: the selection's, or the album overview's. */
const drawer = (): HTMLElement =>
  screen.getByRole("heading", { name: "Tags" }).closest("section") as HTMLElement;

/** Types into a tag box and picks what it finds first. */
const type = (box: HTMLElement, text: string): void => {
  const input = within(box).getAllByRole("combobox", { name: "Add a tag" })[0] as HTMLElement;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
};

describe("the tag box", { tags: ["smoke"] }, () => {
  test("shows the picked pictures' tags, and adds and takes off tags as changes", async () => {
    const store = await open();
    let tags = drawer();
    // With nothing selected, there is no tag box: only quick tags and paint.
    expect(within(tags).queryAllByRole("combobox", { name: "Add a tag" })).toEqual([]);
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("IMG_9.jpg"), { metaKey: true });
    tags = drawer();
    expect(document.querySelector(".selection-panel .card-name")?.textContent).toBe("2 selected");
    // A tag on only some pictures says so, and a click puts it on the rest.
    fireEvent.click(within(tags).getByRole("button", { name: /^penguin.*1 of 2/ }));
    expect(store.get().changes.at(-1)).toMatchObject({
      title: "What: add penguin (1 picture)",
      // Named with its album, so Save all edits fetches it from another album too.
      album: ANT,
      add: ["what|penguin"],
      targets: [{ ref: { files: [], cloud: { entry: "9" } }, was: { what: ["Ice"] } }],
    });
    fireEvent.click(within(tags).getByRole("button", { name: "Take off What › Ice" }));
    expect(store.get().changes.at(-1)?.title).toBe("What: take off Ice (1 picture)");

    // The box completes across the groups, a typed whole tag first; arrows move through it.
    const input = within(tags).getAllByRole("combobox", { name: "Add a tag" })[0] as HTMLElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "an" } });
    await waitFor(() => within(tags).getByRole("option", { name: "Who › Family › Ana" }));
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Tab" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(store.get().changes.at(-1)).toMatchObject({
      title: "Who: add Ana (2 pictures)",
      add: ["who|Family|Ana"],
    });
    // A tag every picture has, collected or not, makes no change.
    const collected = store.get().changes.length;
    fireEvent.change(input, { target: { value: "who › Family › Ana" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(store.get().changes).toHaveLength(collected);
    fireEvent.change(input, { target: { value: "scene › Sunset" } });
    const sunset = within(tags).getByRole("option", { name: /^Scene › Sunset/ });
    expect(sunset.textContent).toBe("Scene › Sunset new");
    fireEvent.mouseDown(sunset);
    expect(store.get().changes.at(-1)?.add).toEqual(["scene|Sunset"]);
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(within(tags).getByText(/Start with who, what or scene/)).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    // The box shows the changes collected so far; recent tags are one click each.
    const recent = within(tags.querySelector(".tag-recent") as HTMLElement).getByRole("button", {
      name: "Sunset",
    });
    expect(recent.getAttribute("aria-pressed")).toBe("true");
    // Taking off a tag only collected puts nothing to write: the two cancel.
    const sunsets = (): number =>
      store.get().changes.filter((c) => [...c.add, ...c.remove].includes("scene|Sunset")).length;
    expect(sunsets()).toBe(1);
    fireEvent.click(recent);
    expect(sunsets()).toBe(0);
    // A full tag on every picture changes nothing when clicked.
    const count = store.get().changes.length;
    fireEvent.click(tile("a.jpg"));
    const groups = drawer().querySelector(".tag-box") as HTMLElement;
    fireEvent.click(
      within(groups.querySelector(".tag-group") as HTMLElement).getAllByRole(
        "button",
      )[0] as HTMLElement,
    );
    expect(store.get().changes).toHaveLength(count);
    // Taken off one of the pictures a collected tag goes on, it goes on the other only.
    fireEvent.click(tile("IMG_9.jpg"), { metaKey: true });
    const box = within(drawer()).getAllByRole("combobox", {
      name: "Add a tag",
    })[0] as HTMLElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "scene › Dusk" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const dusk = () => store.get().changes.find((c) => c.add.includes("scene|Dusk"));
    expect(dusk()?.targets).toHaveLength(2);
    fireEvent.click(tile("a.jpg"));
    const tagged = drawer();
    fireEvent.click(
      within(tagged.querySelector(".tag-recent") as HTMLElement).getByRole("button", {
        name: "Dusk",
      }),
    );
    expect(dusk()?.targets).toHaveLength(1);
  });
});

describe("quick tags", { tags: ["smoke"] }, () => {
  test("pins tags to 1 to 9, which put them on and take them off the picked pictures", async () => {
    const store = await open();
    fireEvent.click(tile("a.jpg"));
    const tags = drawer();
    type(tags, "who|Ben");
    fireEvent.click(
      within(tags.querySelector(".pin-from") as HTMLElement).getByRole("button", { name: "Ben" }),
    );
    expect(within(tags).getByRole("button", { name: "Unpin Who › Ben" })).toBeTruthy();
    expect(
      within(tags.querySelector(".quick-tags ol") as HTMLElement).getAllByRole("listitem"),
    ).toHaveLength(1);
    // Ben is already going on, so 1 takes it off again (nothing left to write); and 1 again
    // puts it back, as its files had it.
    const bens = () =>
      store.get().changes.filter((c) => [...c.add, ...c.remove].includes("who|Ben"));
    expect(bens()).toHaveLength(1);
    press("1");
    expect(bens()).toEqual([]);
    press("1");
    expect(bens()).toMatchObject([{ add: ["who|Ben"], targets: [{ was: { who: [] } }] }]);
    // A key with no tag, or nothing picked, says what is missing.
    press("2");
    expect(await screen.findByText("Key 2 has no tag: pin one from the tag box.")).toBeTruthy();
    press("Escape");
    press("1");
    expect(await screen.findByText("Pick pictures for Ben first.")).toBeTruthy();
    // Keys with a modifier, or in a field, aren't quick tags.
    const n = store.get().changes.length;
    fireEvent.click(tile("a.jpg"));
    press("1", { metaKey: true });
    press("x");
    expect(store.get().changes).toHaveLength(n);
    // The quick tags in the drawer do the same; Unpin frees the key.
    const again = drawer();
    const ben = within(again.querySelector(".quick-tags ol") as HTMLElement).getByRole("button", {
      name: "Ben",
    });
    fireEvent.click(ben);
    expect(store.get().changes).toHaveLength(n - 1);
    fireEvent.click(ben);
    expect(store.get().changes).toHaveLength(n);
    fireEvent.click(within(again).getByRole("button", { name: "Unpin Who › Ben" }));
    expect(within(again).getByText("Pin frequent tags to keys 1 to 9.")).toBeTruthy();
  });
});

describe("paint", { tags: ["smoke"] }, () => {
  test("paints its tags on pictures clicked or dragged across, and stops on Esc", async () => {
    const store = await open();
    const tags = drawer();
    const paint = within(tags).getByRole("button", { name: "Paint tags" });
    // Painting shows paint's own box, which picks its tags; it changes no picture.
    fireEvent.click(paint);
    expect((document.querySelector(".paint-bar") as HTMLElement).textContent).toContain(
      "No tags to paint",
    );
    const boxes = within(tags).getAllByRole("combobox", { name: "Add a tag" });
    const own = boxes.at(-1) as HTMLElement;
    fireEvent.focus(own);
    fireEvent.change(own, { target: { value: "what|Ice" } });
    fireEvent.keyDown(own, { key: "Enter" });
    expect(store.get().changes).toEqual([]);
    expect(document.body.dataset["painting"]).toBe("");
    expect((document.querySelector(".paint-bar") as HTMLElement).textContent).toContain(
      "Painting Ice. Click pictures to tag them.",
    );
    // A click paints; it doesn't pick.
    fireEvent.pointerDown(tile("a.jpg"));
    fireEvent.pointerUp(tile("a.jpg"));
    fireEvent.click(tile("a.jpg"));
    expect(store.get().selected.size).toBe(0);
    expect(store.get().changes.at(-1)).toMatchObject({ add: ["what|Ice"] });
    // A drag paints every picture it crosses, as one change.
    fireEvent.pointerDown(tile("b.jpg"));
    fireEvent.pointerOver(tile("c.jpg"));
    fireEvent.pointerOver(document.body);
    fireEvent.pointerUp(document.body);
    expect(store.get().changes.at(-1)?.targets).toHaveLength(2);
    // With ⌥, it takes them off.
    fireEvent.pointerDown(tile("IMG_9.jpg"), { altKey: true });
    fireEvent.pointerUp(tile("IMG_9.jpg"));
    expect(store.get().changes.at(-1)).toMatchObject({ remove: ["what|Ice"] });
    // Off the pictures, and with nothing changed, nothing happens.
    const n = store.get().changes.length;
    fireEvent.pointerDown(document.body);
    fireEvent.pointerUp(document.body);
    fireEvent.click(document.body);
    fireEvent.pointerDown(tile("IMG_9.jpg"), { altKey: true });
    fireEvent.pointerUp(tile("IMG_9.jpg"));
    expect(store.get().changes).toHaveLength(n);
    press("Escape");
    expect(document.querySelector(".paint-bar")).toBeNull();
    expect(document.body.dataset["painting"]).toBeUndefined();
    // B starts and stops it; with no tags to paint, it says so.
    press("b");
    expect(document.querySelector(".paint-bar") as HTMLElement).toBeTruthy();
    fireEvent.click(
      within(drawer()).getByRole("button", {
        name: "Take off What › Ice",
      }),
    );
    expect((document.querySelector(".paint-bar") as HTMLElement).textContent).toContain(
      "No tags to paint",
    );
    fireEvent.pointerDown(tile("a.jpg"));
    expect(await screen.findByText("Pick the tags to paint first.")).toBeTruthy();
    fireEvent.click(
      within(document.querySelector(".paint-bar") as HTMLElement).getByRole("button", {
        name: /^Done/,
      }),
    );
    press("B");
    act(() => press("B"));
    expect(document.querySelector(".paint-bar")).toBeNull();
  });
});

describe("the session", { tags: ["sanity"] }, () => {
  test("keeps pins, recent tags and paint's tags, not painting, and reads what it kept", () => {
    const kept = new Map<string, string>();
    const storage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    } as unknown as Storage;
    const one = createSession(storage);
    expect(one.pin("who|Ana")).toBe(1);
    expect(one.pin("who|Ben", 3)).toBe(3);
    expect(one.pin("who|Ana", 3)).toBe(3);
    expect(one.get().pinned.slice(0, 3)).toEqual(["", "", "who|Ana"]);
    expect(one.pin("who|Cy", 10)).toBeUndefined();
    one.used(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    one.setPalette(["what|Ice", "what|Ice"]);
    one.paint(true);
    const two = createSession(storage);
    expect(two.get()).toMatchObject({
      recent: ["a", "b", "c", "d", "e", "f", "g", "h"],
      palette: ["what|Ice"],
      painting: false,
    });
    expect(two.get().pinned[2]).toBe("who|Ana");
    kept.set(SESSION_KEY, '{"pinned": ["only one"], "recent": [1]}');
    expect(createSession(storage).get()).toMatchObject({ recent: [], palette: [] });
    kept.set(SESSION_KEY, "{cut sho");
    expect(createSession(storage).get().pinned).toHaveLength(9);
    const full = createSession({
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    } as unknown as Storage);
    full.paint(true);
    expect(full.get().painting).toBe(true);
    // Every key full: nothing more to pin.
    for (let i = 1; i <= 9; i++) full.pin(`what|${i}`);
    expect(full.pin("what|ten")).toBeUndefined();
  });
});
