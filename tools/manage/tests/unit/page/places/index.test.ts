// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The place tools: a town or a pasted point puts the pictures there, a place copies and pastes,
// and Suggest places and Suggest places and times collect suggestions; each waits in the unsaved
// edits, nothing is written.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import {
  FillIn,
  PlaceDrawer,
  PlaceTools,
  placeText,
  useCopiedPlace,
} from "../../../../src/page/places/index.tsx";
import { ShellContext } from "../../../../src/page/shell/context.ts";
import type { Store } from "../../../../src/page/store/store.ts";
import { PLACED, placesRoutes } from "../../../helpers/places.ts";
import {
  ANT,
  albumRoutes,
  type Call,
  fakeBrowser,
  type Routes,
  showWith,
  testStore,
  tidyPage,
} from "../../../helpers/page.ts";

let routes: Routes;
let calls: Call[];
let told: { text: string; more?: string; tone?: string }[];

const [placed, unplaced, phone, , cloud] = PLACED.pictures as Picture[];

/** Shows a part with a shell that keeps what it was told. */
const showPart = (store: Store, part: React.ReactElement) =>
  showWith(
    store,
    createElement(
      ShellContext.Provider,
      {
        value: {
          review: () => undefined,
          cloud: () => undefined,
          tell: (t) => told.push(t),
          jobs: [],
          writes: 0,
        },
      },
      part,
    ),
  );

/** The copied place's value, read through its hook. */
const Copied = () => {
  const [place] = useCopiedPlace();
  return createElement("output", null, place ? placeText(place) : "none");
};

beforeEach(() => {
  routes = albumRoutes();
  placesRoutes(routes);
  calls = fakeBrowser(routes);
  told = [];
});

afterEach(tidyPage);

describe("the place tools", { tags: ["smoke"] }, () => {
  test("a town found puts the pictures there; the cloud's get the town alone", async () => {
    const store = testStore(ANT);
    showPart(
      store,
      createElement(PlaceTools, { pictures: [unplaced as Picture, cloud as Picture] }),
    );
    const box = screen.getByRole("searchbox", { name: "Town or coordinates" });
    expect(screen.getByRole("button", { name: "Find" })).toHaveProperty("disabled", true);
    fireEvent.change(box, { target: { value: "Nowhere" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText(/No town by that name/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "Ushuaia" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    fireEvent.click(await screen.findByRole("button", { name: "Place 2 pictures here" }));
    expect(store.get().changes.map((c) => c.title)).toEqual([
      "Place: Ushuaia for b.jpg",
      "Town: Ushuaia for IMG_9.jpg",
    ]);
    expect(told.at(-1)).toEqual({
      text: "Ushuaia, Argentina for 2 pictures, added to unsaved edits.",
      more: "1 only in the cloud get the town alone: an exact place needs the file.",
    });
    // An empty box finds nothing.
    fireEvent.change(box, { target: { value: " " } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(calls.filter((c) => c.path === "/places/town")).toHaveLength(2);
  });

  test("a pasted point is named by its nearest town; a failing look-up says why", async () => {
    const store = testStore(ANT);
    showPart(store, createElement(PlaceTools, { pictures: [unplaced as Picture] }));
    const box = screen.getByRole("searchbox", { name: "Town or coordinates" });
    fireEvent.change(box, { target: { value: "-54.81, -68.32" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Place b.jpg here" }));
    expect(store.get().changes[0]?.set).toMatchObject({ lat: "-54.810000", town: "Ushuaia" });
    expect(store.get().changes[0]?.album).toBe(ANT);
    expect(calls.find((c) => c.path === "/places/near")?.query).toEqual({
      lat: "-54.81",
      lon: "-68.32",
    });
    routes["GET /places/near"] = () => [500, { error: "exiftool is gone" }];
    fireEvent.change(box, { target: { value: "1, 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(told.at(-1)).toEqual({ text: "exiftool is gone", tone: "problem" }));
  });

  test("copies a place and pastes it on others", async () => {
    const store = testStore(ANT);
    showPart(
      store,
      createElement(
        "div",
        null,
        createElement(PlaceTools, { pictures: [placed as Picture] }),
        createElement(Copied),
      ),
    );
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: vi.fn<(text: string) => Promise<void>>(() => Promise.reject(new Error("no"))),
      },
    });
    expect(screen.getByRole("button", { name: "Paste place" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Copy place" }));
    expect(screen.getByRole("status").textContent).toBe("Ushuaia");
    expect((navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([
      "-54.800000, -68.300000",
    ]);
    tidyPage();
    fakeBrowser(routes);
    showPart(store, createElement(PlaceTools, { pictures: [unplaced as Picture] }));
    expect(screen.getByRole("button", { name: "Copy place" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Paste place" }));
    expect(store.get().changes.at(-1)?.title).toBe("Place: Ushuaia for b.jpg");
  });

  test("with no pictures, nothing can be put or filled", () => {
    showPart(testStore(ANT), createElement(PlaceTools, { pictures: [] }));
    expect(screen.getByRole("button", { name: "Suggest places" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Copy place" })).toHaveProperty("disabled", true);
  });

  test("Suggest places asks against the whole album and collects suggestions", async () => {
    routes["POST /places/fill"] = () => [
      200,
      {
        suggestions: [
          { target: 0, set: { lat: "-54.8", lon: "-68.3" }, was: {}, reasons: ["Timeline"] },
        ],
        gaps: [],
        conflicts: [],
        rounds: 1,
      },
    ];
    const store = testStore(ANT);
    showPart(
      store,
      createElement(PlaceTools, { pictures: [unplaced as Picture, cloud as Picture] }),
    );
    await waitFor(() => expect(calls.some((c) => c.path === "/albums/media")).toBe(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    await waitFor(() => expect(store.get().changes).toHaveLength(1));
    const asked = calls.find((c) => c.path === "/places/fill")?.body as {
      targets: string[][];
      context: string[];
    };
    expect(asked.targets).toEqual([["/pics/trip/b.jpg"]]);
    expect(asked.context).toEqual(["/pics/trip/a.jpg", "/pics/trip/p.jpg", "/pics/trip/n.jpg"]);
    expect(store.get().changes[0]).toMatchObject({ source: "suggestion", reason: "Timeline" });
    expect(told.at(-1)).toEqual({ text: "Suggest places: 1 suggestion to review." });
  });

  test("Suggest places says what it left, why it failed, and needs files here", async () => {
    routes["POST /places/fill"] = () => [
      200,
      { suggestions: [], gaps: [0, 1], conflicts: [], rounds: 1 },
    ];
    const store = testStore(ANT);
    showPart(
      store,
      createElement(PlaceTools, { pictures: [unplaced as Picture, phone as Picture] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    await waitFor(() =>
      expect(told.at(-1)).toEqual({
        text: "Suggest places: 0 suggestions to review.",
        more: "2 pictures are still missing a place.",
      }),
    );
    routes["POST /places/fill"] = () => [400, { error: "no Timeline" }];
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    await waitFor(() => expect(told.at(-1)).toEqual({ text: "no Timeline", tone: "problem" }));
    tidyPage();
    fakeBrowser(routes);
    showPart(store, createElement(PlaceTools, { pictures: [cloud as Picture] }));
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    expect(told.at(-1)).toEqual({
      text: "Suggestions need the files on this Mac.",
      tone: "problem",
    });
  });

  test("Suggest places names pictures whose files disagree", async () => {
    routes["POST /places/fill"] = () => [
      200,
      {
        suggestions: [{ target: 0, set: { lat: "-54.8", lon: "-68.3" }, was: {}, reasons: [] }],
        gaps: [],
        conflicts: [1],
        rounds: 1,
      },
    ];
    const store = testStore(ANT);
    showPart(
      store,
      createElement(PlaceTools, { pictures: [unplaced as Picture, phone as Picture] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    await waitFor(() =>
      expect(told.at(-1)).toEqual({
        text: "Suggest places: 1 suggestion to review.",
        more: "p.jpg: its files disagree, so it is left alone.",
      }),
    );
    // Asked again, the same suggestion stands as it was.
    fireEvent.click(screen.getByRole("button", { name: "Suggest places" }));
    await waitFor(() => expect(told).toHaveLength(2));
    expect(store.get().changes).toHaveLength(1);
  });

  test("Suggest places and times works out places and times for the whole album", async () => {
    routes["POST /places/fill"] = () => [
      200,
      {
        suggestions: [{ target: 1, set: { zone: "-03:00" }, was: {}, reasons: [] }],
        gaps: [0],
        conflicts: [],
        rounds: 2,
      },
    ];
    const store = testStore(ANT);
    showPart(store, createElement(FillIn));
    const button = await screen.findByRole("button", { name: "Suggest places and times" });
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "Suggesting…" })).toBeTruthy();
    await waitFor(() =>
      expect(told.at(-1)).toEqual({
        text: "Suggest places and times: 1 suggestion to review.",
        more: "1 picture is still missing a place or time.",
      }),
    );
    expect(
      ((calls.find((c) => c.path === "/places/fill") as Call).body as { kind: string }).kind,
    ).toBe("all");
    expect(store.get().changes[0]?.title).toBe("Time for b.jpg");
  });

  test("in a drawer, for the pictures picked", async () => {
    const store = testStore(ANT);
    const onClose = vi.fn<() => void>();
    showPart(store, createElement(PlaceDrawer, { onClose }));
    expect(screen.getByRole("dialog", { name: "Place" })).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === "/albums/media")).toBe(true));
    act(() => store.select([(unplaced as Picture).id]));
    expect(await screen.findByRole("dialog", { name: "Place for b.jpg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
