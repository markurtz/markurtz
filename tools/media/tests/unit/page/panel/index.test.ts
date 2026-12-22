// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The selection panel: the picked pictures' values with where each came from, Mixed for many,
// and edits that collect changes for the one review.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Change, Picture, Stack } from "../../../../src/page/api.ts";
import { setChange } from "../../../../src/page/changes/model.ts";
import { daysText } from "../../../../src/page/panel/index.tsx";
import {
  nothingTakes,
  openKept,
  server,
  withChanges,
  useSettledSaves,
} from "../../../helpers/changes.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";
import { tile, useWindow, win, withEdits } from "../../../helpers/window.ts";

useWindow();
useSettledSaves();

const [A, B] = TRIP_MEDIA.pictures as [Picture, Picture];

/** The panel. */
const panel = (): HTMLElement => screen.getByRole("complementary", { name: "Selected" });

/** A box in the panel by its name. */
/** The one picture's three values, as the header writes them. */
const stateText = (): string =>
  [...within(panel()).getByLabelText("Picture state").children]
    .map((c) => c.textContent)
    .join(" · ");

/** How many of the pictures selected have each value of a group. */
const counts = (group: string): string =>
  (
    within(within(panel()).getByLabelText("Picture states")).getByText(group)
      .nextElementSibling as HTMLElement
  ).textContent ?? "";

const section = (title: string) =>
  within(within(panel()).getByRole("heading", { name: title }).closest("section") as HTMLElement);
const box = (name: string): HTMLInputElement =>
  within(panel()).getByRole(name === "Release" ? "combobox" : "textbox", {
    name,
  }) as HTMLInputElement;

/** Types a value in a box and leaves it. */
const type = (name: string, value: string): void => {
  fireEvent.change(box(name), { target: { value } });
  fireEvent.blur(box(name));
};

/** The trip's media with the first picture given more. */
const withA = (more: Partial<Stack>): void => {
  win.routes["GET /albums/media"] = () => [
    200,
    {
      ...TRIP_MEDIA,
      pictures: [{ ...A, stack: { ...A.stack, ...more } }, ...TRIP_MEDIA.pictures.slice(1)],
    },
  ];
};

describe("the days pictures were taken", { tags: ["sanity"] }, () => {
  test("none, one, or a span from the first to the last", () => {
    expect(daysText([{ ...A, day: "" }])).toBe("");
    expect(
      daysText([
        { ...A, day: "2024-12-28" },
        { ...B, day: "2024-12-28" },
      ] as Picture[]),
    ).toMatch(/2024/);
    expect(
      daysText([
        { ...B, day: "2025-01-03" },
        { ...A, day: "2024-12-28" },
      ] as Picture[]),
    ).toBe("2 days, Dec 28 to Jan 3");
  });
});

describe("one picture", { tags: ["smoke"] }, () => {
  test("shows its values, status, files and camera", async () => {
    withChanges();
    withA({
      camera: "EOS R8",
      gear: [
        { kind: "camera", name: "EOS R8", href: "/toolkit/r8" },
        { kind: "lens", name: "RF 24-105" },
      ],
    });
    await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(box("Alt text").value).toBe("A penguin");
    expect(box("Title").value).toBe("Title of a.jpg");
    // Where it is, whether the album takes it, and what the next Sync does, in words.
    expect(stateText()).toBe("Mac and site · Included · Up to date");
    expect(within(panel()).queryByText("Public")).toBeNull();
    expect(within(panel()).getByText("a.CR3")).toBeTruthy();
    expect(within(panel()).getByRole("link", { name: "EOS R8" })).toBeTruthy();
    expect(within(panel()).getByText("RF 24-105")).toBeTruthy();
    expect(within(panel()).getAllByText("EOS R8")).toHaveLength(2);
    expect(within(panel()).getAllByTitle("From the file").length).toBeGreaterThan(10);
  });

  test("a picture in a nested folder leads with its own name, its folders under it", async () => {
    const [first, ...rest] = A.stack?.files ?? [];
    withA({ files: [{ ...(first as NonNullable<typeof first>), name: "Day 07/a.jpg" }, ...rest] });
    await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(panel().querySelector(".card-name")?.textContent).toBe("a.jpg");
    expect(panel().querySelector(".card-folder")?.textContent).toBe("Day 07");
  });

  test("a picture only the site has says its values come from the site", async () => {
    withChanges();
    await openKept();
    fireEvent.click(tile("IMG_9.jpg"));
    expect(within(panel()).queryAllByTitle("From the file")).toHaveLength(0);
    const marks = within(panel()).getAllByRole("button", { name: "From the site" });
    fireEvent.click(marks[0] as HTMLElement);
    expect(within(panel()).getByText("From the site", { selector: "strong" })).toBeTruthy();
  });

  test("opens the place and time tools for the pictures picked", async () => {
    withChanges();
    await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(within(panel()).getByRole("button", { name: "Change place" }));
    const place = await screen.findByRole("dialog", { name: "Place for a.jpg" });
    expect(within(place).getByLabelText("Town or coordinates")).toBeTruthy();
    fireEvent.click(within(place).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(within(panel()).getByRole("button", { name: "Change time" }));
    const time = await screen.findByRole("dialog", { name: "Time for a.jpg" });
    fireEvent.click(within(time).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a picture only the cloud has shows the cloud's values, and no files", async () => {
    withChanges();
    await openKept();
    fireEvent.click(tile("IMG_9.jpg"));
    expect(box("Town").value).toBe("Ushuaia");
    expect(box("Taken").value).toBe("2024-12-28 12:00:00");
    expect(stateText()).toBe("Site only · Included · Up to date");
    expect(within(panel()).queryByText("Files")).toBeNull();
    // Its On the site section arranges it there.
    const heading = within(panel()).getByRole("heading", { name: "On the site" });
    const cloud = within(heading.closest("section") as HTMLElement);
    expect(cloud.getByRole("button", { name: "Move to start" })).toBeTruthy();
    expect(cloud.getByRole("button", { name: "Remove from album" })).toBeTruthy();
  });

  test("with an album that couldn't be checked, only where a picture is shows", async () => {
    withChanges();
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, unchecked: { reason: "no bucket" } },
    ];
    await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(stateText()).toBe("Mac and site");
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    const states = within(within(panel()).getByLabelText("Picture states"));
    expect(states.getByText("Location")).toBeTruthy();
    expect(states.queryByText("Selection")).toBeNull();
    expect(states.queryByText("Sync")).toBeNull();
  });

  test("a picture on its folder's skip list reads Excluded, and says why", async () => {
    withChanges();
    const f = nothingTakes("f.jpg");
    const store = await openKept();
    act(() => store.pick(f.id));
    expect(stateText()).toBe("Mac only · Excluded");
    // Left out, it isn't going to the site: nothing about it needs attention.
    expect(within(panel()).queryByRole("list", { name: "Needs attention" })).toBeNull();
    // A preview that can't be drawn gives way to the plain square.
    fireEvent.error(panel().querySelector(".card img") as HTMLElement);
    expect(panel().querySelector(".card .no-preview")).toBeTruthy();
    expect(within(panel()).getByText("Left out by hand.")).toBeTruthy();
    expect(within(panel()).getByText("No camera named.")).toBeTruthy();
  });

  test("edits collect changes: typing back the file's value takes the change out", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    type("Alt text", "A penguin");
    expect(store.get().changes).toEqual([]);
    type("Alt text", "A seal");
    expect(store.get().changes.map((c) => c.title)).toEqual(["Alt text: A seal for a.jpg"]);
    expect(within(panel()).getByTitle("Changed")).toBeTruthy();
    fireEvent.change(box("Town"), { target: { value: "Ushuaia" } });
    fireEvent.keyDown(box("Town"), { key: "Enter" });
    fireEvent.keyDown(box("Town"), { key: "a" });
    expect(store.get().changes).toHaveLength(2);
    // Shift and Enter is a new line in a long box; Enter alone keeps it.
    fireEvent.change(box("Caption"), { target: { value: "Cold" } });
    fireEvent.keyDown(box("Caption"), { key: "Enter", shiftKey: true });
    expect(store.get().changes).toHaveLength(2);
    fireEvent.keyDown(box("Caption"), { key: "Enter" });
    expect(store.get().changes).toHaveLength(3);
    fireEvent.change(box("Release"), { target: { value: "limited" } });
    expect(store.get().changes.at(-1)?.title).toBe("Release: limited for a.jpg");
    type("Alt text", "A penguin");
    expect(store.get().changes.map((c) => c.title)).not.toContain("Alt text: A seal for a.jpg");
    await waitFor(() => expect(server.kept.changes).toHaveLength(3));
    // A value the files can't take is refused at once, named by the picture.
    type("Taken", "soon");
    expect(
      await screen.findByText('a.jpg: Taken "soon" is not a time such as 2024-12-24 10:00:00.'),
    ).toBeTruthy();
    expect(store.get().changes).toHaveLength(3);
  });

  test("tags: none, one or many in each group, added and taken off", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    addTag("who › Ana");
    addTag("who › Family › Bo");
    const group = (name: string): HTMLElement =>
      within(panel()).getByRole("heading", { name }).closest(".tag-group") as HTMLElement;
    expect(within(group("Who")).getByText("Ana")).toBeTruthy();
    expect(within(group("Who")).getByText("Bo")).toBeTruthy();
    fireEvent.click(within(panel()).getByRole("button", { name: "Take off What › penguin" }));
    expect(store.get().changes.map((c) => c.title)).toEqual([
      "Who: add Ana (1 picture)",
      "Who: add Bo (1 picture)",
      "What: take off penguin (1 picture)",
    ]);
    // Taking off a tag just added takes its change out.
    fireEvent.click(within(group("Who")).getByRole("button", { name: "Take off Who › Ana" }));
    expect(store.get().changes).toHaveLength(2);
    // A tag it has already changes nothing.
    addTag("who › Family › Bo");
    expect(store.get().changes).toHaveLength(2);
    // The group's mark opens what its last change did.
    fireEvent.click(within(group("Who")).getByRole("button", { name: "Changed" }));
    const detail = within(group("Who")).getByRole("region", { name: "Where Who came from" });
    fireEvent.click(within(detail).getByRole("button", { name: "Close" }));
    expect(within(group("Who")).queryByRole("region")).toBeNull();
    // Keywords keep their own list and box.
    fireEvent.change(box("Add to Keywords"), { target: { value: "ice" } });
    fireEvent.keyDown(box("Add to Keywords"), { key: "Enter" });
    expect(store.get().changes).toHaveLength(3);
    // Another key leaves the box as typed; a group's name in front is its own.
    fireEvent.change(box("Add to Keywords"), { target: { value: "keywords|snow" } });
    fireEvent.keyDown(box("Add to Keywords"), { key: "a" });
    expect(store.get().changes).toHaveLength(3);
    fireEvent.keyDown(box("Add to Keywords"), { key: "Enter" });
    expect(store.get().changes.at(-1)?.title).toBe("Keywords: add snow for a.jpg");
    const words = panel().querySelector(".field.tags") as HTMLElement;
    fireEvent.click(within(words).getByRole("button", { name: "Changed" }));
    const from = within(words).getByRole("region", { name: "Where Keywords came from" });
    fireEvent.click(within(from).getByRole("button", { name: "Close" }));
    expect(within(words).queryByRole("region")).toBeNull();
    // With another picture picked, a tag only some have adds to all, and comes off.
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    fireEvent.click(within(words).getByRole("button", { name: "Add snow to all" }));
    expect(store.get().changes.at(-1)?.title).toBe("Keywords: add snow for b.jpg");
    fireEvent.click(within(words).getByRole("button", { name: "Take snow off" }));
    // An add made for both, taken off one, stays for the other.
    fireEvent.change(box("Add to Keywords"), { target: { value: "hail" } });
    fireEvent.keyDown(box("Add to Keywords"), { key: "Enter" });
    fireEvent.click(tile("b.jpg"));
    fireEvent.click(within(words).getByRole("button", { name: "Take hail off" }));
    expect(store.get().changes.at(-1)).toMatchObject({
      title: "Keywords: add hail for a.jpg",
      targets: [expect.anything()],
    });
    // Each add just made comes out again.
    expect(
      store
        .get()
        .changes.filter((c) => c.title.includes("snow"))
        .map((c) => c.title),
    ).toEqual([]);
  });

  test("Lightroom's faces add as Who, by the path the library uses", async () => {
    withChanges();
    win.routes["GET /tags"] = () => [
      200,
      { who: [{ tag: "Family|Ana", pictures: 2 }], what: [], scene: [], keywords: [], people: [] },
    ];
    withA({ faces: ["ana", "Cy"] });
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(within(panel()).getByText("Lightroom's faces name ana, Cy.")).toBeTruthy();
    // The button waits for the library's tags, which give a name its longer path.
    const add = within(panel()).getByRole("button", { name: "Add as Who" }) as HTMLButtonElement;
    await waitFor(() => expect(add.disabled).toBe(false));
    fireEvent.click(add);
    expect(store.get().changes.flatMap((c) => c.add)).toEqual(["who|Family|Ana", "who|Cy"]);
  });

  test("needs attention: a picture alone, files that disagree, and a value changed since", async () => {
    const edit = setChange([A], "alt", "A seal") as Change;
    withChanges({
      changes: [{ ...edit, targets: [{ ...edit.targets[0], was: { alt: "Old" } } as never] }],
    });
    withA({ alone: "a RAW with no export", disagree: ["title"] });
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    const needs = within(panel()).getByRole("list", { name: "Needs attention" });
    expect(within(needs).getByText("Missing its pair")).toBeTruthy();
    expect(within(needs).getByText("A RAW with no export")).toBeTruthy();
    expect(within(needs).getByText("Files that disagree")).toBeTruthy();
    expect(within(needs).getByText("Title")).toBeTruthy();
    const since = await within(panel()).findByRole("list", { name: "Changed in the files" });
    expect(within(since).getByText("Alt text changed in the file after your edit")).toBeTruthy();
    expect(within(since).getByText("File has A penguin. Saving replaces it.")).toBeTruthy();
    fireEvent.click(within(since).getByRole("button", { name: "Use file's value" }));
    expect(store.get().changes).toEqual([]);
  });
});

/** Opens the Town mark's detail, for a suggestion from the Timeline. */
const open = (): HTMLElement => {
  fireEvent.click(within(panel()).getByRole("button", { name: "Suggested: Timeline" }));
  return within(panel()).getByRole("region", { name: "Where Town came from" });
};

describe("writing what the panel collected", { tags: ["smoke"] }, () => {
  test("goes from Unsaved edits, in the gallery, through the one review", async () => {
    withChanges();
    withEdits();
    const store = await openKept();
    expect(store.get().view).toBe("gallery");
    fireEvent.click(tile("a.jpg"));
    type("Alt text", "A seal");
    const listed = within(panel()).getByRole("list", { name: "Unsaved edits" });
    expect(within(listed).getByText("Alt text")).toBeTruthy();
    expect(within(listed).getByText("A penguin")).toBeTruthy();
    expect(within(listed).getByText("A seal")).toBeTruthy();
    fireEvent.click(within(panel()).getByRole("button", { name: "Save edits…" }));
    const confirm = await screen.findByRole("dialog", { name: "Edits to 1 picture" });
    expect(
      within(confirm).getByText("Writes to the original files on this Mac. Undo from History."),
    ).toBeTruthy();
  });
});

describe("a value's mark", { tags: ["smoke"] }, () => {
  test("opens what a change did, and Put back takes it out", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    type("Alt text", "A seal");
    fireEvent.click(within(panel()).getByRole("button", { name: "Changed" }));
    const detail = within(panel()).getByRole("region", { name: "Where Alt text came from" });
    expect(within(detail).getByText("A penguin")).toBeTruthy();
    expect(within(detail).getByText("A seal")).toBeTruthy();
    expect(within(detail).queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(within(detail).getByRole("button", { name: "Put back" }));
    expect(store.get().changes).toEqual([]);
    expect(within(panel()).queryByRole("region")).toBeNull();
  });

  test("a suggestion waits for Accept, or Looks right", async () => {
    const both = setChange([A, B], "town", "Ushuaia", {
      source: "suggestion",
      reason: "Timeline",
    }) as Change;
    withChanges({ changes: [both] });
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    await waitFor(() => expect(box("Town").value).toBe("Ushuaia"));
    const first = open();
    expect(within(first).getByText("none")).toBeTruthy();
    fireEvent.click(within(first).getByRole("button", { name: "Close" }));
    fireEvent.click(within(open()).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(server.kept.verdicts).toEqual({ [both.id]: "accepted" }));
    const accepted = open();
    expect(within(accepted).queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(within(accepted).getByRole("button", { name: "Looks right" }));
    await waitFor(() => expect(server.kept.verdicts).toEqual({ [both.id]: "checked" }));
    fireEvent.click(within(open()).getByRole("button", { name: "Put back" }));
    expect(store.get().changes[0]?.targets).toHaveLength(1);
    fireEvent.click(tile("b.jpg"));
    fireEvent.click(within(open()).getByRole("button", { name: "Put back" }));
    expect(store.get().changes).toEqual([]);
  });

  test("a written suggestion keeps its mark until it looks right", async () => {
    withChanges({
      kept: [
        { ref: { files: ["/pics/trip/a.jpg"] }, fact: "alt", source: "suggested", reason: "GPS" },
      ],
    });
    await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(await within(panel()).findByRole("button", { name: "Suggested: GPS" }));
    const detail = within(panel()).getByRole("region", { name: "Where Alt text came from" });
    expect(within(detail).queryByRole("button", { name: "Put back" })).toBeNull();
    fireEvent.click(within(detail).getByRole("button", { name: "Looks right" }));
    await waitFor(() => expect(server.kept.kept).toEqual([]));
  });
});

/** Adds a tag through the panel's tag box. */
const addTag = (text: string): void => {
  const input = within(panel()).getByRole("combobox", { name: "Add a tag" });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
};

describe("many pictures", { tags: ["smoke"] }, () => {
  test("show a shared value as it is, a differing one as Mixed, and set them all", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    expect(within(panel()).getByText("2 selected")).toBeTruthy();
    expect(box("Title").placeholder).toBe("Mixed");
    expect(box("Title").value).toBe("");
    // Leaving a Mixed box empty changes nothing.
    fireEvent.blur(box("Title"));
    expect(store.get().changes).toEqual([]);
    const mixedOf = (name: string): HTMLElement => {
      const field = within(box(name).closest(".field") as HTMLElement);
      const shown = field.queryByRole("list", { name: "Values" });
      if (shown) return shown;
      fireEvent.click(field.getByRole("button", { name: "Show values" }));
      return field.getByRole("list", { name: "Values" });
    };
    expect(
      within(box("Title").closest(".field") as HTMLElement).getByText("2 values"),
    ).toBeTruthy();
    const mixed = mixedOf("Title");
    expect(within(mixed).getByText("Title of a.jpg")).toBeTruthy();
    expect(within(panel()).getByRole("combobox", { name: "Release" })).toBeTruthy();
    // The marks of many only say.
    expect(within(panel()).queryByRole("button", { name: "From the file" })).toBeNull();
    type("Title", "Ice");
    expect(store.get().changes.map((c) => c.title)).toEqual(["Title: Ice for 2 pictures"]);
    expect(counts("Location")).toBe("2 Mac and site");
    expect(counts("Selection")).toBe("2 Included");
    expect(counts("Sync")).toBe("1 Up to date, 1 Pending");
    // A tag some have can go on the rest.
    addTag("who › Ana");
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    const tags = within(
      within(panel()).getByRole("heading", { name: "Tags" }).closest("section") as HTMLElement,
    );
    const partial = tags.getByText("2 of 3").closest("button") as HTMLElement;
    fireEvent.click(partial);
    expect(store.get().changes.at(-1)?.add).toEqual(["who|Ana"]);
    // A Mixed value picks the pictures that have it.
    fireEvent.click(within(mixedOf("Title")).getByText("Ice"));
    expect([...store.get().selected]).toEqual([A.id, B.id]);
  });

  test("the panel shows nothing with nothing picked", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(screen.queryByRole("complementary", { name: "Selected" })).toBeTruthy();
    act(() => store.select([`${ANT}#none`]));
    expect(screen.queryByRole("complementary", { name: "Selected" })).toBeNull();
  });
});

describe("unsaved edits and suggestions of the selection", { tags: ["smoke"] }, () => {
  test("lists each edit before and after, undoes one, and discards the rest", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    type("Title", "Ice");
    type("Caption", "Sea ice");
    const listed = within(panel()).getByRole("list", { name: "Unsaved edits" });
    expect(within(listed).getAllByText("2 pictures")).toHaveLength(2);
    expect(within(listed).getAllByText("Mixed").length).toBeGreaterThan(0);
    fireEvent.click(within(listed).getByRole("button", { name: "Undo title edit" }));
    expect(store.get().changes.map((c) => c.title)).toEqual(["Caption: Sea ice for 2 pictures"]);
    // Undone for one picture, the edit stays for the other.
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(within(panel()).getByRole("button", { name: "Undo caption edit" }));
    expect(store.get().changes[0]?.targets).toHaveLength(1);
    fireEvent.click(tile("b.jpg"));
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard" }));
    expect(store.get().changes).toEqual([]);
  });

  test("Discard of more than one edit asks first, saying how many go", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    type("Title", "Ice");
    type("Caption", "Sea ice");
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard" }));
    const asked = screen.getByRole("dialog", { name: "Discard edits" });
    expect(
      within(asked).getByText("Discard 2 edits to 2 pictures? This can't be undone."),
    ).toBeTruthy();
    fireEvent.click(within(asked).getByRole("button", { name: "Keep them" }));
    expect(store.get().changes).toHaveLength(2);
    // Esc keeps them too.
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard" }));
    fireEvent(screen.getByRole("dialog", { name: "Discard edits" }), new Event("close"));
    expect(screen.queryByRole("dialog", { name: "Discard edits" })).toBeNull();
    expect(store.get().changes).toHaveLength(2);
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Discard edits" })).getByRole("button", {
        name: "Discard 2 edits",
      }),
    );
    expect(store.get().changes).toEqual([]);
    expect(screen.queryByRole("dialog", { name: "Discard edits" })).toBeNull();
  });

  test("Discard of one edit to more than one picture asks too", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    type("Title", "Ice");
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard" }));
    const asked = screen.getByRole("dialog", { name: "Discard edits" });
    expect(
      within(asked).getByText("Discard 1 edit to 2 pictures? This can't be undone."),
    ).toBeTruthy();
    expect(within(asked).getByRole("button", { name: "Keep it" })).toBeTruthy();
    fireEvent.click(within(asked).getByRole("button", { name: "Discard edit" }));
    expect(store.get().changes).toEqual([]);
  });

  test("a suggestion says where it came from; Accept makes it an unsaved edit", async () => {
    const suggestion = setChange([A], "zone", "-03:00", {
      source: "suggestion",
      reason: "your location history",
    }) as Change;
    withChanges({ changes: [suggestion] });
    await openKept();
    fireEvent.click(tile("a.jpg"));
    const listed = await within(panel()).findByRole("list", { name: "Suggestions" });
    expect(within(listed).getByText("Time: UTC\u221203:00")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(server.kept.verdicts).toEqual({ [suggestion.id]: "accepted" }));
    expect(within(panel()).queryByRole("list", { name: "Suggestions" })).toBeNull();
    expect(within(panel()).getByRole("list", { name: "Unsaved edits" })).toBeTruthy();
    // With many selected, it says how many it is for.
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    expect(within(panel()).getByText("1 picture")).toBeTruthy();
  });

  test("many selected: place and time in one line each, with their values on asking", async () => {
    withChanges();
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("IMG_9.jpg"), { metaKey: true });
    fireEvent.click(tile("f.jpg"), { metaKey: true });
    expect(section("Place").getByText("None on the map, 1 named place, 3 missing")).toBeTruthy();
    // A picture with a point on the map counts as placed, with a town or without.
    const a = TRIP_MEDIA.pictures.find((p) => p.id.endsWith("/a.jpg")) as Picture;
    act(() => {
      store.addChange(setChange([a as never], "lat", "-64.8") as Change);
      store.addChange(setChange([a as never], "lon", "-62.5") as Change);
    });
    expect(section("Place").getByText("1 on the map, 1 named place, 2 missing")).toBeTruthy();
    act(() => store.clearChanges());
    expect(section("Time").getByText(/Dec 28, 2024 · 3 with no zone$/)).toBeTruthy();
    expect(section("Time").queryByRole("textbox", { name: "Taken" })).toBeNull();
    const show = section("Time").getAllByRole("button", { name: "Show values" })[0] as HTMLElement;
    fireEvent.click(show);
    expect(section("Time").getByRole("list", { name: "Values" })).toBeTruthy();
    fireEvent.click(section("Time").getByRole("button", { name: "Hide values" }));
    expect(section("Time").queryByRole("list", { name: "Values" })).toBeNull();
    // Across days, the first and the last; with one zone, it says it.
    fireEvent.click(tile("d.jpg"), { metaKey: true });
    fireEvent.click(tile("IMG_9.jpg"), { metaKey: true });
    expect(section("Time").getByText("2 days, Dec 28 to Dec 29 · 3 with no zone")).toBeTruthy();
  });

  test("the zone in use, against UTC, named by where it was taken", async () => {
    let zone: string | undefined = "America/Argentina/Ushuaia";
    win.routes["GET /places/near"] = () => [200, { town: zone ? { timeZone: zone } : null }];
    const store = await openKept();
    fireEvent.click(tile("a.jpg"));
    expect(section("Time").queryByText(/^In use/)).toBeNull();
    const a = TRIP_MEDIA.pictures.find((p) => p.id.endsWith("/a.jpg")) as Picture;
    act(() => store.addChange(setChange([a as never], "zone", "-03:00") as Change));
    // No point on the map: the offset alone, against UTC.
    expect(section("Time").getByText("In use: UTC\u221203:00")).toBeTruthy();
    act(() => {
      store.addChange(setChange([a as never], "lat", "-54.8") as Change);
      store.addChange(setChange([a as never], "lon", "-68.3") as Change);
    });
    expect(
      await section("Time").findByText("In use: America/Argentina/Ushuaia (UTC\u221203:00)"),
    ).toBeTruthy();
    // A zone the place doesn't keep on that day says the place's own beside it.
    act(() => store.addChange(setChange([a as never], "zone", "-05:00") as Change));
    expect(
      section("Time").getByText(
        "In use: UTC\u221205:00. Where it was taken: America/Argentina/Ushuaia (UTC\u221203:00).",
      ),
    ).toBeTruthy();
    // The unsaved edit's row reads the zone against UTC too.
    expect(section("Unsaved edits").getAllByText(/UTC\u221205:00/).length).toBeGreaterThan(0);
    expect(section("Unsaved edits").queryByText(/(^|[ ,])-05:00/)).toBeNull();
    // Many with one zone say it against UTC in their time line.
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    const b = TRIP_MEDIA.pictures.find((p) => p.id.endsWith("/b.jpg")) as Picture;
    act(() => store.addChange(setChange([b as never], "zone", "-05:00") as Change));
    expect(section("Time").getByText(/ · UTC\u221205:00$/)).toBeTruthy();
    zone = undefined;
  });
});
