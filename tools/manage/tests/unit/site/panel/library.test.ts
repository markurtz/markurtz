// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Settings' Faces and Tags over a stand-in tool: each change looked at first and written only on
// its confirm, Faces a picture at a time.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Faces, type LibraryTags, Tags } from "../../../../src/site/panel/library.tsx";

const A = "/pics/a/IMG_1.jpg";
const B = "/pics/a/IMG_2.jpg";

/** What the stand-in tool holds and answers. */
interface Tool {
  faces: unknown[];
  tags: LibraryTags;
  look: unknown;
  wrote: unknown;
  /** Held, a write waits for it. */
  hold?: Promise<void>;
  fail: Set<string>;
  bodies: Record<string, unknown[]>;
}
let tool: Tool;

/** A change to one file's Who tags, keyed by its picture's lead. */
const change = (file: string, to: string[]) => ({
  file,
  field: "who",
  from: [],
  to,
  key: `${file}\u0000who`,
});

beforeEach(() => {
  tool = {
    faces: [
      { name: "Ana", untagged: [A, B], tagged: 1, paths: ["Family|Ana"] },
      { name: "Bo", untagged: [], tagged: 3, paths: [] },
    ],
    tags: {
      who: [
        { tag: "Family", pictures: 3 },
        { tag: "Family|Ana", pictures: 2 },
      ],
      what: [{ tag: "Seal", pictures: 4 }],
      scene: [],
      keywords: [{ tag: "old", pictures: 1 }],
      people: [
        { who: "Ana", pictures: 2, released: 1, blocked: ["/pics/a/IMG_2.jpg"] },
        { who: "Bo", pictures: 1, released: 1, blocked: [] },
      ],
    },
    look: undefined,
    wrote: { written: 2, failed: [] },
    fail: new Set(),
    bodies: {},
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "");
    const at = `${init?.method ?? "GET"} ${path}`;
    (tool.bodies[at] ??= []).push(
      init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    );
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /faces":
        return Response.json(tool.faces);
      case "GET /tags":
        return Response.json(tool.tags);
      case "POST /faces/tag":
        return Response.json(
          tool.look ?? {
            id: "p1",
            title: "Who › Family › Ana for 2 pictures of Ana",
            changes: [change(A, ["Family|Ana"]), change(B, ["Family|Ana"])],
          },
        );
      case "POST /tags/change":
        return Response.json(
          tool.look ?? {
            id: "p2",
            title: "Rename Seal into Fur seal",
            changes: [
              { file: A, field: "what", from: ["Seal"], to: ["Fur seal"], key: `${A}\u0000what` },
            ],
            records: { files: 3, items: ["studio/albums/antarctica"] },
          },
        );
      case "POST /previews/p1/write":
      case "POST /previews/p2/write":
        await tool.hold;
        return Response.json(tool.wrote);
      default:
        return Response.json({ error: `no ${at}` }, { status: 404 });
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The value of a form control. */
const value = (el: HTMLElement): string => (el as HTMLInputElement).value;
const checked = (el: HTMLElement): boolean => (el as HTMLInputElement).checked;
const disabled = (el: HTMLElement): boolean => (el as HTMLButtonElement).disabled;

describe("Faces", { tags: ["smoke"] }, () => {
  test("tags the pictures picked of a face, only on confirm", async () => {
    render(createElement(Faces));
    expect(screen.getByText("Loading faces…")).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Faces" });
    expect(list.textContent).toContain("2 pictures to tag");
    expect(list.textContent).toContain("all tagged");
    fireEvent.click(within(list).getByRole("button", { name: "Bo" }));
    let form = screen.getByRole("form", { name: "Tag Bo" });
    expect(value(within(form).getByRole("combobox", { name: "Tag as" }))).toBe("Bo");
    expect(disabled(within(form).getByRole("button", { name: "Every picture has it" }))).toBe(true);
    const ana = within(list).getByRole("button", { name: "Ana" });
    fireEvent.click(ana);
    expect(ana.getAttribute("aria-pressed")).toBe("true");
    form = screen.getByRole("form", { name: "Tag Ana" });
    const tag = within(form).getByRole("combobox", { name: "Tag as" });
    expect(value(tag)).toBe("Family|Ana");
    expect(form.textContent).toContain("needs a model release");
    // Another group drops the release note; a blank tag can't be looked at.
    fireEvent.change(within(form).getByRole("combobox", { name: "Group" }), {
      target: { value: "what" },
    });
    expect(form.textContent).not.toContain("model release");
    fireEvent.change(tag, { target: { value: "  " } });
    const look = within(form).getByRole("button", { name: "Look at 2 pictures" });
    expect(disabled(look)).toBe(true);
    fireEvent.change(tag, { target: { value: "Family|Ana" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "Group" }), {
      target: { value: "who" },
    });
    fireEvent.click(look);
    const found = await screen.findByRole("group", {
      name: "Who › Family › Ana for 2 pictures of Ana",
    });
    expect(tool.bodies["POST /faces/tag"]).toEqual([{ name: "Ana", tag: "who|Family|Ana" }]);
    expect(screen.queryByRole("form")).toBeNull();
    // One picture is left out: only the other is written.
    fireEvent.click(within(found).getByRole("checkbox", { name: "IMG_2.jpg" }));
    expect(checked(within(found).getByRole("checkbox", { name: "IMG_1.jpg" }))).toBe(true);
    expect(tool.bodies["POST /previews/p1/write"]).toBeUndefined();
    tool.wrote = { written: 1, failed: [] };
    fireEvent.click(within(found).getByRole("button", { name: "Write into 1 file" }));
    expect((await screen.findByRole("status")).textContent).toBe("Written into 1 file.");
    expect(tool.bodies["POST /previews/p1/write"]).toEqual([{ accept: [`${A}\u0000who`] }]);
    // The faces are read again.
    await waitFor(() => expect(tool.bodies["GET /faces"]).toHaveLength(2));
  });

  test("a face's count follows a write, and a busy button keeps the focus", async () => {
    const held = Promise.withResolvers<void>();
    tool.hold = held.promise;
    render(createElement(Faces));
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Look at 2 pictures" }));
    const found = await screen.findByRole("group", { name: /for 2 pictures of Ana/ });
    fireEvent.click(within(found).getByRole("checkbox", { name: "IMG_2.jpg" }));
    const write = within(found).getByRole("button", { name: "Write into 1 file" });
    write.focus();
    fireEvent.click(write);
    // While it writes the buttons say so and stay where the focus is; a second press does nothing.
    const busy = await within(found).findByRole("button", { name: "Writing…" });
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    expect(disabled(busy)).toBe(false);
    expect(document.activeElement).toBe(busy);
    fireEvent.click(busy);
    fireEvent.click(within(found).getByRole("button", { name: "Leave as is" }));
    expect(screen.getByRole("group", { name: /for 2 pictures of Ana/ })).toBeTruthy();
    tool.faces = [{ name: "Ana", untagged: [B], tagged: 2, paths: ["Family|Ana"] }];
    tool.wrote = { written: 1, failed: [] };
    held.resolve();
    await screen.findByRole("status");
    expect(tool.bodies["POST /previews/p1/write"]).toHaveLength(1);
    // The face is the one just read, not the one picked before the write.
    const form = await screen.findByRole("form", { name: "Tag Ana" });
    expect(await within(form).findByRole("button", { name: "Look at 1 picture" })).toBeTruthy();
  });

  test("a change whose key names no field is kept whole", async () => {
    tool.look = {
      id: "p1",
      title: "One picture of Ana",
      changes: [{ file: A, field: "who", from: [], to: ["Family|Ana"], key: A }],
    };
    render(createElement(Faces));
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Look at 2 pictures" }));
    const found = await screen.findByRole("group", { name: "One picture of Ana" });
    fireEvent.click(within(found).getByRole("button", { name: "Write into 1 file" }));
    await screen.findByRole("status");
    expect(tool.bodies["POST /previews/p1/write"]).toEqual([{ accept: [A] }]);
  });

  test("with none picked, writes nothing; Leave as is closes the look", async () => {
    render(createElement(Faces));
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Look at 2 pictures" }));
    const found = await screen.findByRole("group", { name: /for 2 pictures of Ana/ });
    for (const name of ["IMG_1.jpg", "IMG_2.jpg"])
      fireEvent.click(within(found).getByRole("checkbox", { name }));
    expect(disabled(within(found).getByRole("button", { name: "Write into 0 files" }))).toBe(true);
    fireEvent.click(within(found).getByRole("checkbox", { name: "IMG_1.jpg" }));
    // Escape leaves it as it is, as the button does.
    fireEvent.keyDown(within(found).getByRole("checkbox", { name: "IMG_1.jpg" }), {
      key: "Escape",
    });
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("form", { name: "Tag Ana" })).toBeTruthy();
  });

  test("says when faces can't be read, a look is refused, or a write fails", async () => {
    tool.fail.add("GET /faces");
    const first = render(createElement(Faces));
    expect((await screen.findByRole("alert")).textContent).toContain("GET /faces refused");
    first.unmount();
    tool.fail.delete("GET /faces");
    tool.faces = [];
    const none = render(createElement(Faces));
    expect(await screen.findByText("Lightroom names no faces here.")).toBeTruthy();
    none.unmount();
    tool.faces = [{ name: "Ana", untagged: [A], tagged: 0, paths: [] }];
    tool.fail.add("POST /faces/tag");
    render(createElement(Faces));
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Look at 1 picture" }));
    expect((await screen.findByRole("alert")).textContent).toContain("POST /faces/tag refused");
    tool.fail.clear();
    tool.fail.add("POST /previews/p1/write");
    fireEvent.click(screen.getByRole("button", { name: "Look at 1 picture" }));
    const found = await screen.findByRole("group", { name: /pictures of Ana/ });
    fireEvent.click(within(found).getByRole("button", { name: "Write into 2 files" }));
    expect((await within(found).findByRole("alert")).textContent).toContain("refused");
    expect(disabled(within(found).getByRole("button", { name: "Write into 2 files" }))).toBe(false);
    // Some files written and some not, it says both.
    tool.fail.clear();
    tool.wrote = { written: 1, failed: [{ file: B }] };
    fireEvent.click(within(found).getByRole("button", { name: "Write into 2 files" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Written into 1 file. 1 file couldn't be written.",
    );
  });

  test("an answer after it is gone is let be", async () => {
    render(createElement(Faces)).unmount();
    await waitFor(() => expect(tool.bodies["GET /faces"]).toHaveLength(1));
    tool.fail.add("GET /faces");
    render(createElement(Faces)).unmount();
    await waitFor(() => expect(tool.bodies["GET /faces"]).toHaveLength(2));
  });
});

describe("Tags", { tags: ["smoke"] }, () => {
  test("ticks tags of one group at a time, and offers the group's other tags to merge into", async () => {
    render(createElement(Tags));
    const who = await screen.findByRole("group", { name: "Who" });
    const ana = within(who).getByRole<HTMLInputElement>("checkbox", { name: "Ana 2 pictures" });
    const seal = screen.getByRole<HTMLInputElement>("checkbox", { name: "Seal 4 pictures" });
    fireEvent.click(seal);
    fireEvent.click(ana);
    // A change can't take both: the tick in Who starts over there.
    expect([seal.checked, ana.checked]).toEqual([false, true]);
    const form = screen.getByRole("group", { name: "Change 1 tag" });
    const into = within(form).getByRole<HTMLInputElement>("combobox");
    expect([...(into.list?.options ?? [])].map((o) => o.value)).toEqual(["Family"]);
  });

  test("renames a tag across the pictures and the records, on confirm", async () => {
    render(createElement(Tags));
    expect(screen.getByText("Loading tags…")).toBeTruthy();
    const who = await screen.findByRole("group", { name: "Who" });
    expect(within(who).getByRole("checkbox", { name: "Ana 2 pictures" })).toBeTruthy();
    expect(
      within(screen.getByRole("group", { name: "Scene" })).getByText("None yet."),
    ).toBeTruthy();
    expect(screen.getByRole("group", { name: "Plain keywords" }).textContent).toContain(
      "old 1 picture",
    );
    const what = screen.getByRole("group", { name: "What" });
    fireEvent.click(within(what).getByRole("checkbox", { name: "Seal 4 pictures" }));
    const form = screen.getByRole("group", { name: "Change 1 tag" });
    const rename = within(form).getByRole("button", { name: "Rename" });
    expect(disabled(rename)).toBe(true);
    fireEvent.change(within(form).getByRole("combobox", { name: "New name" }), {
      target: { value: " Fur seal " },
    });
    fireEvent.click(rename);
    const found = await screen.findByRole("group", { name: "Rename Seal into Fur seal" });
    expect(tool.bodies["POST /tags/change"]).toEqual([
      { verb: "rename", tags: ["what|Seal"], into: "Fur seal" },
    ]);
    expect(within(found).getByRole("list").textContent).toBe("IMG_1.jpg · what: Seal → Fur seal");
    expect(found.textContent).toContain("Also changes 3 pictures in 1 page's site records.");
    expect(screen.queryByRole("group", { name: /^Change/ })).toBeNull();
    fireEvent.click(within(found).getByRole("button", { name: "Write into 1 file" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Written into 2 files, and the site records.",
    );
    expect(tool.bodies["POST /previews/p2/write"]).toEqual([{}]);
    await waitFor(() => expect(tool.bodies["GET /tags"]).toHaveLength(2));
    // Written, what was ticked and typed is put away.
    expect(screen.queryByRole("group", { name: /^Change/ })).toBeNull();
  });

  test("merges several, retires them, and writes records alone", async () => {
    render(createElement(Tags));
    const who = await screen.findByRole("group", { name: "Who" });
    fireEvent.click(within(who).getByRole("checkbox", { name: "Family 3 pictures" }));
    fireEvent.click(within(who).getByRole("checkbox", { name: "Ana 2 pictures" }));
    let form = screen.getByRole("group", { name: "Change 2 tags" });
    expect(within(form).queryByRole("button", { name: "Rename" })).toBeNull();
    fireEvent.change(within(form).getByRole("combobox", { name: "Merge into" }), {
      target: { value: "Kin" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Merge" }));
    await screen.findByRole("group", { name: "Rename Seal into Fur seal" });
    expect(tool.bodies["POST /tags/change"]?.[0]).toEqual({
      verb: "merge",
      tags: ["who|Family", "who|Family|Ana"],
      into: "Kin",
    });
    fireEvent.click(screen.getByRole("button", { name: "Leave as is" }));
    // Left as it is, what was ticked and typed is still there to change and try again.
    form = screen.getByRole("group", { name: "Change 2 tags" });
    expect(value(within(form).getByRole("combobox", { name: "Merge into" }))).toBe("Kin");
    // Picked twice is picked no more.
    fireEvent.click(within(who).getByRole("checkbox", { name: "Family 3 pictures" }));
    fireEvent.click(within(who).getByRole("checkbox", { name: "Ana 2 pictures" }));
    expect(screen.queryByRole("group", { name: /^Change/ })).toBeNull();
    fireEvent.click(within(who).getByRole("checkbox", { name: "Ana 2 pictures" }));
    form = screen.getByRole("group", { name: "Change 1 tag" });
    tool.look = {
      id: "p2",
      title: "Retire Ana",
      changes: [],
      records: { files: 2, items: ["a", "b"] },
    };
    fireEvent.click(within(form).getByRole("button", { name: "Retire" }));
    const found = await screen.findByRole("group", { name: "Retire Ana" });
    expect(tool.bodies["POST /tags/change"]?.[1]).toEqual({
      verb: "retire",
      tags: ["who|Family|Ana"],
    });
    tool.wrote = { written: 0, failed: [] };
    fireEvent.click(within(found).getByRole("button", { name: "Write into the site records" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Written into 0 files, and the site records.",
    );
  });

  test("a look with nothing to write offers no write", async () => {
    tool.look = { id: "p2", title: "Retire Seal", changes: [] };
    render(createElement(Tags));
    const what = await screen.findByRole("group", { name: "What" });
    fireEvent.click(within(what).getByRole("checkbox", { name: "Seal 4 pictures" }));
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    const found = await screen.findByRole("group", { name: "Retire Seal" });
    expect(disabled(within(found).getByRole("button", { name: "Write into 0 files" }))).toBe(true);
    expect(found.textContent).not.toContain("site records.");
    tool.wrote = { written: 1, failed: [] };
  });

  test("files a plain keyword under Who, What or Scene, on confirm", async () => {
    tool.look = {
      id: "p2",
      title: "File old under who",
      changes: [{ file: A, field: "who", from: [], to: ["old"], key: `${A}\u0000who` }],
    };
    render(createElement(Tags));
    const plain = await screen.findByRole("group", { name: "Plain keywords" });
    fireEvent.click(within(plain).getByRole("button", { name: "File old under Who" }));
    const found = await screen.findByRole("group", { name: "File old under who" });
    expect(tool.bodies["POST /tags/change"]).toEqual([
      { verb: "file", tags: ["old"], into: "who" },
    ]);
    // While its look is open, nothing else is filed.
    expect(disabled(within(plain).getByRole("button", { name: "File old under Scene" }))).toBe(
      true,
    );
    expect(found.textContent).not.toContain("site records.");
    tool.look = undefined;
  });

  test("lists who has a release, and who can't go public", async () => {
    render(createElement(Tags));
    const people = await screen.findByRole("list", { name: "People and releases" });
    expect(people.textContent).toContain("1 of 2 pictures released");
    expect(
      within(people).getByRole("list", { name: "Can't go public, no release: Ana" }).textContent,
    ).toBe("IMG_2.jpg");
    expect(within(people).queryByRole("list", { name: /: Bo$/ })).toBeNull();
  });

  test("with no one tagged, or tags that can't be read, says so", async () => {
    tool.tags = { ...tool.tags, people: [], keywords: [] };
    const one = render(createElement(Tags));
    expect(await screen.findByText("No one is tagged yet.")).toBeTruthy();
    expect(screen.queryByText(/Plain keywords/)).toBeNull();
    one.unmount();
    tool.fail.add("GET /tags");
    render(createElement(Tags));
    expect((await screen.findByRole("alert")).textContent).toContain("GET /tags refused");
  });
});
