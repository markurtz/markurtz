// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The inspector: one picture's facts, where it goes, its gear and Lightroom's faces; several
// pictures at once; nothing picked; and each section's editor.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Stack } from "../../../src/page/api.ts";
import { Inspector, type Section } from "../../../src/page/Inspector.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage, TRIP } from "../../helpers/page.ts";

let routes: Routes;
let calls: Call[];

beforeEach(() => {
  routes = {
    "GET /tags": () => [200, { who: [], what: [], scene: [], keywords: [], people: [] }],
    "POST /edits": ({ body }) => [200, { id: "1", title: (body as { title: string }).title }],
  };
  calls = fakeBrowser(routes);
});

afterEach(tidyPage);

const [a, b, , , e] = TRIP.stacks as [Stack, Stack, Stack, Stack, Stack, Stack];

/** The inspector over some pictures. */
const inspect = (stack: Stack | undefined, more: { picked?: Stack[]; section?: Section } = {}) => {
  const onSection = vi.fn<(s: Section | undefined) => void>();
  const onPreview = vi.fn<(p: unknown) => void>();
  show(
    createElement(Inspector, {
      stack,
      section: more.section,
      onSection,
      picked: more.picked ?? (stack ? [stack] : []),
      all: TRIP.stacks,
      onPreview,
    }),
  );
  return { onSection, onPreview };
};

describe("the inspector", { tags: ["smoke"] }, () => {
  test("says when nothing is picked", () => {
    inspect(undefined);
    expect(screen.getByText("Nothing picked")).toBeTruthy();
  });

  test("shows a picture's card, where it goes, its facts and files", () => {
    const { onSection } = inspect(
      Object.assign({}, a, {
        camera: "Canon EOS R8 #9012",
        disagree: ["alt", "what"],
        gear: [
          { kind: "camera", name: "EOS R8", href: "https://markurtz.com/toolkit/#cameras-eos-r8" },
          { kind: "lens", name: "Odd 50mm" },
        ],
      }),
    );
    expect(screen.getByText(/^Canon EOS R8 #9012 · /)).toBeTruthy();
    expect(screen.getByText("The RAW's Lightroom sidecar says otherwise about alt.")).toBeTruthy();
    expect(screen.getByText("The RAW's Lightroom sidecar says otherwise about what.")).toBeTruthy();
    const gear = screen.getByRole("list", { name: "Gear" });
    expect(within(gear).getByRole("link", { name: "EOS R8" }).getAttribute("href")).toBe(
      "https://markurtz.com/toolkit/#cameras-eos-r8",
    );
    expect(within(gear).getByText("Odd 50mm").title).toBe(
      "Toolkit doesn't list it yet: a sync adds it",
    );
    expect(screen.getByText("A penguin")).toBeTruthy();
    expect(screen.getByText("RAW original of the same name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    expect(onSection).toHaveBeenCalledWith("words");
  });

  test("a picture with no time, nowhere to go, and no original", () => {
    inspect({ ...e, standings: [] });
    expect(screen.getByText("No item or gallery takes it.")).toBeTruthy();
    expect(screen.getByText("An export with no original")).toBeTruthy();
    inspect(Object.assign({}, b, { day: undefined }));
    expect(screen.getByText("re-edited")).toBeTruthy();
  });

  test("an open section shows its editor, which closes on Cancel", () => {
    const { onSection } = inspect(a, { section: "words" });
    expect(screen.getByRole("textbox", { name: "Alt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close words" }));
    expect(onSection).toHaveBeenLastCalledWith(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSection).toHaveBeenCalledTimes(2);
  });

  test("several pictures: their count, and every editor for them all", () => {
    inspect(a, { picked: [a, b], section: "tags" });
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(screen.getByText("An edit here changes them all.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Add what" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Alt" })).toBeNull();
  });

  test("adds Lightroom's faces as Who", async () => {
    const { onPreview } = inspect(Object.assign({}, a, { faces: ["Ana", "Ben"] }));
    expect(screen.getByText("Lightroom's faces name Ana, Ben.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add as Who" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalled());
    expect(calls.at(-1)?.body).toEqual({
      title: "Who for a.jpg",
      edits: [{ files: ["/pics/trip/a.jpg", "/pics/trip/a.CR3"], add: ["who|Ana", "who|Ben"] }],
    });
  });

  test("offers each path a face already has, and says why it couldn't add one", async () => {
    routes["GET /tags"] = () => [
      200,
      {
        who: [
          { tag: "Family|Ana", pictures: 3 },
          { tag: "Friends|Ana", pictures: 1 },
        ],
        what: [],
        scene: [],
        keywords: [],
        people: [],
      },
    ];
    routes["POST /edits"] = () => [400, { error: "a.jpg changed" }];
    inspect(Object.assign({}, a, { faces: ["Ana"] }));
    fireEvent.click(await screen.findByRole("button", { name: "Add as Family › Ana" }));
    expect(screen.getByRole("button", { name: "Add as Friends › Ana" })).toBeTruthy();
    expect(await screen.findByText("a.jpg changed")).toBeTruthy();
    expect(calls.findLast((c) => c.path === "/edits")?.body).toMatchObject({
      edits: [expect.objectContaining({ add: ["who|Family|Ana"] })],
    });
  });
});
