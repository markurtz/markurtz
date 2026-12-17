// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The inspector's editors: words, tags and releases, places and times, for one picture or many.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Previewed, Stack } from "../../../src/page/api.ts";
import { Editor } from "../../../src/page/Editors.tsx";
import type { Section } from "../../../src/page/Inspector.tsx";
import { type Call, fakeBrowser, type Routes, show, stack, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

/** A preview as the server answers one. */
const preview = (title: string): Previewed => ({
  id: "1",
  title,
  choose: false,
  changes: [],
  guesses: [],
  gaps: [],
  conflicts: [],
  rounds: 0,
  skipped: [],
});

/** The server's answers: every preview comes back titled as asked. */
const ROUTES: Routes = {
  "POST /edits": ({ body }) => [200, preview((body as { title: string }).title)],
  "POST /fixes": ({ body }) => [200, preview((body as { title: string }).title)],
  "GET /tags": () => [
    200,
    {
      who: [{ tag: "Ana", pictures: 2 }],
      what: [{ tag: "Animals|Seal", pictures: 4 }],
      scene: [],
      keywords: [],
      people: [],
    },
  ],
  "GET /towns": ({ query }) =>
    query["q"] === "Ushuaia"
      ? [
          200,
          {
            town: {
              town: "Ushuaia",
              state: "Tierra del Fuego",
              country: "Argentina",
              at: { lat: -54.8, lon: -68.3 },
            },
          },
        ]
      : query["q"] === "Sea"
        ? [200, { town: { country: "Antarctica", at: { lat: -70, lon: 0 } } }]
        : query["q"] === "Nowhere"
          ? [200, { town: null }]
          : [200, { town: { town: "Odd" } }],
};

const A: Stack = {
  ...stack("a.jpg", "2024-12-28 09:00:00", { files: ["a.CR3"] }),
  camera: "Canon EOS R8 #9012",
};
const B: Stack = { ...stack("b.jpg", "2024-12-28 09:01:00"), camera: "Apple iPhone 17 Pro" };

/** Opens an editor on some pictures; the previews it makes, and the calls. */
const edit = (section: Section, stacks: Stack[], routes: Routes = ROUTES) => {
  const calls: Call[] = fakeBrowser(routes);
  const previews: Previewed[] = [];
  const onCancel = vi.fn<() => void>();
  show(
    createElement(Editor, {
      section,
      stacks,
      all: [A, B, stack("c.jpg", undefined)],
      onPreview: (p: Previewed) => previews.push(p),
      onCancel,
    }),
  );
  /** The last thing the page sent. */
  const sent = (): unknown => calls.at(-1)?.body;
  return { calls, previews, sent, onCancel };
};

const type = (name: string, value: string): void => {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
};

describe("words", { tags: ["smoke"] }, () => {
  test("edits what changed, on every picture picked", async () => {
    const { previews, sent } = edit("words", [A, { ...B, facts: { ...B.facts, title: "Other" } }]);
    expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).placeholder).toBe(
      "Several values",
    );
    // Nothing changed: nothing is asked.
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    type("Alt", "A seal on ice");
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(sent()).toEqual({
      title: "Words for 2 pictures",
      edits: [
        { files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], set: { alt: "A seal on ice" } },
        { files: ["/pics/trip/b.jpg"], set: { alt: "A seal on ice" } },
      ],
    });
  });

  test("cancels", () => {
    const { onCancel } = edit("words", [A]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  test("says why a preview failed", async () => {
    edit("words", [A], { "POST /edits": () => [400, { error: 'taken "x" is not a time' }] });
    type("Title", "");
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    expect(await screen.findByText('taken "x" is not a time')).toBeTruthy();
  });
});

describe("tags", { tags: ["smoke"] }, () => {
  test("adds, takes off and keeps tags, and sets the release", async () => {
    const one = { ...A, facts: { ...A.facts, who: ["Ana"], keywords: ["blue"] } };
    const { previews, sent } = edit("tags", [one, { ...B, facts: { ...B.facts, who: ["Ana"] } }]);
    await waitFor(() =>
      expect(document.querySelector("#known-what option")?.getAttribute("value")).toBe(
        "Animals|Seal",
      ),
    );
    // Nothing asked yet.
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    const what = screen.getByRole("combobox", { name: "Add what" });
    fireEvent.change(what, { target: { value: "Animals|Seal; ; Ice" } });
    fireEvent.keyDown(what, { key: "a" });
    fireEvent.keyDown(what, { key: "Enter" });
    expect((what as HTMLInputElement).value).toBe("");
    const keyword = screen.getByRole("combobox", { name: "Add keywords" });
    fireEvent.change(keyword, { target: { value: "cold" } });
    fireEvent.keyDown(keyword, { key: "Enter" });
    const empty = screen.getByRole("combobox", { name: "Add scene" });
    fireEvent.keyDown(empty, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Don't add what|Ice" }));
    fireEvent.click(screen.getByRole("button", { name: "Take off penguin" }));
    fireEvent.click(screen.getByRole("button", { name: "Take off blue" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep blue" }));
    expect(
      within(screen.getByRole("group", { name: "Who" })).getByText("2", { selector: "small" }),
    ).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Release" }), {
      target: { value: "unlimited" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(sent()).toEqual({
      title: "Tags for 2 pictures",
      edits: [
        {
          files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
          add: ["what|Animals|Seal", "cold"],
          remove: ["what|penguin"],
          set: { release: "unlimited" },
        },
        {
          files: ["/pics/trip/b.jpg"],
          add: ["what|Animals|Seal", "cold"],
          remove: ["what|penguin"],
          set: { release: "unlimited" },
        },
      ],
    });
  });

  test("sets a release alone", async () => {
    const { sent } = edit("tags", [{ ...A, facts: { ...A.facts, release: "none" } }], {
      ...ROUTES,
      "POST /edits": () => [400, { error: "no" }],
    });
    expect(screen.getByRole("option", { name: "none" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Release" }), {
      target: { value: "not needed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    expect(await screen.findByText("no")).toBeTruthy();
    expect(sent()).toEqual({
      title: "Tags for a.jpg",
      edits: [{ files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], set: { release: "not needed" } }],
    });
  });
});

describe("place", { tags: ["smoke"] }, () => {
  test("finds a town and puts the pictures there, or lets the fixer guess", async () => {
    const { previews, sent } = edit("place", [A]);
    const town = screen.getByRole("searchbox", { name: "Town" });
    fireEvent.change(town, { target: { value: " Nowhere " } });
    fireEvent.submit(town);
    expect(await screen.findByText("No town by that name.")).toBeTruthy();
    fireEvent.change(town, { target: { value: "Ushuaia" } });
    fireEvent.submit(town);
    expect(await screen.findByText(/Ushuaia, Tierra del Fuego, Argentina/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put them here" }));
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(sent()).toEqual({
      title: "Place for a.jpg",
      edits: [
        {
          files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
          set: {
            lat: "-54.8",
            lon: "-68.3",
            town: "Ushuaia",
            state: "Tierra del Fuego",
            country: "Argentina",
          },
        },
      ],
    });
    fireEvent.change(town, { target: { value: "Sea" } });
    fireEvent.submit(town);
    expect(await screen.findByText(/^Antarctica/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put them here" }));
    await waitFor(() => expect(previews).toHaveLength(2));
    expect(sent()).toEqual({
      title: "Place for a.jpg",
      edits: [
        {
          files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
          set: { lat: "-70", lon: "0", country: "Antarctica" },
        },
      ],
    });
    // A town with no center can't place anything.
    fireEvent.change(town, { target: { value: "Odd" } });
    fireEvent.submit(town);
    fireEvent.click(await screen.findByRole("button", { name: "Put them here" }));
    fireEvent.click(screen.getByRole("button", { name: "Guess places" }));
    await waitFor(() => expect(previews).toHaveLength(3));
    expect(sent()).toEqual({
      title: "Places for a.jpg",
      fix: { files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], only: ["places"] },
    });
  });

  test("says why the fixer couldn't", async () => {
    edit("place", [A], { "POST /fixes": () => [400, { error: "no tracks" }] });
    fireEvent.click(screen.getByRole("button", { name: "Guess places" }));
    expect(await screen.findByText("no tracks")).toBeTruthy();
  });
});

describe("time", { tags: ["smoke"] }, () => {
  test("sets a time, shifts, fixes, and sets one camera's clock by the phone", async () => {
    const { previews, sent } = edit("time", [A, B]);
    expect(screen.queryByRole("textbox", { name: "Taken" })).toBeNull();
    const shift = screen.getByRole("textbox", { name: "Shift" });
    fireEvent.submit(shift);
    fireEvent.change(shift, { target: { value: " +1h " } });
    fireEvent.submit(shift);
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(sent()).toEqual({
      title: "Shift 2 pictures by +1h",
      fix: {
        files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3", "/pics/trip/b.jpg"],
        only: ["times"],
        shift: "+1h",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fix times" }));
    await waitFor(() => expect(previews).toHaveLength(2));
    expect(sent()).toEqual({
      title: "Times for 2 pictures",
      fix: {
        files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3", "/pics/trip/b.jpg"],
        only: ["times", "places"],
        rezone: true,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Same moment/ }));
    await waitFor(() => expect(previews).toHaveLength(3));
    expect(sent()).toEqual({
      title: "Clock of Canon EOS R8 #9012 by Apple iPhone 17 Pro",
      fix: {
        files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
        only: ["times"],
        pairs: [{ camera: "/pics/trip/a.jpg", phone: "/pics/trip/b.jpg" }],
      },
    });
  });

  test("of one picture, by its time and zone; a pair needs two cameras", async () => {
    const { sent } = edit("time", [A]);
    type("Taken", "2024-12-28 10:00:00");
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    await waitFor(() =>
      expect(sent()).toEqual({
        title: "Time for a.jpg",
        edits: [
          {
            files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"],
            set: { taken: "2024-12-28 10:00:00" },
          },
        ],
      }),
    );
    tidyPage();
    const plain = stack("x.jpg", undefined);
    edit("time", [plain, { ...plain, id: "y" }], { "POST /fixes": () => [400, { error: "bad" }] });
    expect(screen.queryByRole("button", { name: /^Same moment/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fix times" }));
    expect(await screen.findByText("bad")).toBeTruthy();
    tidyPage();
    edit("time", [
      { ...A, camera: undefined } as unknown as Stack,
      { ...B, camera: undefined, id: "z" } as unknown as Stack,
    ]);
    expect(screen.queryByRole("button", { name: /^Same moment/ })).toBeNull();
  });

  test("names cameras it doesn't know", async () => {
    const { sent } = edit("time", [{ ...A, camera: undefined } as unknown as Stack, B]);
    fireEvent.click(screen.getByRole("button", { name: /^Same moment/ }));
    await waitFor(() =>
      expect((sent() as { title: string }).title).toBe(
        "Clock of the camera by Apple iPhone 17 Pro",
      ),
    );
    tidyPage();
    const again = edit("time", [A, { ...B, camera: undefined } as unknown as Stack]);
    fireEvent.click(screen.getByRole("button", { name: /^Same moment/ }));
    await waitFor(() =>
      expect((again.sent() as { title: string }).title).toBe(
        "Clock of Canon EOS R8 #9012 by the phone",
      ),
    );
  });
});
