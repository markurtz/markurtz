// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The timeline: a lane per camera; dragging a lane previews shifting that camera's times.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Previewed, Stack } from "../../../src/page/api.ts";
import { TimelineView } from "../../../src/page/TimelineView.tsx";
import { type Call, fakeBrowser, type Routes, show, stack, tidyPage } from "../../helpers/page.ts";

let calls: Call[];

/** The server: previews come back titled as asked. */
const ROUTES: Routes = {
  "POST /edits": ({ body }) => [
    200,
    { id: "1", title: (body as { title: string }).title, changes: [], guesses: [] },
  ],
};

beforeEach(() => {
  calls = fakeBrowser(ROUTES);
  HTMLElement.prototype.setPointerCapture = vi.fn<(id: number) => void>();
});

afterEach(tidyPage);

const shot = (name: string, taken: string | undefined, camera?: string): Stack => ({
  ...stack(name, taken),
  ...(camera ? { camera } : {}),
});

/** Ten hours across: 800 px (jsdom's width) is 10 h, so 80 px is an hour. */
const DAY = [
  shot("a.jpg", "2024-12-28 08:00:00", "R8"),
  shot("b.jpg", "2024-12-28 18:00:00", "R8"),
  shot("p.jpg", "2024-12-28 09:00:00", "iPhone"),
  shot("x.jpg", undefined, "R8"),
];

const draw = (stacks: Stack[] = DAY, selected: string[] = [], all: Stack[] = stacks) => {
  const onPick = vi.fn<(id: string, how: "one" | "toggle") => void>();
  const previews: Previewed[] = [];
  show(
    createElement(TimelineView, {
      stacks,
      all,
      selected: new Set(selected),
      onPick,
      onPreview: (p: Previewed) => previews.push(p),
    }),
  );
  return { onPick, previews };
};

describe("timeline", { tags: ["smoke"] }, () => {
  test("lays each camera's pictures along the day, and picks them", () => {
    const { onPick } = draw(DAY, ["/pics/trip/b.jpg"]);
    const r8 = screen.getByRole("region", { name: "R8" });
    const dots = within(r8).getAllByRole("button", { pressed: false });
    expect(dots).toHaveLength(1);
    expect(dots[0]?.parentElement?.style.insetInlineStart).toBe("0%");
    expect(
      within(r8).getByRole("button", { pressed: true }).parentElement?.style.insetInlineStart,
    ).toBe("100%");
    expect(screen.getByRole("region", { name: "iPhone" })).toBeTruthy();
    fireEvent.click(dots[0] as HTMLElement);
    fireEvent.click(dots[0] as HTMLElement, { metaKey: true });
    fireEvent.click(dots[0] as HTMLElement, { ctrlKey: true });
    expect(onPick.mock.calls).toEqual([
      ["/pics/trip/a.jpg", "one"],
      ["/pics/trip/a.jpg", "toggle"],
      ["/pics/trip/a.jpg", "toggle"],
    ]);
  });

  test("previews shifting a camera by as far as its lane is dragged, filtered or not", async () => {
    // A filter shows one of the R8's pictures; the shift moves every one it took.
    const later = { ...shot("c.jpg", "2024-12-28 19:00:00.25", "R8"), files: [] };
    const { previews } = draw(DAY, [], [...DAY, later]);
    const grip = screen.getByRole("button", { name: "R8" });
    // A move with no drag does nothing; nor does letting go.
    fireEvent.pointerMove(grip, { clientX: 50 });
    fireEvent.pointerUp(grip, { clientX: 50 });
    fireEvent.pointerDown(grip, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(grip, { clientX: 180 });
    expect(screen.getByText("+1h")).toBeTruthy();
    const lane = screen.getByRole("region", { name: "R8" });
    expect(lane.querySelector("ol")?.style.transform).toBe("translateX(80px)");
    fireEvent.pointerUp(grip, { clientX: 180 });
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(calls.at(-1)?.body).toEqual({
      title: "Shift R8 by +1h: 3 pictures",
      edits: [
        { files: ["/pics/trip/a.jpg"], set: { taken: "2024-12-28 09:00:00" } },
        { files: ["/pics/trip/b.jpg"], set: { taken: "2024-12-28 19:00:00" } },
        { files: [], set: { taken: "2024-12-28 20:00:00.25" } },
      ],
    });
    // Let go where it started: no shift.
    fireEvent.pointerDown(grip, { clientX: 100, pointerId: 1 });
    expect(screen.getByText("no shift")).toBeTruthy();
    fireEvent.pointerUp(grip, { clientX: 100 });
    expect(calls.filter((c) => c.path === "/edits")).toHaveLength(1);
  });

  test("says why a shift couldn't be previewed; one picture spans a minute", async () => {
    tidyPage();
    calls = fakeBrowser({ "POST /edits": () => [400, { error: "a shift is a time" }] });
    HTMLElement.prototype.setPointerCapture = vi.fn<(id: number) => void>();
    draw([shot("a.jpg", "2024-12-28 08:00:00")]);
    const grip = screen.getByRole("button", { name: "Unknown camera" });
    fireEvent.pointerDown(grip, { clientX: 0, pointerId: 1 });
    fireEvent.pointerUp(grip, { clientX: 400 });
    expect(await screen.findByText("a shift is a time")).toBeTruthy();
    expect(calls.at(-1)?.body).toMatchObject({
      title: "Shift Unknown camera by +30s: 1 picture",
      edits: [{ set: { taken: "2024-12-28 08:00:30" } }],
    });
  });

  test("with no times, says so", () => {
    draw([shot("x.jpg", undefined)]);
    expect(screen.getByText("No picture here has a time.")).toBeTruthy();
  });
});
